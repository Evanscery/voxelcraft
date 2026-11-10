package voxelcraft.mod.design;

import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import voxelcraft.mod.Config;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.scan.ScanTask;
import voxelcraft.mod.server.Tasks;

import java.util.function.Consumer;

/** Scan → submit to the bridge, shared by the command and the survey-wand screen. */
public final class DesignService {
    public static boolean mayDesign(ServerPlayer p) {
        MinecraftServer s = p.getServer();
        return s != null && (s.isSingleplayerOwner(p.getGameProfile()) || p.hasPermissions(Config.PERMISSION_LEVEL.get()));
    }

    public static boolean mayDesign(CommandSourceStack src) {
        ServerPlayer p = src.getPlayer();
        return p == null ? src.hasPermission(2) : mayDesign(p);
    }

    /** Validate the box; returns an error message or null. */
    public static Component checkBox(BoundingBox box) {
        long vol = (long) box.getXSpan() * box.getYSpan() * box.getZSpan();
        if (vol > Config.MAX_SCAN_VOLUME.get()) return Component.translatable("voxelcraft.scan.too_big", vol, Config.MAX_SCAN_VOLUME.get());
        if (box.getXSpan() < 4 || box.getZSpan() < 4 || box.getYSpan() < 4) return Component.translatable("voxelcraft.scan.too_small");
        return null;
    }

    public static void scan(ServerLevel level, BoundingBox box, String name, Consumer<ScanTask.Result> done) {
        Tasks.add(new ScanTask(level, box, name, Config.SCAN_PER_TICK.get(), done));
    }

    /**
     * Scan the box and start an AI design. {@code say} receives progress lines; {@code started} gets the job.
     */
    public static void design(ServerLevel level, BoundingBox box, String prompt, ServerPlayer owner, Consumer<Component> say, Consumer<DesignJobs.Rec> started) {
        Component bad = checkBox(box);
        if (bad != null) {
            say.accept(bad.copy().withStyle(ChatFormatting.RED));
            return;
        }
        if (BridgeManager.get().state() != BridgeManager.State.READY) {
            say.accept(Component.translatable("voxelcraft.bridge.not_ready", BridgeManager.get().state().name(), BridgeManager.get().lastError()).withStyle(ChatFormatting.RED));
            return;
        }
        MinecraftServer server = level.getServer();
        say.accept(Component.translatable("voxelcraft.scan.started", box.getXSpan(), box.getYSpan(), box.getZSpan()));
        scan(level, box, "site", r -> {
            if (r.error() != null) {
                say.accept(Component.translatable("voxelcraft.scan.failed", r.error()).withStyle(ChatFormatting.RED));
                return;
            }
            if (r.nonAir() == 0) say.accept(Component.translatable("voxelcraft.scan.empty").withStyle(ChatFormatting.YELLOW));
            BridgeManager.get().submitDesign(r.file(), prompt, owner == null ? "console" : owner.getGameProfile().getName())
                    .whenComplete((job, err) -> server.execute(() -> {
                        if (err != null) {
                            say.accept(Component.translatable("voxelcraft.job.submit_failed", rootMessage(err)).withStyle(ChatFormatting.RED));
                            return;
                        }
                        DesignJobs.Rec rec = DesignJobs.add(server, job, owner, r.file());
                        say.accept(Component.translatable("voxelcraft.job.submitted", DesignJobs.shortId(rec.id)).withStyle(ChatFormatting.GREEN));
                        started.accept(rec);
                    }));
        });
    }

    public static void revise(MinecraftServer server, DesignJobs.Rec parent, String instruction, ServerPlayer owner, Consumer<Component> say, Consumer<DesignJobs.Rec> started) {
        BridgeManager.get().submitRevise(parent.id, instruction, owner == null ? "console" : owner.getGameProfile().getName())
                .whenComplete((job, err) -> server.execute(() -> {
                    if (err != null) {
                        say.accept(Component.translatable("voxelcraft.job.submit_failed", rootMessage(err)).withStyle(ChatFormatting.RED));
                        return;
                    }
                    DesignJobs.Rec rec = DesignJobs.add(server, job, owner, parent.scan == null ? null : java.nio.file.Path.of(parent.scan));
                    say.accept(Component.translatable("voxelcraft.job.submitted", DesignJobs.shortId(rec.id)).withStyle(ChatFormatting.GREEN));
                    started.accept(rec);
                }));
    }

    public static String rootMessage(Throwable t) {
        while (t.getCause() != null && t.getCause() != t) t = t.getCause();
        return t.getMessage() == null ? t.toString() : t.getMessage();
    }

    private DesignService() {}
}
