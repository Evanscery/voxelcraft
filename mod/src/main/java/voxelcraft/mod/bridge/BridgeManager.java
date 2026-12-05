package voxelcraft.mod.bridge;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.neoforged.fml.loading.FMLPaths;
import voxelcraft.mod.Config;
import voxelcraft.mod.VoxelCraft;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CompletableFuture;

/**
 * Starts and supervises the local Node bridge ({@code node dist/cli.js serve}) and talks to it over
 * 127.0.0.1 + a per-launch random token. All HTTP calls are async; callers hop back to the server thread.
 * The bridge exits by itself when our stdin pipe closes, so a crashed JVM never leaves it behind.
 */
public final class BridgeManager {
    public enum State { STOPPED, NOT_INSTALLED, STARTING, READY, FAILED }

    private static final Gson GSON = new Gson();
    private static BridgeManager instance;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final String token = newToken();
    private volatile Process process;
    private volatile int port;
    private volatile State state = State.STOPPED;
    private volatile String lastError = "";
    private int restarts;
    private final List<String> log = new ArrayList<>();

    private static String newToken() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        return HexFormat.of().formatHex(b);
    }

    public static BridgeManager get() {
        if (instance == null) instance = new BridgeManager();
        return instance;
    }

    public static Path root() { return FMLPaths.GAMEDIR.get().resolve("voxelcraft"); }

    public static Path bridgeDir() {
        String d = Config.BRIDGE_DIR.get();
        return d.isBlank() ? root().resolve("bridge") : Path.of(d);
    }

    public State state() { return fake != null ? State.READY : state; }
    public String lastError() { return lastError; }
    public synchronized List<String> recentLog() { return List.copyOf(log); }

    /** The bridge's HTTP API as one call; tests swap in an in-process fake (no Node, no model). */
    public interface Transport { CompletableFuture<JsonElement> call(String method, String path, JsonObject body); }

    private volatile Transport fake;

    /** GameTests: route every bridge call to {@code t} and report READY (null = back to the real bridge). */
    public synchronized void useForTest(Transport t) { fake = t; }

    public synchronized void start() {
        if (process != null && process.isAlive()) return;
        Path cli = bridgeDir().resolve("dist").resolve("cli.js");
        if (!Files.exists(cli)) {
            state = State.NOT_INSTALLED;
            lastError = "bridge not installed at " + bridgeDir() + " (run scripts/install-bridge from the VoxelCraft repo)";
            VoxelCraft.LOG.warn("[voxelcraft] {}", lastError);
            return;
        }
        try {
            Path jobs = root().resolve("jobs");
            Files.createDirectories(jobs);
            List<String> cmd = new ArrayList<>(List.of(Config.NODE_PATH.get(), cli.toString(), "serve", "--root", jobs.toString(),
                    "--max-turns", String.valueOf(Config.MAX_TURNS.get()), "--timeout-min", String.valueOf(Config.TIMEOUT_MIN.get())));
            String agent = Config.AGENT.get().isBlank() ? "claude" : Config.AGENT.get().trim();
            cmd.addAll(List.of("--agent", agent));
            if (!Config.AGENT_PATH.get().isBlank()) cmd.addAll(List.of("--bin", Config.AGENT_PATH.get()));
            if (!Config.MODEL.get().isBlank()) cmd.addAll(List.of("--model", Config.MODEL.get().trim()));
            if (!Config.EFFORT.get().isBlank()) cmd.addAll(List.of("--effort", Config.EFFORT.get().trim()));
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.directory(bridgeDir().toFile());
            pb.environment().put("VOXELCRAFT_TOKEN", token);
            if (!Config.CLAUDE_PATH.get().isBlank()) pb.environment().put("VOXELCRAFT_CLAUDE", Config.CLAUDE_PATH.get());
            // Use the subscription login, never a metered API key that happens to be in the game's environment
            pb.environment().remove("ANTHROPIC_API_KEY");
            String jar = clientAssetsJar();
            if (jar != null) pb.environment().put("VOXELCRAFT_CLIENT_JAR", jar); // textures for the renders, no download
            pb.redirectErrorStream(true);
            state = State.STARTING;
            port = 0;
            Process p = pb.start();
            process = p;
            Thread t = new Thread(() -> pump(p), "voxelcraft-bridge-out");
            t.setDaemon(true);
            t.start();
            p.onExit().thenAccept(this::onExit);
        } catch (IOException e) {
            state = State.FAILED;
            lastError = "cannot start node: " + e.getMessage();
            VoxelCraft.LOG.error("[voxelcraft] {}", lastError);
        }
    }

    private void pump(Process p) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith("READY port=")) {
                    port = Integer.parseInt(line.substring(11).trim());
                    state = State.READY;
                    restarts = 0;
                    VoxelCraft.LOG.info("[voxelcraft] bridge ready on 127.0.0.1:{}", port);
                } else {
                    VoxelCraft.LOG.info("[voxelcraft bridge] {}", line);
                }
                synchronized (this) {
                    log.add(line);
                    if (log.size() > 50) log.remove(0);
                }
            }
        } catch (IOException | NumberFormatException ignored) {
        }
    }

    private void onExit(Process p) {
        if (process != p) return;
        process = null;
        if (state == State.STOPPED) return;
        lastError = "bridge exited with code " + p.exitValue();
        VoxelCraft.LOG.warn("[voxelcraft] {}", lastError);
        state = State.FAILED;
        if (restarts++ < 3) start();
    }

    /** The jar that holds the vanilla block textures in this game (client only), or null. Best effort. */
    static String clientAssetsJar() {
        try {
            java.net.URL u = BridgeManager.class.getClassLoader().getResource("assets/minecraft/textures/block/stone.png");
            if (u == null) return null;
            String s = java.net.URLDecoder.decode(u.toString(), java.nio.charset.StandardCharsets.UTF_8);
            int bang = s.indexOf('!');
            if (s.startsWith("jar:file:") && bang > 0) s = s.substring("jar:file:".length(), bang);
            else if (s.startsWith("union:") && bang > 0) {
                s = s.substring("union:".length(), bang);
                int hash = s.lastIndexOf('#');
                if (hash > 0) s = s.substring(0, hash);
            } else return null;
            if (s.matches("^/[A-Za-z]:/.*")) s = s.substring(1); // /C:/... on Windows
            Path p = Path.of(s);
            return Files.isRegularFile(p) && s.endsWith(".jar") ? p.toString() : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    public synchronized void stop() {
        state = State.STOPPED;
        Process p = process;
        process = null;
        if (p != null) {
            try { p.getOutputStream().close(); } catch (IOException ignored) { }
            p.destroy();
        }
    }

    public void restart() {
        stop();
        restarts = 0;
        start();
    }

    // ---- HTTP ----

    private CompletableFuture<JsonElement> call(String method, String path, JsonObject body) {
        Transport t = fake;
        if (t != null) return t.call(method, path, body);
        if (state != State.READY) return CompletableFuture.failedFuture(new IOException("bridge " + state.name().toLowerCase() + (lastError.isEmpty() ? "" : ": " + lastError)));
        HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofSeconds(30))
                .header("authorization", "Bearer " + token)
                .header("content-type", "application/json");
        rb.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(GSON.toJson(body), StandardCharsets.UTF_8));
        return http.sendAsync(rb.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)).thenApply(r -> {
            JsonElement j = JsonParser.parseString(r.body());
            if (r.statusCode() >= 400) {
                String msg = j.isJsonObject() && j.getAsJsonObject().has("error") ? j.getAsJsonObject().get("error").getAsString() : ("HTTP " + r.statusCode());
                throw new BridgeException(msg);
            }
            return j;
        });
    }

    public CompletableFuture<JsonObject> health() { return call("GET", "/health", null).thenApply(JsonElement::getAsJsonObject); }

    public CompletableFuture<JsonObject> submitDesign(Path scan, String prompt, String owner) {
        JsonObject b = new JsonObject();
        b.addProperty("kind", "design");
        b.addProperty("scan", scan.toAbsolutePath().toString());
        b.addProperty("prompt", prompt);
        b.addProperty("owner", owner);
        return call("POST", "/jobs", b).thenApply(JsonElement::getAsJsonObject);
    }

    public CompletableFuture<JsonObject> submitRevise(String parent, String instruction, String owner) {
        JsonObject b = new JsonObject();
        b.addProperty("kind", "revise");
        b.addProperty("parent", parent);
        b.addProperty("prompt", instruction);
        b.addProperty("owner", owner);
        return call("POST", "/jobs", b).thenApply(JsonElement::getAsJsonObject);
    }

    public CompletableFuture<JsonObject> job(String id) { return call("GET", "/jobs/" + id, null).thenApply(JsonElement::getAsJsonObject); }

    public CompletableFuture<Boolean> cancel(String id) {
        return call("DELETE", "/jobs/" + id, null).thenApply(j -> j.getAsJsonObject().get("cancelled").getAsBoolean());
    }

    public static final class BridgeException extends RuntimeException {
        public BridgeException(String m) { super(m); }
    }
}
