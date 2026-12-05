package voxelcraft.mod.gametest;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.Tag;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.build.InstantPlace;
import voxelcraft.mod.scan.GameCatalog;
import voxelcraft.mod.scan.ScanTask;
import voxelcraft.mod.server.Tasks;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.GZIPInputStream;

/** In-world tests (runGameTestServer): scan round trip, builder machine (Start, material check, pairs), clear area, instant place + undo. See also {@link FlowGameTests}. */
@GameTestHolder(VoxelCraft.MODID)
@PrefixGameTestTemplate(false)
public final class VoxelGameTests {
    /** A 3-block-wide test design: 2×2 stone floor, one oak plank on top, one dig-out cell. */
    private static Blueprint design(GameTestHelper h, String name) throws Exception {
        Blueprint bp = new Blueprint("t", name, h.absolutePos(new BlockPos(1, 1, 1)), new Vec3i(3, 3, 3));
        for (int x = 0; x < 2; x++)
            for (int z = 0; z < 2; z++) bp.blocks.add(new Blueprint.Entry(new BlockPos(x, 0, z), Blocks.STONE.defaultBlockState(), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(0, 1, 0), Blocks.OAK_PLANKS.defaultBlockState(), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(2, 0, 2), Blocks.AIR.defaultBlockState(), null));
        Path tmp = Files.createTempFile("vc-gt", ".nbt");
        NbtIo.writeCompressed(bp.toStructure(SharedConstants.getCurrentVersion().getDataVersion().getVersion()), tmp);
        BlueprintStore.Meta m = BlueprintStore.get(h.getLevel().getServer()).importStructure(tmp, null, name, bp.origin, null, null, null, null);
        Files.deleteIfExists(tmp);
        return BlueprintStore.get(h.getLevel().getServer()).get(m.id);
    }

    /** Import a blueprint through the store like a finished job would; {@code unknownId} adds one cell with a block this game lacks. */
    private static Blueprint store(GameTestHelper h, Blueprint src, String unknownId) throws Exception {
        Path tmp = structureFile(src, unknownId);
        BlueprintStore.Meta m = BlueprintStore.get(h.getLevel().getServer()).importStructure(tmp, null, src.name, src.origin, null, null, null, null);
        Files.deleteIfExists(tmp);
        return BlueprintStore.get(h.getLevel().getServer()).get(m.id);
    }

    static Path structureFile(Blueprint src, String unknownId) throws Exception {
        CompoundTag root = src.toStructure(SharedConstants.getCurrentVersion().getDataVersion().getVersion());
        if (unknownId != null) {
            ListTag pal = root.getList("palette", Tag.TAG_COMPOUND);
            CompoundTag e = new CompoundTag();
            e.putString("Name", unknownId);
            pal.add(e);
            CompoundTag b = new CompoundTag();
            ListTag pos = new ListTag();
            for (int v : new int[]{src.size.getX() - 1, 0, src.size.getZ() - 1}) pos.add(IntTag.valueOf(v));
            b.put("pos", pos);
            b.putInt("state", pal.size() - 1);
            root.getList("blocks", Tag.TAG_COMPOUND).add(b);
        }
        Path tmp = Files.createTempFile("vc-gt", ".nbt");
        NbtIo.writeCompressed(root, tmp);
        return tmp;
    }

