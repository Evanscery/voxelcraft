package voxelcraft.mod.build;

import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.minecraft.world.level.block.state.properties.IntegerProperty;
import net.minecraft.world.level.block.state.properties.SlabType;
import net.minecraft.world.level.material.Fluids;
import voxelcraft.mod.blueprint.Blueprint;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What a survival build has to pay for each block (the usual schematic-mod rules):
 * two-block things (doors, beds, tall plants) count once; double slabs cost 2 slabs; candles, sea pickles,
 * snow layers, turtle eggs and petals cost their count; farmland and paths cost dirt; fluid sources cost a
 * bucket (the empty bucket comes back); blocks with no item (fire, portals, piston heads) cost nothing and
 * are skipped by the builder. Container contents are never copied in survival.
 */
public final class ItemRequirement {
    /** Blocks the builder never places in survival (no item, or would be free resources). */
    private static final Set<Block> SKIP = Set.of(Blocks.FIRE, Blocks.SOUL_FIRE, Blocks.NETHER_PORTAL, Blocks.END_PORTAL, Blocks.END_GATEWAY,
            Blocks.PISTON_HEAD, Blocks.MOVING_PISTON, Blocks.BUBBLE_COLUMN, Blocks.FROSTED_ICE, Blocks.BEDROCK, Blocks.BARRIER,
            Blocks.STRUCTURE_VOID, Blocks.LIGHT, Blocks.SPAWNER, Blocks.REINFORCED_DEEPSLATE, Blocks.BUDDING_AMETHYST);
    private static final List<IntegerProperty> COUNTS = List.of(BlockStateProperties.CANDLES, BlockStateProperties.PICKLES,
            BlockStateProperties.LAYERS, BlockStateProperties.EGGS, BlockStateProperties.FLOWER_AMOUNT);

    /** Item cost of one blueprint cell; EMPTY when the cell is free (air, upper halves) or unplaceable. */
    public static ItemStack of(BlockState s) {
        if (s.isAir()) return ItemStack.EMPTY;
        Block b = s.getBlock();
        if (b instanceof LiquidBlock) {
            if (!s.getFluidState().isSource()) return ItemStack.EMPTY;
            if (s.getFluidState().getType() == Fluids.WATER) return new ItemStack(Items.WATER_BUCKET);
            if (s.getFluidState().getType() == Fluids.LAVA) return new ItemStack(Items.LAVA_BUCKET);
            return ItemStack.EMPTY;
        }
        if (SKIP.contains(b)) return ItemStack.EMPTY;
        if (s.hasProperty(BlockStateProperties.DOUBLE_BLOCK_HALF) && s.getValue(BlockStateProperties.DOUBLE_BLOCK_HALF) == DoubleBlockHalf.UPPER) return ItemStack.EMPTY;
        if (s.hasProperty(BlockStateProperties.BED_PART) && s.getValue(BlockStateProperties.BED_PART) == BedPart.HEAD) return ItemStack.EMPTY;
        if (b == Blocks.FARMLAND || b == Blocks.DIRT_PATH) return new ItemStack(Items.DIRT);
        Item item = b.asItem();
        if (item == Items.AIR) return ItemStack.EMPTY;
        int n = 1;
        if (s.hasProperty(BlockStateProperties.SLAB_TYPE) && s.getValue(BlockStateProperties.SLAB_TYPE) == SlabType.DOUBLE) n = 2;
        for (IntegerProperty p : COUNTS) if (s.hasProperty(p)) n = s.getValue(p);
        return new ItemStack(item, n);
    }

    /** True when the builder must leave this cell alone in survival (nothing to pay with). */
    public static boolean unplaceable(BlockState s) {
        return !s.isAir() && of(s).isEmpty() && !upperHalf(s) && !(s.getBlock() instanceof LiquidBlock);
    }

    public static boolean upperHalf(BlockState s) {
        return (s.hasProperty(BlockStateProperties.DOUBLE_BLOCK_HALF) && s.getValue(BlockStateProperties.DOUBLE_BLOCK_HALF) == DoubleBlockHalf.UPPER)
                || (s.hasProperty(BlockStateProperties.BED_PART) && s.getValue(BlockStateProperties.BED_PART) == BedPart.HEAD);
    }

    /** Item for an entity entry (boat, painting, item frame, armor stand...), via its pick result. */
    public static ItemStack ofEntity(CompoundTag nbt, Level level) {
        Entity e = EntityType.create(nbt, level).orElse(null);
        if (e == null) return ItemStack.EMPTY;
        ItemStack st = e.getPickResult();
        return st == null ? ItemStack.EMPTY : st.copyWithCount(1);
    }

    /** Whole bill of materials, largest first. */
    public static Map<Item, Integer> bill(Blueprint bp, Level level) {
        Map<Item, Integer> m = new LinkedHashMap<>();
        for (Blueprint.Entry e : bp.blocks) {
            ItemStack st = of(e.state());
            if (!st.isEmpty()) m.merge(st.getItem(), st.getCount(), Integer::sum);
        }
        if (level != null) for (Blueprint.EntityEntry e : bp.entities) {
            ItemStack st = ofEntity(e.nbt(), level);
            if (!st.isEmpty()) m.merge(st.getItem(), 1, Integer::sum);
        }
        Map<Item, Integer> sorted = new LinkedHashMap<>();
        m.entrySet().stream().sorted(Map.Entry.<Item, Integer>comparingByValue().reversed()).forEach(x -> sorted.put(x.getKey(), x.getValue()));
        return sorted;
    }

    private ItemRequirement() {}
}
