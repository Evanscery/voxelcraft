package voxelcraft.mod.command;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.suggestion.SuggestionProvider;
import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.arguments.coordinates.BlockPosArgument;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import voxelcraft.mod.Config;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.build.InstantPlace;
import voxelcraft.mod.design.DesignJobs;
import voxelcraft.mod.design.DesignService;
import voxelcraft.mod.server.Tasks;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

/**
 * /voxelcraft scan|design|revise|jobs|cancel|take|blueprints|import|place|undo|bridge
 * Everything the GUI does is also reachable here (and from the server console).
 */
public final class VoxelCommands {
    private static final SuggestionProvider<CommandSourceStack> JOBS = (c, b) ->
            SharedSuggestionProvider.suggest(DesignJobs.all(c.getSource().getServer()).stream().map(r -> DesignJobs.shortId(r.id)), b);
    private static final SuggestionProvider<CommandSourceStack> BLUEPRINTS = (c, b) ->
            SharedSuggestionProvider.suggest(BlueprintStore.get(c.getSource().getServer()).list().stream().map(m -> m.id), b);

    public static void register(CommandDispatcher<CommandSourceStack> d) {
        d.register(Commands.literal("voxelcraft")
                .then(Commands.literal("scan").requires(DesignService::mayDesign)
                        .then(Commands.argument("from", BlockPosArgument.blockPos()).then(Commands.argument("to", BlockPosArgument.blockPos())
                                .executes(c -> scan(c, "scan"))
                                .then(Commands.argument("name", StringArgumentType.word()).executes(c -> scan(c, StringArgumentType.getString(c, "name")))))))
                .then(Commands.literal("design").requires(DesignService::mayDesign)
                        .then(Commands.argument("from", BlockPosArgument.blockPos()).then(Commands.argument("to", BlockPosArgument.blockPos())
                                .then(Commands.argument("prompt", StringArgumentType.greedyString()).executes(VoxelCommands::design)))))
                .then(Commands.literal("revise").requires(DesignService::mayDesign)
                        .then(Commands.argument("job", StringArgumentType.word()).suggests(JOBS)
                                .then(Commands.argument("instruction", StringArgumentType.greedyString()).executes(VoxelCommands::revise))))
                .then(Commands.literal("jobs").executes(VoxelCommands::jobs))
                .then(Commands.literal("cancel").then(Commands.argument("job", StringArgumentType.word()).suggests(JOBS).executes(VoxelCommands::cancel)))
                .then(Commands.literal("take").then(Commands.argument("blueprint", StringArgumentType.word()).suggests(BLUEPRINTS).executes(VoxelCommands::take)))
                .then(Commands.literal("blueprints").executes(VoxelCommands::blueprints))
                .then(Commands.literal("import").requires(s -> s.hasPermission(2))
                        .then(Commands.argument("file", StringArgumentType.string()).executes(VoxelCommands::importNbt)))
                .then(Commands.literal("place").requires(s -> s.hasPermission(2))
                        .then(Commands.argument("blueprint", StringArgumentType.word()).suggests(BLUEPRINTS)
                                .executes(c -> place(c, null))
                                .then(Commands.argument("pos", BlockPosArgument.blockPos()).executes(c -> place(c, BlockPosArgument.getBlockPos(c, "pos"))))))
                .then(Commands.literal("undo").executes(VoxelCommands::undo))
                .then(Commands.literal("bridge").requires(s -> s.hasPermission(2))
                        .then(Commands.literal("status").executes(VoxelCommands::bridgeStatus))
                        .then(Commands.literal("restart").executes(c -> {
                            BridgeManager.get().restart();
                            c.getSource().sendSuccess(() -> Component.translatable("voxelcraft.bridge.restarting"), false);
                            return 1;
                        }))));
    }

    private static BoundingBox box(CommandContext<CommandSourceStack> c) throws CommandSyntaxException {
        return BoundingBox.fromCorners(BlockPosArgument.getLoadedBlockPos(c, "from"), BlockPosArgument.getLoadedBlockPos(c, "to"));
    }

    private static int scan(CommandContext<CommandSourceStack> c, String name) throws CommandSyntaxException {
        BoundingBox b = box(c);
        CommandSourceStack src = c.getSource();
        Component bad = DesignService.checkBox(b);
        if (bad != null) {
            src.sendFailure(bad);
            return 0;
        }
        DesignService.scan(src.getLevel(), b, name, r -> {
            if (r.error() != null) src.sendFailure(Component.translatable("voxelcraft.scan.failed", r.error()));
            else src.sendSuccess(() -> Component.translatable("voxelcraft.scan.written", r.file().toString(), r.nonAir()), false);
        });
        return 1;
    }

