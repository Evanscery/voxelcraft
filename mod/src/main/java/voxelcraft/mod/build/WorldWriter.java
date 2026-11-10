package voxelcraft.mod.build;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.DoubleTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;

/** Shared block/entity placement for instant placement, undo and the builder machine. */
public final class WorldWriter {
    /** Keys that would duplicate items in survival (container contents, jukebox discs, lecterns...). */
    private static final String[] LOOT_KEYS = {"Items", "Item", "RecordItem", "Book", "LootTable", "LootTableSeed", "item", "Inventory"};

    public static void place(ServerLevel level, BlockPos pos, BlockState s, CompoundTag nbt, boolean survival) {
        int flags = s.getBlock() instanceof LiquidBlock ? Block.UPDATE_ALL : Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE;
        level.setBlock(pos, s, flags);
        if (nbt != null) {
            BlockEntity be = level.getBlockEntity(pos);
            if (be != null) {
                CompoundTag t = nbt.copy();
                if (survival) for (String k : LOOT_KEYS) t.remove(k);
                t.putInt("x", pos.getX());
                t.putInt("y", pos.getY());
                t.putInt("z", pos.getZ());
                be.loadWithComponents(t, level.registryAccess());
                be.setChanged();
            }
        }
        // Fences, walls, panes and stairs connect to what is now around them (as a structure block would do)
        reshape(level, pos);
        for (Direction d : Direction.values()) reshape(level, pos.relative(d));
    }

    private static void reshape(ServerLevel level, BlockPos p) {
        BlockState cur = level.getBlockState(p);
        if (cur.isAir()) return;
        BlockState upd = Block.updateFromNeighbourShapes(cur, level, p);
        if (upd != cur && !upd.isAir()) level.setBlock(p, upd, Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE);
    }

    /** Snapshot of a cell before we overwrite it (for undo). */
    public record Before(BlockPos pos, BlockState state, CompoundTag nbt) {}

    public static Before snapshot(ServerLevel level, BlockPos pos) {
        BlockEntity be = level.getBlockEntity(pos);
        return new Before(pos.immutable(), level.getBlockState(pos), be == null ? null : be.saveWithoutMetadata(level.registryAccess()));
    }

    public static void restore(ServerLevel level, Before b) {
        level.setBlock(b.pos(), b.state(), Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE);
        if (b.nbt() != null) {
            BlockEntity be = level.getBlockEntity(b.pos());
            if (be != null) be.loadWithComponents(b.nbt(), level.registryAccess());
        }
    }

    public static Entity spawn(ServerLevel level, Blueprint bp, Placement pl, Blueprint.EntityEntry e) {
        Vec3 w = pl.world(bp, e.pos());
        CompoundTag t = e.nbt().copy();
        t.remove("UUID");
        ListTag pos = new ListTag();
        pos.add(DoubleTag.valueOf(w.x));
        pos.add(DoubleTag.valueOf(w.y));
        pos.add(DoubleTag.valueOf(w.z));
        t.put("Pos", pos);
        return EntityType.create(t, level).map(ent -> {
            // same as StructureTemplate#placeEntities
            float yaw = ent.rotate(pl.rotation());
            yaw += ent.mirror(pl.mirror()) - ent.getYRot();
            ent.moveTo(w.x, w.y, w.z, yaw, ent.getXRot());
            level.addFreshEntity(ent);
            return ent;
        }).orElse(null);
    }

    private WorldWriter() {}
}
