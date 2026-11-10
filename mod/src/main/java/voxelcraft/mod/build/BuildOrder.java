package voxelcraft.mod.build;

import net.minecraft.core.BlockPos;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.state.BlockState;
import voxelcraft.mod.blueprint.Blueprint;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Placement order (docs/mod-bridge.md): dig-outs first (top down, so sand/gravel never drops into the hole),
 * then layer by layer bottom up with full blocks before attached ones (torches, doors, stairs, slabs, plants),
 * and fluids last so nothing floods half a building.
 */
public final class BuildOrder {
    public static int phase(BlockState s) {
        if (s.isAir()) return 0;
        if (s.getBlock() instanceof LiquidBlock) return 3;
        return Block.isShapeFullBlock(s.getCollisionShape(EmptyBlockGetter.INSTANCE, BlockPos.ZERO)) ? 1 : 2;
    }

    public static List<Blueprint.Entry> sort(List<Blueprint.Entry> in) {
        List<Blueprint.Entry> out = new ArrayList<>(in);
        out.sort(Comparator.<Blueprint.Entry>comparingInt(e -> {
                    int p = phase(e.state());
                    return p == 0 ? 0 : p == 3 ? 2 : 1;
                })
                .thenComparingInt(e -> phase(e.state()) == 0 ? -e.pos().getY() : e.pos().getY())
                .thenComparingInt(e -> phase(e.state()))
                .thenComparingInt(e -> e.pos().getZ())
                .thenComparingInt(e -> e.pos().getX()));
        return out;
    }

    private BuildOrder() {}
}