    private static int design(CommandContext<CommandSourceStack> c) throws CommandSyntaxException {
        CommandSourceStack src = c.getSource();
        DesignService.design(src.getLevel(), box(c), StringArgumentType.getString(c, "prompt"), src.getPlayer(),
                m -> src.sendSuccess(() -> m, false), r -> {});
        return 1;
    }

    private static int revise(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        DesignJobs.Rec parent = DesignJobs.find(src.getServer(), StringArgumentType.getString(c, "job"));
        if (parent == null || !"done".equals(parent.status)) {
            src.sendFailure(Component.translatable("voxelcraft.job.not_done"));
            return 0;
        }
        DesignService.revise(src.getServer(), parent, StringArgumentType.getString(c, "instruction"), src.getPlayer(), m -> src.sendSuccess(() -> m, false), r -> {});
        return 1;
    }

    private static int jobs(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        ServerPlayer p = src.getPlayer();
        List<DesignJobs.Rec> list = p == null || src.hasPermission(2) ? DesignJobs.all(src.getServer()) : DesignJobs.of(src.getServer(), p.getUUID());
        if (list.isEmpty()) src.sendSuccess(() -> Component.translatable("voxelcraft.job.none"), false);
        for (DesignJobs.Rec r : list.subList(Math.max(0, list.size() - 10), list.size())) {
            Component line = Component.literal(DesignJobs.shortId(r.id) + " ").withStyle(ChatFormatting.GRAY)
                    .append(Component.literal(r.status + "/" + r.phase + (r.maxIterations > 0 ? " " + r.iteration + "/" + r.maxIterations : "") + " ").withStyle(r.active() ? ChatFormatting.YELLOW : "done".equals(r.status) ? ChatFormatting.GREEN : ChatFormatting.RED))
                    .append(Component.literal(r.prompt.length() > 40 ? r.prompt.substring(0, 40) + "…" : r.prompt).withStyle(ChatFormatting.WHITE));
            if (r.blueprint != null) line = line.copy().append(" ").append(DesignJobs.link("voxelcraft.job.take", "/voxelcraft take " + r.blueprint));
            Component fl = line;
            src.sendSuccess(() -> fl, false);
        }
        return list.size();
    }

    private static int cancel(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        DesignJobs.Rec r = DesignJobs.find(src.getServer(), StringArgumentType.getString(c, "job"));
        if (r == null) {
            src.sendFailure(Component.translatable("voxelcraft.job.unknown"));
            return 0;
        }
        MinecraftServer s = src.getServer();
        BridgeManager.get().cancel(r.id).whenComplete((ok, err) -> s.execute(() -> {
            if (err != null) src.sendFailure(Component.literal(DesignService.rootMessage(err)));
            else src.sendSuccess(() -> Component.translatable(ok ? "voxelcraft.job.cancelled" : "voxelcraft.job.not_active"), false);
        }));
        return 1;
    }

    /** Hand out a blueprint item. Anyone may take their own designs; operators may take any. */
    private static int take(CommandContext<CommandSourceStack> c) throws CommandSyntaxException {
        CommandSourceStack src = c.getSource();
        ServerPlayer p = src.getPlayerOrException();
        BlueprintStore store = BlueprintStore.get(src.getServer());
        BlueprintStore.Meta m = store.meta(StringArgumentType.getString(c, "blueprint"));
        if (m == null) {
            src.sendFailure(Component.translatable("voxelcraft.blueprint.unknown"));
            return 0;
        }
        if (!src.hasPermission(2) && !src.getServer().isSingleplayerOwner(p.getGameProfile()) && m.owner != null && !m.owner.equals(p.getGameProfile().getName())) {
            src.sendFailure(Component.translatable("voxelcraft.blueprint.not_yours"));
            return 0;
        }
        Blueprint bp = store.get(m.id);
        p.getInventory().placeItemBackInInventory(blueprintItem(bp));
        src.sendSuccess(() -> Component.translatable("voxelcraft.blueprint.given", m.name), false);
        return 1;
    }

    public static ItemStack blueprintItem(Blueprint bp) {
        ItemStack st = new ItemStack(ModRegistry.BLUEPRINT.get());
        st.set(ModRegistry.PLACEMENT.get(), Placement.inPlace(bp));
        st.set(net.minecraft.core.component.DataComponents.CUSTOM_NAME, Component.literal(bp.name).withStyle(ChatFormatting.AQUA));
        return st;
    }

