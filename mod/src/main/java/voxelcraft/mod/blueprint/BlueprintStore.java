package voxelcraft.mod.blueprint;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Blueprints saved with the world: <world>/voxelcraft/blueprints/<id>.nbt (+ .json meta, optional .jpg preview). */
public final class BlueprintStore {
    public static final class Meta {
        public String id, name, jobId, prompt, summary, owner;
        public int[] origin, size;
        public long created;
        public int blocks;
        public boolean preview;
        /** Bumped on every edit so clients drop their cached copy. */
        public int revision;
    }

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static BlueprintStore instance;
    private static MinecraftServer instanceServer;

    private final MinecraftServer server;
    private final Path dir;
    private final Map<String, Meta> metas = new LinkedHashMap<>();
    private final Map<String, Blueprint> cache = new HashMap<>();

    public static BlueprintStore get(MinecraftServer server) {
        if (instance == null || instanceServer != server) {
            instance = new BlueprintStore(server);
            instanceServer = server;
        }
        return instance;
    }

    private BlueprintStore(MinecraftServer server) {
        this.server = server;
        this.dir = server.getWorldPath(LevelResource.ROOT).resolve("voxelcraft").resolve("blueprints");
        try {
            Files.createDirectories(dir);
            try (var files = Files.list(dir)) {
                files.filter(p -> p.toString().endsWith(".json")).sorted().forEach(p -> {
                    try {
                        Meta m = GSON.fromJson(Files.readString(p, StandardCharsets.UTF_8), Meta.class);
                        if (m != null && m.id != null) metas.put(m.id, m);
                    } catch (IOException | RuntimeException ignored) {
                    }
                });
            }
        } catch (IOException e) {
            throw new IllegalStateException("cannot open blueprint store " + dir, e);
        }
    }

    public Path dir() { return dir; }

    public List<Meta> list() { return new ArrayList<>(metas.values()); }

    public Meta meta(String id) { return metas.get(id); }

    public Path previewFile(String id) { return dir.resolve(id + ".jpg"); }

    /** Copy a structure .nbt (plus optional preview image) into the store and index it. */
    public Meta importStructure(Path nbt, Path preview, String name, BlockPos origin, String jobId, String prompt, String summary, String owner) throws IOException {
        String id = newId(name);
        Files.copy(nbt, dir.resolve(id + ".nbt"), StandardCopyOption.REPLACE_EXISTING);
        Meta m = new Meta();
        m.id = id;
        m.name = name;
        m.jobId = jobId;
        m.prompt = prompt;
        m.summary = summary;
        m.owner = owner;
        m.origin = new int[]{origin.getX(), origin.getY(), origin.getZ()};
        m.created = System.currentTimeMillis();
        if (preview != null && Files.exists(preview)) {
            Files.copy(preview, previewFile(id), StandardCopyOption.REPLACE_EXISTING);
            m.preview = true;
        }
        Blueprint bp = load(id, m);
        m.size = new int[]{bp.size.getX(), bp.size.getY(), bp.size.getZ()};
        m.blocks = bp.solidCount();
        metas.put(id, m);
        writeMeta(m);
        return m;
    }

    public Blueprint get(String id) {
        Meta m = metas.get(id);
        if (m == null) return null;
        Blueprint bp = cache.get(id);
        if (bp == null) {
            try {
                bp = load(id, m);
            } catch (IOException e) {
                return null;
            }
        }
        return bp;
    }

    private Blueprint load(String id, Meta m) throws IOException {
        CompoundTag tag = NbtIo.readCompressed(dir.resolve(id + ".nbt"), NbtAccounter.unlimitedHeap());
        Blueprint bp = Blueprint.fromStructure(id, m.name, new BlockPos(m.origin[0], m.origin[1], m.origin[2]), tag,
                server.registryAccess().lookupOrThrow(Registries.BLOCK));
        cache.put(id, bp);
        return bp;
    }

    /** Persist an edited blueprint (material swap) and bump its revision. */
    public void save(Blueprint bp) throws IOException {
        NbtIo.writeCompressed(bp.toStructure(SharedConstants.getCurrentVersion().getDataVersion().getVersion()), dir.resolve(bp.id + ".nbt"));
        Meta m = metas.get(bp.id);
        m.revision++;
        m.blocks = bp.solidCount();
        writeMeta(m);
        cache.put(bp.id, bp);
    }

    private void writeMeta(Meta m) throws IOException {
        Files.writeString(dir.resolve(m.id + ".json"), GSON.toJson(m), StandardCharsets.UTF_8);
    }

    private String newId(String name) {
        String base = name.toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
        if (base.isEmpty()) base = "blueprint";
        if (base.length() > 24) base = base.substring(0, 24);
        String id = base;
        for (int i = 2; metas.containsKey(id) || Files.exists(dir.resolve(id + ".nbt")); i++) id = base + "-" + i;
        return id;
    }
}
