package voxelcraft.mod.gametest;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.nbt.NbtIo;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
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

/** In-world tests (runGameTestServer): scan round trip, builder machine with a linked chest, instant place + undo. */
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

    @GameTest(template = "empty", timeoutTicks = 400)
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
        AtomicReference<Boolean> refilled = new AtomicReference<>(false);
        h.succeedWhen(() -> {
            if (!refilled.get()) {
                h.assertTrue(be.status == BuilderBlockEntity.Status.RETRY, "waiting for the first pass, status " + be.status);
                h.assertTrue(be.missing.getOrDefault(Items.STONE, 0) == 1, "missing stone " + be.missing);
                h.assertTrue(be.missing.getOrDefault(Items.OAK_PLANKS, 0) == 1, "missing plank " + be.missing);
                h.assertBlockPresent(Blocks.AIR, new BlockPos(3, 1, 3));
                h.assertTrue(be.items.getStackInSlot(1).is(Items.DIRT), "dug dirt goes to the buffer");
                h.assertTrue(c.getItem(0).isEmpty(), "chest emptied");
                c.setItem(1, new ItemStack(Items.STONE, 1));
                c.setItem(2, new ItemStack(Items.OAK_PLANKS, 1));
                refilled.set(true);
                h.fail("refilled, keep going");
            }
            h.assertTrue(be.status == BuilderBlockEntity.Status.DONE, "status " + be.status);
            for (int x = 0; x < 2; x++)
                for (int z = 0; z < 2; z++) h.assertBlockPresent(Blocks.STONE, new BlockPos(1 + x, 1, 1 + z));
            h.assertBlockPresent(Blocks.OAK_PLANKS, new BlockPos(1, 2, 1));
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