    private static int blueprints(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        List<BlueprintStore.Meta> list = BlueprintStore.get(src.getServer()).list();
        if (list.isEmpty()) src.sendSuccess(() -> Component.translatable("voxelcraft.blueprint.none"), false);
        for (BlueprintStore.Meta m : list) {
            Component line = Component.literal(m.id + "  ").withStyle(ChatFormatting.GRAY)
                    .append(Component.literal(m.name + "  " + m.size[0] + "×" + m.size[1] + "×" + m.size[2] + "  " + m.blocks + " ").withStyle(ChatFormatting.WHITE))
                    .append(DesignJobs.link("voxelcraft.job.take", "/voxelcraft take " + m.id));
            src.sendSuccess(() -> line, false);
        }
        return list.size();
    }

    /** Import any structure .nbt (e.g. a run's final.nbt or a Create schematic); anchored at the caller's feet. */
    private static int importNbt(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        String f = StringArgumentType.getString(c, "file");
        Path p = Path.of(f);
        if (!p.isAbsolute()) p = BridgeManager.root().resolve("import").resolve(f);
        if (!Files.exists(p)) {
            src.sendFailure(Component.translatable("voxelcraft.import.missing", p.toString()));
            return 0;
        }
        try {
            String name = p.getFileName().toString().replaceAll("\\.nbt$", "");
            BlueprintStore.Meta m = BlueprintStore.get(src.getServer()).importStructure(p, null, name, BlockPos.containing(src.getPosition()), null, null, null,
                    src.getPlayer() == null ? null : src.getPlayer().getGameProfile().getName());
            src.sendSuccess(() -> Component.translatable("voxelcraft.import.done", m.id, m.blocks).append(" ").append(DesignJobs.link("voxelcraft.job.take", "/voxelcraft take " + m.id)), false);
            return 1;
        } catch (IOException | RuntimeException e) {
            src.sendFailure(Component.translatable("voxelcraft.import.failed", e.getMessage()));
            return 0;
        }
    }

    private static int place(CommandContext<CommandSourceStack> c, BlockPos at) {
        CommandSourceStack src = c.getSource();
        Blueprint bp = BlueprintStore.get(src.getServer()).get(StringArgumentType.getString(c, "blueprint"));
        if (bp == null) {
            src.sendFailure(Component.translatable("voxelcraft.blueprint.unknown"));
            return 0;
        }
        Placement pl = Placement.inPlace(bp);
        if (at != null) pl = pl.withAnchor(at);
        startInstant(src, bp, pl);
        return 1;
    }

    public static void startInstant(CommandSourceStack src, Blueprint bp, Placement pl) {
        UUID who = src.getPlayer() == null ? new UUID(0, 0) : src.getPlayer().getUUID();
        src.sendSuccess(() -> Component.translatable("voxelcraft.place.started", bp.name, bp.blocks.size()), false);
        Tasks.add(new InstantPlace(src.getLevel(), bp, pl, Config.INSTANT_PER_TICK.get(), who, err -> {
            if (err != null) src.sendFailure(Component.literal(err));
            else src.sendSuccess(() -> Component.translatable("voxelcraft.place.done", bp.name).append(" ").append(DesignJobs.link("voxelcraft.place.undo", "/voxelcraft undo")), false);
        }));
    }

    private static int undo(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        UUID who = src.getPlayer() == null ? new UUID(0, 0) : src.getPlayer().getUUID();
        String label = InstantPlace.undo(who, Config.INSTANT_PER_TICK.get(), err -> src.sendSuccess(() -> Component.translatable("voxelcraft.undo.done"), false));
        if (label == null) {
            src.sendFailure(Component.translatable("voxelcraft.undo.none"));
            return 0;
        }
        src.sendSuccess(() -> Component.translatable("voxelcraft.undo.started", label), false);
        return 1;
    }

    private static int bridgeStatus(CommandContext<CommandSourceStack> c) {
        CommandSourceStack src = c.getSource();
        BridgeManager b = BridgeManager.get();
        src.sendSuccess(() -> Component.translatable("voxelcraft.bridge.status", b.state().name(), BridgeManager.bridgeDir().toString(), b.lastError()), false);
        if (b.state() == BridgeManager.State.READY) {
            MinecraftServer s = src.getServer();
            b.health().whenComplete((h, err) -> s.execute(() -> src.sendSuccess(() -> Component.literal(err != null ? DesignService.rootMessage(err) : h.toString()), false)));
        }
        return 1;
    }

    private VoxelCommands() {}
}
