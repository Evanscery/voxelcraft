package voxelcraft.mod.build;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import org.jetbrains.annotations.Nullable;
import voxelcraft.mod.blueprint.Blueprint;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * What a build walks through. The blueprint is a diff against the scanned terrain (unlisted cells = keep).
 * "Clear area" adds every unlisted cell of the design box as air, so a design moved somewhere else replaces
 * whatever stands there (trees, terrain, old buildings) instead of being mixed into it.
 * Two-block things (doors, tall plants, beds) are placed as a pair from their lower half / foot, never one half alone.
 */
public final class BuildPlan {
    public static List<Blueprint.Entry> entries(Blueprint bp, boolean clearArea) {
        List<Blueprint.Entry> all = new ArrayList<>(bp.blocks);
        if (clearArea) {
            Set<Long> listed = new HashSet<>(bp.blocks.size() * 2);
            for (Blueprint.Entry e : bp.blocks) listed.add(e.pos().asLong());
            BlockState air = Blocks.AIR.defaultBlockState();
            for (int y = 0; y < bp.size.getY(); y++)
                for (int z = 0; z < bp.size.getZ(); z++)
                    for (int x = 0; x < bp.size.getX(); x++) {
                        BlockPos p = new BlockPos(x, y, z);
                        if (!listed.contains(p.asLong())) all.add(new Blueprint.Entry(p, air, null));
                    }
        }
        return BuildOrder.sort(all);
    }

    /** The other half of a two-block thing, in world space. */
    public record Half(BlockPos pos, BlockState state) {}

    /** For a lower door / tall-plant half or a bed foot: where the upper half / head goes and its state. */
    public static @Nullable Half upperOf(BlockPos at, BlockState s) {
        if (s.hasProperty(BlockStateProperties.DOUBLE_BLOCK_HALF) && s.getValue(BlockStateProperties.DOUBLE_BLOCK_HALF) == DoubleBlockHalf.LOWER)
            return new Half(at.above(), s.setValue(BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.UPPER));
        if (s.hasProperty(BlockStateProperties.BED_PART) && s.getValue(BlockStateProperties.BED_PART) == BedPart.FOOT && s.hasProperty(BlockStateProperties.HORIZONTAL_FACING)) {
            Direction f = s.getValue(BlockStateProperties.HORIZONTAL_FACING);
            return new Half(at.relative(f), s.setValue(BlockStateProperties.BED_PART, BedPart.HEAD));
        }
        return null;
    }

    /** For an upper half / bed head: where its paid-for lower half / foot is and its state. */
    public static @Nullable Half lowerOf(BlockPos at, BlockState s) {
        if (s.hasProperty(BlockStateProperties.DOUBLE_BLOCK_HALF) && s.getValue(BlockStateProperties.DOUBLE_BLOCK_HALF) == DoubleBlockHalf.UPPER)
            return new Half(at.below(), s.setValue(BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.LOWER));
        if (s.hasProperty(BlockStateProperties.BED_PART) && s.getValue(BlockStateProperties.BED_PART) == BedPart.HEAD && s.hasProperty(BlockStateProperties.HORIZONTAL_FACING)) {
            Direction f = s.getValue(BlockStateProperties.HORIZONTAL_FACING);
            return new Half(at.relative(f.getOpposite()), s.setValue(BlockStateProperties.BED_PART, BedPart.FOOT));
        }
        return null;
    }

    private BuildPlan() {}
}
