package voxelcraft.mod.scan;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.material.FluidState;
import net.neoforged.fml.ModList;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.server.Tasks;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;

/** Reads a box of the world a slice per tick, then encodes and writes the scan@1 file off-thread. */
public final class ScanTask implements Tasks.TickTask {
    public record Result(Path file, String error, int nonAir) {}

    private final ServerLevel level;
    private final BoundingBox box;
    private final String name;
    private final int perTick;
    private final Consumer<Result> done;
    private final int w, h, d;
    private final int[] idx;
    private final Map<BlockState, Integer> pal = new IdentityHashMap<>();
    private final List<BlockState> states = new ArrayList<>();
    private int cursor, nonAir;
    private boolean finished;

    public ScanTask(ServerLevel level, BoundingBox box, String name, int perTick, Consumer<Result> done) {
        this.level = level;
        this.box = box;
        this.name = name;
        this.perTick = perTick;
        this.done = done;
        this.w = box.getXSpan();
        this.h = box.getYSpan();
        this.d = box.getZSpan();
        this.idx = new int[w * h * d];
        BlockState air = net.minecraft.world.level.block.Blocks.AIR.defaultBlockState();
        pal.put(air, 0);
        states.add(air);
    }

    public int volume() { return idx.length; }

    @Override
    public boolean tick(MinecraftServer server) {
        BlockPos.MutableBlockPos p = new BlockPos.MutableBlockPos();
        int end = Math.min(idx.length, cursor + perTick);
        for (int i = cursor; i < end; i++) {
            int x = i % w, z = (i / w) % d, y = i / (w * d);
            BlockState s = level.getBlockState(p.set(box.minX() + x, box.minY() + y, box.minZ() + z));
            Integer k = pal.get(s);
            if (k == null) {
                k = states.size();
                pal.put(s, k);
                states.add(s);
            }
            idx[i] = k;
            if (k != 0) nonAir++;
        }
        cursor = end;
        if (cursor < idx.length) return false;
        finished = true;
        JsonObject meta = meta();
        List<ScanEncoder.Entry> entries = new ArrayList<>(states.size());
        for (BlockState s : states) entries.add(entry(s));
        Path file = BridgeManager.root().resolve("scans").resolve(name + "-" + DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss").withZone(ZoneOffset.UTC).format(Instant.now()) + ".scan.json.gz");
        CompletableFuture.runAsync(() -> {
            try {
                Files.createDirectories(file.getParent());
                try (OutputStream out = Files.newOutputStream(file)) {
                    ScanEncoder.writeGzip(ScanEncoder.toJson(meta, entries, idx), out);
                }
                writeBlockRegistry();
                server.execute(() -> done.accept(new Result(file, null, nonAir)));
            } catch (IOException e) {
                server.execute(() -> done.accept(new Result(null, e.getMessage(), nonAir)));
            }
        });
        return true;
    }

    @Override
    public void abort(String why) {
        if (!finished) done.accept(new Result(null, why, nonAir));
    }

    private JsonObject meta() {
        JsonObject m = new JsonObject();
        m.addProperty("name", name);
        m.addProperty("mc", SharedConstants.getCurrentVersion().getName());
        m.addProperty("dataVersion", SharedConstants.getCurrentVersion().getDataVersion().getVersion());
        m.addProperty("loader", "neoforge");
        JsonArray mods = new JsonArray();
        ModList.get().getMods().forEach(mi -> {
            JsonObject o = new JsonObject();
            o.addProperty("id", mi.getModId());
            o.addProperty("version", mi.getVersion().toString());
            mods.add(o);
        });
        m.add("mods", mods);
        m.addProperty("dimension", level.dimension().location().toString());
        m.add("origin", ints(box.minX(), box.minY(), box.minZ()));
        m.add("size", ints(w, h, d));
        JsonObject scanner = new JsonObject();
        scanner.addProperty("id", VoxelCraft.MODID);
        scanner.addProperty("version", ModList.get().getModContainerById(VoxelCraft.MODID).map(c -> c.getModInfo().getVersion().toString()).orElse("dev"));
        m.add("scanner", scanner);
        m.addProperty("scannedAt", Instant.now().toString());
        return m;
    }

    private static JsonArray ints(int... v) {
        JsonArray a = new JsonArray();
        for (int i : v) a.add(i);
        return a;
    }

    /** Vanilla blocks are classified by name on the Node side; modded ones carry tags and map colour. */
    private ScanEncoder.Entry entry(BlockState s) {
        String st = stateString(s);
        boolean vanilla = st.startsWith("minecraft:");
        List<String> tags = vanilla ? null : s.getTags().map(t -> t.location().toString()).sorted().toList();
        String color = vanilla ? null : String.format("#%06x", s.getMapColor(level, BlockPos.ZERO).col & 0xffffff);
        FluidState fs = s.getFluidState();
        String fluid = s.getBlock() instanceof LiquidBlock && !fs.isEmpty() ? BuiltInRegistries.FLUID.getKey(fs.getType()).toString() : null;
        return new ScanEncoder.Entry(st, tags, color, fluid);
    }

    /** "ns:id[k=v,...]" with properties sorted by key (scan@1 convention). */
    public static String stateString(BlockState s) {
        StringBuilder sb = new StringBuilder(BuiltInRegistries.BLOCK.getKey(s.getBlock()).toString());
        if (!s.getValues().isEmpty()) {
            List<Property<?>> props = new ArrayList<>(s.getProperties());
            props.sort(Comparator.comparing(Property::getName));
            sb.append('[');
            for (int i = 0; i < props.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(props.get(i).getName()).append('=').append(valueName(s, props.get(i)));
            }
            sb.append(']');
        }
        return sb.toString();
    }

    private static <T extends Comparable<T>> String valueName(BlockState s, Property<T> p) {
        return p.getName(s.getValue(p));
    }

    private static volatile boolean registryWritten;

    /** Hook for allowing modded blocks in AI designs later: every registered block with its map colour. */
    private static void writeBlockRegistry() throws IOException {
        if (registryWritten) return;
        registryWritten = true;
        JsonArray all = new JsonArray();
        for (Block b : BuiltInRegistries.BLOCK) {
            JsonObject o = new JsonObject();
            o.addProperty("id", BuiltInRegistries.BLOCK.getKey(b).toString());
            o.addProperty("color", String.format("#%06x", b.defaultMapColor().col & 0xffffff));
            all.add(o);
        }
        JsonObject root = new JsonObject();
        root.addProperty("mc", SharedConstants.getCurrentVersion().getName());
        root.add("blocks", all);
        Files.writeString(BridgeManager.root().resolve("blocks.json"), root.toString());
    }
}
