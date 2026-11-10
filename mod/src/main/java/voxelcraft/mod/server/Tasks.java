package voxelcraft.mod.server;

import net.minecraft.server.MinecraftServer;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import voxelcraft.mod.VoxelCraft;

import java.util.ArrayList;
import java.util.List;

/** Work spread over server ticks (scanning, instant placement, undo) so big jobs never freeze the server. */
public final class Tasks {
    public interface TickTask {
        /** Do one slice of work; return true when finished. */
        boolean tick(MinecraftServer server);
        default void abort(String why) {}
    }

    private static final List<TickTask> TASKS = new ArrayList<>();

    public static void add(TickTask t) { TASKS.add(t); }

    public static int running() { return TASKS.size(); }

    @SubscribeEvent
    public static void onTick(ServerTickEvent.Post e) {
        if (TASKS.isEmpty()) return;
        for (TickTask t : List.copyOf(TASKS)) {
            boolean done;
            try {
                done = t.tick(e.getServer());
            } catch (RuntimeException ex) {
                VoxelCraft.LOG.error("[voxelcraft] task failed", ex);
                t.abort(ex.toString());
                done = true;
            }
            if (done) TASKS.remove(t);
        }
    }

    @SubscribeEvent
    public static void onStopping(ServerStoppingEvent e) {
        for (TickTask t : TASKS) t.abort("server stopping");
        TASKS.clear();
    }

    private Tasks() {}
}
