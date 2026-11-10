package voxelcraft.mod.blueprint;

import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

import java.util.Optional;

/** Replace one block (all its states, or one exact state) by another block, keeping facing/half/shape etc. */
public final class MaterialSwap {
    /** Carry over every property the target block also has (same name and a value it accepts). */
    public static BlockState carry(BlockState from, Block to) {
        BlockState out = to.defaultBlockState();
        for (Property<?> p : from.getProperties()) {
            Property<?> q = to.getStateDefinition().getProperty(p.getName());
            if (q != null) out = copy(from, p, out, q);
        }
        return out;
    }

    private static <A extends Comparable<A>, B extends Comparable<B>> BlockState copy(BlockState from, Property<A> p, BlockState out, Property<B> q) {
        Optional<B> v = q.getValue(p.getName(from.getValue(p)));
        return v.isPresent() ? out.setValue(q, v.get()) : out;
    }

    /**
     * @param exact true: only cells whose state equals {@code from}; false: every state of from's block
     * @return number of cells changed
     */
    public static int apply(Blueprint bp, BlockState from, Block to, boolean exact) {
        int n = 0;
        for (int i = 0; i < bp.blocks.size(); i++) {
            Blueprint.Entry e = bp.blocks.get(i);
            boolean hit = exact ? e.state() == from : e.state().getBlock() == from.getBlock();
            if (!hit) continue;
            bp.blocks.set(i, new Blueprint.Entry(e.pos(), carry(e.state(), to), e.nbt()));
            n++;
        }
        return n;
    }

    private MaterialSwap() {}
}