    @GameTest(template = "empty", timeoutTicks = 200)
    public static void scanRoundTrip(GameTestHelper h) {
        h.setBlock(new BlockPos(1, 1, 1), Blocks.STONE);
        h.setBlock(new BlockPos(2, 1, 1), Blocks.OAK_STAIRS);
        h.setBlock(new BlockPos(3, 2, 3), Blocks.WATER);
        BlockPos a = h.absolutePos(new BlockPos(0, 1, 0)), b = h.absolutePos(new BlockPos(4, 3, 4));
        AtomicReference<ScanTask.Result> res = new AtomicReference<>();
        Tasks.add(new ScanTask(h.getLevel(), BoundingBox.fromCorners(a, b), "gametest", 16, res::set)); // small slices: crosses ticks
        h.succeedWhen(() -> {
            ScanTask.Result r = res.get();
            h.assertTrue(r != null, "scan not finished");
            h.assertTrue(r.error() == null, "scan error " + r.error());
            try {
                String txt = new String(new GZIPInputStream(Files.newInputStream(r.file())).readAllBytes(), StandardCharsets.UTF_8);
                JsonObject root = JsonParser.parseString(txt).getAsJsonObject();
                h.assertTrue("voxelcraft-scan@1".equals(root.get("format").getAsString()), "format");
                JsonArray size = root.getAsJsonObject("meta").getAsJsonArray("size");
                int w = size.get(0).getAsInt(), hh = size.get(1).getAsInt(), d = size.get(2).getAsInt();
                h.assertTrue(w == 5 && hh == 3 && d == 5, "size " + size);
                JsonArray pal = root.getAsJsonArray("palette");
                h.assertTrue("minecraft:air".equals(pal.get(0).getAsJsonObject().get("state").getAsString()), "palette[0] air");
                int[] idx = decode(root.getAsJsonObject("blocks").get("data").getAsString(), w * hh * d);
                String at111 = pal.get(idx[(0 * d + 1) * w + 1]).getAsJsonObject().get("state").getAsString();
                String at211 = pal.get(idx[(0 * d + 1) * w + 2]).getAsJsonObject().get("state").getAsString();
                JsonObject water = pal.get(idx[(1 * d + 3) * w + 3]).getAsJsonObject();
                h.assertTrue("minecraft:stone".equals(at111), "stone at 1,1,1: " + at111);
                h.assertTrue(at211.startsWith("minecraft:oak_stairs[facing="), "stairs: " + at211);
                h.assertTrue(water.has("fluid"), "water entry carries its fluid");
                h.assertTrue(r.nonAir() >= 3, "nonAir " + r.nonAir()); // water may have started to flow
                h.assertTrue("../catalog.json".equals(root.getAsJsonObject("meta").get("catalog").getAsString()), "meta points to the game catalog");
                h.assertTrue(Files.exists(r.file().getParent().resolve(root.getAsJsonObject("meta").get("catalog").getAsString())), "catalog written next to the scans");
                Files.deleteIfExists(r.file());
            } catch (java.io.IOException e) {
                throw new RuntimeException(e);
            }
        });
    }

    private static int[] decode(String b64, int n) {
        byte[] buf = Base64.getDecoder().decode(b64);
        int[] out = new int[n];
        int[] pos = {0};
        int k = 0;
        while (pos[0] < buf.length && k < n) {
            int run = varint(buf, pos), id = varint(buf, pos);
            for (int i = 0; i < run && k < n; i++) out[k++] = id;
        }
        if (k != n) throw new IllegalStateException("decoded " + k + " of " + n);
        return out;
    }

    private static int varint(byte[] b, int[] p) {
        int v = 0, s = 0, c;
        do {
            c = b[p[0]++] & 0xff;
            v |= (c & 0x7f) << s;
            s += 7;
        } while ((c & 0x80) != 0);
        return v;
    }

