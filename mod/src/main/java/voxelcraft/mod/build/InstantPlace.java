package voxelcraft.mod.build;

import net.minecraft.core.BlockPos;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Entity;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.server.Tasks;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

/** Creative / operator placement: the whole design (optionally clearing the rest of its box), a few thousand blocks per tick, with an undo snapshot. */
public final class InstantPlace implements Tasks.TickTask {
    public record Undo(ServerLevel level, List<WorldWriter.Before> cells, List<UUID> entities, String label) {}

    private static final Map<UUID, Deque<Undo>> UNDO = new HashMap<>();
    private static final int UNDO_DEPTH = 3;

    private final ServerLevel level;
    private final Blueprint bp;
    private final Placement pl;
    private final List<Blueprint.Entry> order;
    private final int perTick;
    private final UUID who;
    private final Consumer<String> done;
    private final List<WorldWriter.Before> before = new ArrayList<>();
    private final List<UUID> spawned = new ArrayList<>();
    private int i;

    public InstantPlace(ServerLevel level, Blueprint bp, Placement pl, int perTick, UUID who, Consumer<String> done) {
        this(level, bp, pl, false, perTick, who, done);
    }

    /** clearArea: also turn every unused cell of the design box into air (see BuildPlan). */
    public InstantPlace(ServerLevel level, Blueprint bp, Placement pl, boolean clearArea, int perTick, UUID who, Consumer<String> done) {
        this.level = level;
        this.bp = bp;
        this.pl = pl;
        this.order = BuildPlan.entries(bp, clearArea);
        this.perTick = perTick;
        this.who = who;
        this.done = done;
    }

    @Override
    public boolean tick(MinecraftServer server) {
        int end = Math.min(order.size(), i + perTick);
        for (; i < end; i++) {
            Blueprint.Entry e = order.get(i);
            BlockPos p = pl.world(bp, e.pos());
            if (!level.isInWorldBounds(p)) continue;
            if (e.state().isAir() && level.getBlockState(p).isAir()) continue;
            before.add(WorldWriter.snapshot(level, p));
            WorldWriter.place(level, p, pl.state(e.state()), e.nbt(), false);
        }
        if (i < order.size()) return false;
        for (Blueprint.EntityEntry e : bp.entities) {
            Entity ent = WorldWriter.spawn(level, bp, pl, e);
            if (ent != null) spawned.add(ent.getUUID());
        }
        if (who != null) {
            Deque<Undo> q = UNDO.computeIfAbsent(who, k -> new ArrayDeque<>());
            q.push(new Undo(level, before, spawned, bp.name));
            while (q.size() > UNDO_DEPTH) q.removeLast();
        }
        done.accept(null);
        return true;
    }

    @Override
    public void abort(String why) { done.accept(why); }

    public static int undoDepth(UUID who) {
        Deque<Undo> q = UNDO.get(who);
        return q == null ? 0 : q.size();
    }

    /** Undo the last instant placement of this player; returns its label or null. */
    public static String undo(UUID who, int perTick, Consumer<String> done) {
        Deque<Undo> q = UNDO.get(who);
        if (q == null || q.isEmpty()) return null;
        Undo u = q.pop();
        for (UUID id : u.entities()) {
            Entity e = u.level().getEntity(id);
            if (e != null) e.discard();
        }
        Tasks.add(new Tasks.TickTask() {
            int k = u.cells().size() - 1;

            @Override
            public boolean tick(MinecraftServer server) {
                int stop = Math.max(-1, k - perTick);
                for (; k > stop; k--) WorldWriter.restore(u.level(), u.cells().get(k));
                if (k >= 0) return false;
                done.accept(null);
                return true;
            }
        });
        return u.label();
    }
}
