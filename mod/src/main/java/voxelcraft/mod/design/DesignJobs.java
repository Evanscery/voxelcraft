package voxelcraft.mod.design;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.reflect.TypeToken;
import net.minecraft.ChatFormatting;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.Style;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.storage.LevelResource;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.bridge.BridgeManager;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * AI design jobs started from this world: who asked, what the bridge says about them, and the blueprint they
 * produced. Saved as <world>/voxelcraft/jobs.json so status survives a restart. Polls the bridge every 2 s.
 */
public final class DesignJobs {
    public static final class Rec {
        public String id, kind, prompt, parent, status = "queued", phase = "queued", error, critique, preview, blueprint, ownerName, scan;
        public UUID owner;
        public int iteration, maxIterations;
        public long created;

        public boolean active() { return "queued".equals(status) || "running".equals(status); }
    }

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final List<Consumer<Rec>> LISTENERS = new CopyOnWriteArrayList<>();
    private static List<Rec> jobs;
    private static MinecraftServer loadedFor;
    private static int tick;
    private static boolean polling;

    public static void onChange(Consumer<Rec> l) { LISTENERS.add(l); }

    private static Path file(MinecraftServer s) { return s.getWorldPath(LevelResource.ROOT).resolve("voxelcraft").resolve("jobs.json"); }

    public static synchronized List<Rec> all(MinecraftServer s) {
        if (jobs == null || loadedFor != s) {
            loadedFor = s;
            jobs = new ArrayList<>();
            try {
                Path f = file(s);
                if (Files.exists(f)) {
                    List<Rec> l = GSON.fromJson(Files.readString(f, StandardCharsets.UTF_8), new TypeToken<List<Rec>>() {}.getType());
                    if (l != null) jobs.addAll(l);
                }
            } catch (IOException | RuntimeException e) {
                VoxelCraft.LOG.warn("[voxelcraft] cannot read jobs.json: {}", e.toString());
            }
        }
        return jobs;
    }

    public static Rec find(MinecraftServer s, String id) {
        for (Rec r : all(s)) if (r.id.equals(id) || r.id.endsWith(id)) return r;
        return null;
    }

    public static List<Rec> of(MinecraftServer s, UUID owner) {
        return all(s).stream().filter(r -> owner.equals(r.owner)).toList();
    }

    private static void save(MinecraftServer s) {
        try {
            Path f = file(s);
            Files.createDirectories(f.getParent());
            Files.writeString(f, GSON.toJson(all(s)), StandardCharsets.UTF_8);
        } catch (IOException e) {
            VoxelCraft.LOG.warn("[voxelcraft] cannot write jobs.json: {}", e.toString());
        }
    }

    /** Record a job the bridge accepted. */
    public static Rec add(MinecraftServer s, JsonObject job, ServerPlayer owner, Path scan) {
        Rec r = new Rec();
        r.id = job.get("id").getAsString();
        r.kind = job.get("kind").getAsString();
        r.prompt = job.get("prompt").getAsString();
        r.parent = job.has("parent") ? job.get("parent").getAsString() : null;
        r.owner = owner == null ? null : owner.getUUID();
        r.ownerName = owner == null ? "console" : owner.getGameProfile().getName();
        r.scan = scan == null ? null : scan.toString();
        r.created = System.currentTimeMillis();
        all(s).add(r);
        save(s);
        fire(r);
        return r;
    }

    private static void fire(Rec r) { for (Consumer<Rec> l : LISTENERS) l.accept(r); }

    @SubscribeEvent
    public static void onTick(ServerTickEvent.Post e) {
        if (++tick % 40 != 0 || polling) return;
        MinecraftServer s = e.getServer();
        List<Rec> active = all(s).stream().filter(Rec::active).toList();
        if (active.isEmpty() || BridgeManager.get().state() != BridgeManager.State.READY) return;
        polling = true;
        int[] left = {active.size()};
        for (Rec r : active) {
            BridgeManager.get().job(r.id).whenComplete((j, err) -> s.execute(() -> {
                if (j != null) update(s, r, j);
                if (--left[0] == 0) polling = false;
            }));
        }
    }

    private static void update(MinecraftServer s, Rec r, JsonObject j) {
        String status = str(j, "status"), phase = str(j, "phase");
        int it = j.has("iteration") ? j.get("iteration").getAsInt() : 0;
        String crit = str(j, "critique"), prev = str(j, "preview");
        boolean changed = !status.equals(r.status) || !phase.equals(r.phase) || it != r.iteration
                || (prev != null && !prev.equals(r.preview)) || (crit != null && !crit.equals(r.critique));
        r.status = status;
        r.phase = phase;
        r.iteration = it;
        r.maxIterations = j.has("maxIterations") ? j.get("maxIterations").getAsInt() : r.maxIterations;
        r.critique = crit;
        r.preview = prev;
        r.error = str(j, "error");
        if ("done".equals(status) && r.blueprint == null) {
            JsonObject res = j.getAsJsonObject("result");
            try {
                var origin = res.getAsJsonArray("origin");
                String name = r.prompt.length() > 24 ? r.prompt.substring(0, 24) : r.prompt;
                BlueprintStore.Meta m = BlueprintStore.get(s).importStructure(Path.of(res.get("nbt").getAsString()),
                        res.has("image") ? Path.of(res.get("image").getAsString()) : null, name,
                        new BlockPos(origin.get(0).getAsInt(), origin.get(1).getAsInt(), origin.get(2).getAsInt()),
                        r.id, r.prompt, str(res, "summary"), r.ownerName);
                r.blueprint = m.id;
                changed = true;
                notifyOwner(s, r, Component.translatable("voxelcraft.job.done", m.name, m.blocks).withStyle(ChatFormatting.GREEN)
                        .append(" ").append(link("voxelcraft.job.take", "/voxelcraft take " + m.id)));
                var bp = BlueprintStore.get(s).get(m.id);
                if (bp != null && bp.unknownCells() > 0)
                    notifyOwner(s, r, Component.translatable("voxelcraft.blueprint.unknown_blocks", bp.unknownCells(), String.join(", ", bp.unknown.keySet())).withStyle(ChatFormatting.GOLD));
            } catch (IOException | RuntimeException ex) {
                r.status = "failed";
                r.error = "import failed: " + ex.getMessage();
            }
        }
        if ("failed".equals(r.status) && changed) notifyOwner(s, r, Component.translatable("voxelcraft.job.failed", shortId(r.id), r.error == null ? "?" : r.error).withStyle(ChatFormatting.RED));
        if (changed) {
            save(s);
            fire(r);
        }
    }

    public static String shortId(String id) { return id.length() > 6 ? id.substring(id.length() - 6) : id; }

    public static Component link(String key, String command) {
        return Component.translatable(key).withStyle(Style.EMPTY.withColor(ChatFormatting.AQUA).withUnderlined(true)
                .withClickEvent(new ClickEvent(ClickEvent.Action.RUN_COMMAND, command))
                .withHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT, Component.literal(command))));
    }

    private static void notifyOwner(MinecraftServer s, Rec r, Component msg) {
        if (r.owner == null) {
            VoxelCraft.LOG.info("[voxelcraft] job {}: {}", r.id, msg.getString());
            return;
        }
        ServerPlayer p = s.getPlayerList().getPlayer(r.owner);
        if (p != null) p.sendSystemMessage(msg);
    }

    private static String str(JsonObject j, String k) {
        return j.has(k) && !j.get(k).isJsonNull() ? j.get(k).getAsString() : null;
    }

    private DesignJobs() {}
}