    @GameTest(template = "empty", timeoutTicks = 500)
    public static void builderUsesLinkedChest(GameTestHelper h) throws Exception {
        Blueprint bp = design(h, "gt-builder");
        h.setBlock(new BlockPos(3, 1, 3), Blocks.DIRT); // to be dug out (local 2,0,2)
        BlockPos machine = new BlockPos(6, 1, 1), chest = new BlockPos(6, 1, 3);
        h.setBlock(machine, ModRegistry.BUILDER.get());
        h.setBlock(chest, Blocks.CHEST.defaultBlockState().setValue(ChestBlock.FACING, net.minecraft.core.Direction.NORTH));
        ChestBlockEntity c = (ChestBlockEntity) h.getBlockEntity(chest);
        c.setItem(0, new ItemStack(Items.STONE, 3)); // one stone and the plank are missing
        BuilderBlockEntity be = (BuilderBlockEntity) h.getBlockEntity(machine);
        be.toggleLink(h.absolutePos(chest));
        ItemStack st = new ItemStack(ModRegistry.BLUEPRINT.get());
        st.set(ModRegistry.PLACEMENT.get(), Placement.inPlace(bp));
        be.items.setStackInSlot(0, st);
        h.startSequence()
                .thenIdle(30)
                .thenExecute(() -> {
                    // a blueprint never starts by itself: the screen shows what is needed first
                    h.assertTrue(!be.enabled && be.status == BuilderBlockEntity.Status.OFF, "must wait for Start, status " + be.status);
                    h.assertBlockPresent(Blocks.DIRT, new BlockPos(3, 1, 3));
                    h.assertBlockPresent(Blocks.AIR, new BlockPos(1, 1, 1));
                    BuilderBlockEntity.Mat stone = mat(be, Items.STONE), plank = mat(be, Items.OAK_PLANKS);
                    h.assertTrue(stone != null && stone.need() == 4 && stone.have() == 3 && stone.missing() == 1, "stone row " + be.report);
                    h.assertTrue(plank != null && plank.need() == 1 && plank.have() == 0, "plank row " + be.report);
                    h.assertTrue(be.missingTotal() == 2, "missing total " + be.missingTotal());
                    h.assertTrue(be.todo == 6, "cells left " + be.todo); // 4 stone + plank + dig
                    be.setEnabled(true);
                })
                .thenWaitUntil(() -> {
                    h.assertTrue(be.status == BuilderBlockEntity.Status.RETRY, "first pass, status " + be.status);
                    h.assertTrue(be.missing.getOrDefault(Items.STONE, 0) == 1, "missing stone " + be.missing);
                    h.assertTrue(be.missing.getOrDefault(Items.OAK_PLANKS, 0) == 1, "missing plank " + be.missing);
                    h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 1, 3));
                    h.assertTrue(be.items.getStackInSlot(1).is(Items.DIRT), "dug dirt goes to the buffer");
                    h.assertTrue(c.getItem(0).isEmpty(), "chest emptied");
                })
                .thenExecute(() -> {
                    c.setItem(1, new ItemStack(Items.STONE, 1));
                    c.setItem(2, new ItemStack(Items.OAK_PLANKS, 1));
                })
                .thenWaitUntil(() -> {
                    h.assertTrue(be.status == BuilderBlockEntity.Status.DONE, "status " + be.status);
                    for (int x = 0; x < 2; x++)
                        for (int z = 0; z < 2; z++) h.assertBlockPresent(Blocks.STONE, new BlockPos(1 + x, 1, 1 + z));
                    h.assertBlockPresent(Blocks.OAK_PLANKS, new BlockPos(1, 2, 1));
                })
                .thenSucceed();
    }

    private static BuilderBlockEntity.Mat mat(BuilderBlockEntity be, net.minecraft.world.item.Item it) {
        return be.report.stream().filter(m -> m.item() == it).findFirst().orElse(null);
    }

    /** Doors and beds: never a lone upper half / head without paying for the item; with it, both halves at once. */
    @GameTest(template = "empty", timeoutTicks = 500)
    public static void builderPairsNoFreeHalves(GameTestHelper h) throws Exception {
        Blueprint src = new Blueprint("t", "gt-pairs", h.absolutePos(new BlockPos(1, 1, 1)), new Vec3i(4, 2, 3));
        BlockState door = Blocks.OAK_DOOR.defaultBlockState();
        src.blocks.add(new Blueprint.Entry(new BlockPos(0, 0, 0), door, null));
        src.blocks.add(new Blueprint.Entry(new BlockPos(0, 1, 0), door.setValue(BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.UPPER), null));
        BlockState bed = Blocks.RED_BED.defaultBlockState().setValue(BlockStateProperties.HORIZONTAL_FACING, net.minecraft.core.Direction.SOUTH);
        // head listed first, like a scan would: it must still wait for the foot
        src.blocks.add(new Blueprint.Entry(new BlockPos(2, 0, 1), bed.setValue(BlockStateProperties.BED_PART, BedPart.HEAD), null));
        src.blocks.add(new Blueprint.Entry(new BlockPos(2, 0, 0), bed.setValue(BlockStateProperties.BED_PART, BedPart.FOOT), null));
        Blueprint bp = store(h, src, null);
        BlockPos machine = new BlockPos(6, 1, 6), chest = new BlockPos(5, 1, 6);
        h.setBlock(machine, ModRegistry.BUILDER.get());
        h.setBlock(chest, Blocks.CHEST.defaultBlockState().setValue(ChestBlock.FACING, net.minecraft.core.Direction.NORTH));
        ChestBlockEntity c = (ChestBlockEntity) h.getBlockEntity(chest);
        BuilderBlockEntity be = (BuilderBlockEntity) h.getBlockEntity(machine);
        be.toggleLink(h.absolutePos(chest));
        ItemStack st = new ItemStack(ModRegistry.BLUEPRINT.get());
        st.set(ModRegistry.PLACEMENT.get(), Placement.inPlace(bp));
        be.items.setStackInSlot(0, st);
        h.startSequence()
                .thenIdle(5)
                .thenExecute(() -> {
                    h.assertTrue(be.todo == 2, "two paid cells (door, bed), got " + be.todo + " " + be.report);
                    BuilderBlockEntity.Mat d = mat(be, Items.OAK_DOOR), b = mat(be, Items.RED_BED);
                    h.assertTrue(d != null && d.need() == 1 && b != null && b.need() == 1, "one door, one bed " + be.report);
                    be.setEnabled(true);
                })
                .thenWaitUntil(() -> h.assertTrue(be.status == BuilderBlockEntity.Status.RETRY, "pass without materials, status " + be.status))
                .thenExecute(() -> {
                    for (int y = 1; y <= 2; y++) h.assertBlockPresent(Blocks.AIR, new BlockPos(1, y, 1));
                    h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 1, 1));
                    h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 1, 2));
                    c.setItem(0, new ItemStack(Items.OAK_DOOR));
                    c.setItem(1, new ItemStack(Items.RED_BED));
                })
                .thenWaitUntil(() -> h.assertTrue(be.status == BuilderBlockEntity.Status.DONE, "status " + be.status))
                .thenExecute(() -> {
                    h.assertBlockProperty(new BlockPos(1, 1, 1), BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.LOWER);
                    h.assertBlockProperty(new BlockPos(1, 2, 1), BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.UPPER);
                    h.assertBlockProperty(new BlockPos(3, 1, 1), BlockStateProperties.BED_PART, BedPart.FOOT);
                    h.assertBlockProperty(new BlockPos(3, 1, 2), BlockStateProperties.BED_PART, BedPart.HEAD);
                    h.assertTrue(c.isEmpty(), "both items used");
                })
                .thenSucceed();
    }

    /** The game catalog: Sable mass rules (tag + id selectors, priority), floating materials, and a real build from the registry. */
    @GameTest(template = "empty")
    public static void catalogResolvesPhysicsData(GameTestHelper h) {
        java.util.List<String> ids = new java.util.ArrayList<>();
        net.minecraft.core.registries.BuiltInRegistries.BLOCK.keySet().forEach(k -> ids.add(k.toString()));
        java.util.List<GameCatalog.MassRule> rules = new java.util.ArrayList<>();
        for (String j : new String[]{
                "{\"selector\":\"#minecraft:planks\",\"priority\":1000,\"properties\":{\"sable:mass\":0.5}}",
                "{\"selector\":\"minecraft:oak_planks\",\"priority\":1100,\"properties\":{\"sable:mass\":0.7}}",
                "{\"selector\":\"minecraft:stone\",\"priority\":500,\"properties\":{\"sable:mass\":2.0}}",
                "{\"selector\":\"minecraft:stone\",\"priority\":100,\"properties\":{\"sable:mass\":9.0}}",
                "{\"selector\":\"minecraft:dirt\",\"properties\":{\"sable:restitution\":0.1}}"}) {
            GameCatalog.MassRule r = GameCatalog.massRule(JsonParser.parseString(j).getAsJsonObject(), "test");
            if (r != null) rules.add(r);
        }
        h.assertTrue(rules.size() == 4, "rule without sable:mass is ignored: " + rules.size());
        java.util.Map<String, Double> m = GameCatalog.masses(rules, GameCatalog::tagMembers, ids);
        h.assertTrue(m.get("minecraft:oak_planks") == 0.7, "id rule with higher priority wins over the tag: " + m.get("minecraft:oak_planks"));
        h.assertTrue(m.get("minecraft:birch_planks") == 0.5, "tag rule applies: " + m.get("minecraft:birch_planks"));
        h.assertTrue(m.get("minecraft:stone") == 2.0, "highest priority wins regardless of order: " + m.get("minecraft:stone"));
        h.assertTrue(!m.containsKey("minecraft:dirt"), "no rule = default mass");

        GameCatalog.Floating f = GameCatalog.floating(JsonParser.parseString("{\"lift_strength\":10,\"prevent_self_lift\":true}").getAsJsonObject(),
                net.minecraft.resources.ResourceLocation.fromNamespaceAndPath("aeronautics", "floating_materials/levitite.json"));
        h.assertTrue(f != null && f.lift() == 10 && f.preventSelfLift(), "floating material parsed");
        h.assertTrue(GameCatalog.select(f.blocks().get(0), GameCatalog::tagMembers, java.util.List.of("minecraft:stone", "otherns:levitite")).equals(java.util.List.of("otherns:levitite")),
                "file name names the block when the json does not: " + f.blocks());

        JsonObject cat = GameCatalog.build(h.getLevel().getServer());
        h.assertTrue(GameCatalog.FORMAT.equals(cat.get("format").getAsString()), "format");
        JsonObject blocks = cat.getAsJsonObject("blocks");
        h.assertTrue(blocks.has("minecraft:stone") && blocks.getAsJsonObject("minecraft:stone").has("c"), "vanilla block with map colour");
        h.assertTrue(blocks.has("voxelcraft:builder"), "modded block listed: " + blocks.keySet().stream().filter(k -> k.startsWith("voxelcraft:")).toList());
        h.assertTrue(cat.getAsJsonArray("mods").size() > 0 && cat.has("physics"), "mods + physics");
        h.succeed();
    }

    @GameTest(template = "empty", timeoutTicks = 200)
    public static void clearAreaDigsUnlistedCells(GameTestHelper h) throws Exception {
        Blueprint bp = design(h, "gt-clear");
        h.setBlock(new BlockPos(3, 2, 3), Blocks.OAK_LOG); // inside the box, not part of the design
        h.setBlock(new BlockPos(5, 1, 5), Blocks.OAK_LOG); // outside the box
        AtomicReference<String> placed = new AtomicReference<>();
        Tasks.add(new InstantPlace(h.getLevel(), bp, Placement.inPlace(bp), true, 4, UUID.randomUUID(), err -> placed.set(err == null ? "ok" : err)));
        h.succeedWhen(() -> {
            h.assertTrue("ok".equals(placed.get()), "placing: " + placed.get());
            h.assertBlockPresent(Blocks.STONE, new BlockPos(1, 1, 1));
            h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 2, 3));
            h.assertBlockPresent(Blocks.OAK_LOG, new BlockPos(5, 1, 5));
            int[] speed = {BuilderBlockEntity.speedFor(100), BuilderBlockEntity.speedFor(24_000), BuilderBlockEntity.speedFor(1_000_000)};
            h.assertTrue(speed[0] == 20 && speed[1] == 134 && speed[2] == 400, "auto speed " + java.util.Arrays.toString(speed));
        });
    }

    @GameTest(template = "empty", timeoutTicks = 200)
    public static void instantPlaceAndUndo(GameTestHelper h) throws Exception {
        Blueprint bp = design(h, "gt-instant");
        h.setBlock(new BlockPos(3, 1, 3), Blocks.DIRT);
        UUID who = UUID.randomUUID();
        AtomicReference<String> placed = new AtomicReference<>(), undone = new AtomicReference<>();
        Tasks.add(new InstantPlace(h.getLevel(), bp, Placement.inPlace(bp), 2, who, err -> placed.set(err == null ? "ok" : err)));
        h.succeedWhen(() -> {
            h.assertTrue("ok".equals(placed.get()), "placing: " + placed.get());
            if (undone.get() == null) {
                h.assertBlockPresent(Blocks.STONE, new BlockPos(2, 1, 2));
                h.assertBlockPresent(Blocks.OAK_PLANKS, new BlockPos(1, 2, 1));
                h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 1, 3));
                h.assertTrue(InstantPlace.undoDepth(who) == 1, "undo depth");
                String label = InstantPlace.undo(who, 2, err -> undone.set("ok"));
                h.assertTrue("gt-instant".equals(label), "label " + label);
                undone.set("started");
                h.fail("undo started");
            }
            h.assertTrue("ok".equals(undone.get()), "undo " + undone.get());
            h.assertBlockPresent(Blocks.AIR, new BlockPos(1, 1, 1));
            h.assertBlockPresent(Blocks.AIR, new BlockPos(1, 2, 1));
            h.assertBlockPresent(Blocks.DIRT, new BlockPos(3, 1, 3));
        });
    }

    private VoxelGameTests() {}
}
