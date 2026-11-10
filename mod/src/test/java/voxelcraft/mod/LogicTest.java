package voxelcraft.mod;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.CandleBlock;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.SlabBlock;
import net.minecraft.world.level.block.StairBlock;
import net.minecraft.world.level.block.BedBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.minecraft.world.level.block.state.properties.Half;
import net.minecraft.world.level.block.state.properties.SlabType;
import org.junit.jupiter.api.Test;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.MaterialSwap;
import voxelcraft.mod.build.BuildOrder;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.scan.ScanEncoder;
import voxelcraft.mod.scan.ScanTask;

import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** Pure logic (needs the game registries, provided by the MDG unit-test launcher). */
class LogicTest {
    @Test
    void itemRequirements() {
        BlockState door = Blocks.OAK_DOOR.defaultBlockState();
        assertEquals(Items.OAK_DOOR, ItemRequirement.of(door.setValue(DoorBlock.HALF, DoubleBlockHalf.LOWER)).getItem());
        assertTrue(ItemRequirement.of(door.setValue(DoorBlock.HALF, DoubleBlockHalf.UPPER)).isEmpty());
        assertFalse(ItemRequirement.unplaceable(door.setValue(DoorBlock.HALF, DoubleBlockHalf.UPPER)), "upper halves are placed for free");
        assertTrue(ItemRequirement.of(Blocks.RED_BED.defaultBlockState().setValue(BedBlock.PART, BedPart.HEAD)).isEmpty());
        assertEquals(2, ItemRequirement.of(Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.DOUBLE)).getCount());
        assertEquals(1, ItemRequirement.of(Blocks.OAK_SLAB.defaultBlockState()).getCount());
        assertEquals(3, ItemRequirement.of(Blocks.CANDLE.defaultBlockState().setValue(CandleBlock.CANDLES, 3)).getCount());
        assertEquals(Items.DIRT, ItemRequirement.of(Blocks.FARMLAND.defaultBlockState()).getItem());
        assertEquals(Items.DIRT, ItemRequirement.of(Blocks.DIRT_PATH.defaultBlockState()).getItem());
        assertEquals(Items.WATER_BUCKET, ItemRequirement.of(Blocks.WATER.defaultBlockState()).getItem());
        assertEquals(Items.TORCH, ItemRequirement.of(Blocks.WALL_TORCH.defaultBlockState()).getItem());
        assertTrue(ItemRequirement.of(Blocks.FIRE.defaultBlockState()).isEmpty());
        assertTrue(ItemRequirement.unplaceable(Blocks.FIRE.defaultBlockState()));
        assertTrue(ItemRequirement.unplaceable(Blocks.BEDROCK.defaultBlockState()));
        assertTrue(ItemRequirement.of(Blocks.AIR.defaultBlockState()).isEmpty());
    }

    @Test
    void bill() {
        Blueprint bp = new Blueprint("t", "t", BlockPos.ZERO, new net.minecraft.core.Vec3i(2, 2, 2));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(0, 0, 0), Blocks.STONE.defaultBlockState(), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(1, 0, 0), Blocks.STONE.defaultBlockState(), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(0, 1, 0), Blocks.OAK_SLAB.defaultBlockState().setValue(SlabBlock.TYPE, SlabType.DOUBLE), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(1, 1, 0), Blocks.OAK_SLAB.defaultBlockState(), null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(1, 1, 1), Blocks.AIR.defaultBlockState(), null));
        var bill = ItemRequirement.bill(bp, null);
        assertEquals(3, bill.get(Items.OAK_SLAB));
        assertEquals(2, bill.get(Items.STONE));
        assertEquals(Items.OAK_SLAB, bill.keySet().iterator().next(), "largest first");
        assertEquals(2, bill.size());
    }

    @Test
    void buildOrder() {
        List<Blueprint.Entry> in = List.of(
                new Blueprint.Entry(new BlockPos(0, 2, 0), Blocks.WATER.defaultBlockState(), null),
                new Blueprint.Entry(new BlockPos(0, 1, 0), Blocks.WALL_TORCH.defaultBlockState(), null),
                new Blueprint.Entry(new BlockPos(1, 1, 0), Blocks.STONE.defaultBlockState(), null),
                new Blueprint.Entry(new BlockPos(0, 0, 0), Blocks.STONE.defaultBlockState(), null),
                new Blueprint.Entry(new BlockPos(0, 0, 1), Blocks.AIR.defaultBlockState(), null),
                new Blueprint.Entry(new BlockPos(0, 3, 1), Blocks.AIR.defaultBlockState(), null));
        List<Blueprint.Entry> out = BuildOrder.sort(in);
        assertEquals(new BlockPos(0, 3, 1), out.get(0).pos(), "dig top-down first");
        assertEquals(new BlockPos(0, 0, 1), out.get(1).pos());
        assertEquals(new BlockPos(0, 0, 0), out.get(2).pos(), "then bottom-up");
        assertEquals(Blocks.STONE, out.get(3).state().getBlock(), "full block before the torch on its layer");
        assertEquals(Blocks.WALL_TORCH, out.get(4).state().getBlock());
        assertEquals(Blocks.WATER, out.get(5).state().getBlock(), "fluids last");
    }

    @Test
    void materialSwapKeepsProperties() {
        BlockState st = Blocks.OAK_STAIRS.defaultBlockState().setValue(StairBlock.FACING, Direction.EAST).setValue(StairBlock.HALF, Half.TOP);
        BlockState sw = MaterialSwap.carry(st, Blocks.SPRUCE_STAIRS);
        assertEquals(Blocks.SPRUCE_STAIRS, sw.getBlock());
        assertEquals(Direction.EAST, sw.getValue(StairBlock.FACING));
        assertEquals(Half.TOP, sw.getValue(StairBlock.HALF));
        assertEquals(Blocks.STONE.defaultBlockState(), MaterialSwap.carry(st, Blocks.STONE));

        Blueprint bp = new Blueprint("t", "t", BlockPos.ZERO, new net.minecraft.core.Vec3i(2, 1, 1));
        bp.blocks.add(new Blueprint.Entry(BlockPos.ZERO, st, null));
        bp.blocks.add(new Blueprint.Entry(new BlockPos(1, 0, 0), Blocks.OAK_STAIRS.defaultBlockState(), null));
        assertEquals(1, MaterialSwap.apply(bp, st, Blocks.SPRUCE_STAIRS, true));
        assertEquals(1, MaterialSwap.apply(bp, Blocks.OAK_STAIRS.defaultBlockState(), Blocks.BIRCH_STAIRS, false));
        assertEquals(Blocks.BIRCH_STAIRS, bp.blocks.get(1).state().getBlock());
        assertEquals(Blocks.SPRUCE_STAIRS, bp.blocks.get(0).state().getBlock());
    }

    @Test
    void stateString() {
        assertEquals("minecraft:stone", ScanTask.stateString(Blocks.STONE.defaultBlockState()));
        BlockState st = Blocks.OAK_STAIRS.defaultBlockState().setValue(StairBlock.FACING, Direction.EAST);
        assertEquals("minecraft:oak_stairs[facing=east,half=bottom,shape=straight,waterlogged=false]", ScanTask.stateString(st));
    }

    /** Writes test/fixtures/mod-scan.scan.json.gz, which test/modscan.test.ts decodes with the Node reader. */
    @Test
    void scanFixture() throws Exception {
        int w = 3, h = 2, d = 4;
        int[] idx = new int[w * h * d];
        for (int y = 0; y < h; y++)
            for (int z = 0; z < d; z++)
                for (int x = 0; x < w; x++) idx[(y * d + z) * w + x] = y == 0 ? 1 : (x == 2 && z == 3 ? 2 : 0);
        JsonObject meta = new JsonObject();
        meta.addProperty("name", "fixture");
        meta.addProperty("loader", "neoforge");
        JsonArray o = new JsonArray(); o.add(10); o.add(64); o.add(-5);
        meta.add("origin", o);
        JsonArray s = new JsonArray(); s.add(w); s.add(h); s.add(d);
        meta.add("size", s);
        JsonObject sc = new JsonObject(); sc.addProperty("id", "voxelcraft");
        meta.add("scanner", sc);
        List<ScanEncoder.Entry> pal = List.of(new ScanEncoder.Entry("minecraft:air", null, null, null),
                new ScanEncoder.Entry("minecraft:stone", List.of("minecraft:base_stone_overworld"), "#707070", null),
                new ScanEncoder.Entry(ScanTask.stateString(Blocks.OAK_STAIRS.defaultBlockState()), null, null, null));
        assertArrayEquals(new byte[]{3, 1, 2, 0, 5, 7}, java.util.Arrays.copyOf(ScanEncoder.rle(new int[]{1, 1, 1, 0, 0, 7, 7, 7, 7, 7}), 6));
        String dir = System.getProperty("voxelcraft.fixtureDir");
        Path out = dir != null ? Path.of(dir) : Files.createTempDirectory("vc");
        Files.createDirectories(out);
        try (OutputStream os = new FileOutputStream(out.resolve("mod-scan.scan.json.gz").toFile())) {
            ScanEncoder.writeGzip(ScanEncoder.toJson(meta, pal, idx), os);
        }
    }
}
