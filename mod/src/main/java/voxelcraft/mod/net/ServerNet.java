package voxelcraft.mod.net;

import net.minecraft.ChatFormatting;
import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.Filterable;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.component.WrittenBookContent;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.neoforged.neoforge.network.PacketDistributor;
import net.neoforged.neoforge.network.handling.IPayloadContext;
import voxelcraft.mod.Config;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.MaterialSwap;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.build.InstantPlace;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.command.VoxelCommands;
import voxelcraft.mod.design.DesignJobs;
import voxelcraft.mod.design.DesignService;
import voxelcraft.mod.scan.ScanTask;
import voxelcraft.mod.server.Tasks;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Server-side payload handlers. Every handler runs on the server thread (enqueueWork). */
public final class ServerNet {
    private static final int CHUNK = 512 * 1024;

    /** Push job updates to their owner (keeps the design screen live). */
    public static void init() {
        DesignJobs.onChange(r -> {
            MinecraftServer s = net.neoforged.neoforge.server.ServerLifecycleHooks.getCurrentServer();
            if (s == null || r.owner == null) return;
            ServerPlayer p = s.getPlayerList().getPlayer(r.owner);
            if (p != null) sendJobs(p);
        });
    }

    private static ItemStack held(ServerPlayer p, Item item) {
        for (InteractionHand h : InteractionHand.values()) if (p.getItemInHand(h).is(item)) return p.getItemInHand(h);
        return ItemStack.EMPTY;
    }

    private static void say(ServerPlayer p, Component c) { p.sendSystemMessage(c); }

    public static void selectionEdit(Payloads.SelectionEdit m, IPayloadContext ctx) {
        ServerPlayer p = (ServerPlayer) ctx.player();
        ItemStack wand = held(p, ModRegistry.SURVEY_WAND.get());
        if (wand.isEmpty()) return;
        boolean near = m.sel().a().map(a -> a.closerThan(p.blockPosition(), 512)).orElse(true)
                && m.sel().b().map(b -> b.closerThan(p.blockPosition(), 512)).orElse(true);
        if (near) wand.set(ModRegistry.SELECTION.get(), m.sel());
    }

    /** To one player, if their client has our channel (vanilla clients, GameTest mock players: skipped). */
    public static void send(ServerPlayer p, CustomPacketPayload m) {
        if (p.connection != null && p.connection.hasChannel(m)) PacketDistributor.sendToPlayer(p, m);
    }

    public static void startDesign(Payloads.StartDesign m, IPayloadContext ctx) { startDesign((ServerPlayer) ctx.player(), m.prompt()); }

    /** Scan the held wand's selection and start an AI design (the design screen's "Scan and design"). */
    public static void startDesign(ServerPlayer p, String prompt) {
        ItemStack wand = held(p, ModRegistry.SURVEY_WAND.get());
        ModRegistry.Selection sel = wand.get(ModRegistry.SELECTION.get());
        if (sel == null || !sel.complete()) {
            say(p, Component.translatable("voxelcraft.wand.need_selection").withStyle(ChatFormatting.RED));
            return;
        }
        if (!DesignService.mayDesign(p)) {
            say(p, Component.translatable("voxelcraft.no_permission").withStyle(ChatFormatting.RED));
            return;
        }
        if (prompt.isBlank()) return;
        // Survival: an AI design costs one blank blueprint (consumed only once the job is accepted)
        boolean pay = !p.getAbilities().instabuild;
        if (pay && p.getInventory().countItem(ModRegistry.BLANK_BLUEPRINT.get()) < 1) {
            say(p, Component.translatable("voxelcraft.design.need_blank").withStyle(ChatFormatting.RED));
            return;
        }
        BoundingBox box = BoundingBox.fromCorners(sel.a().get(), sel.b().get());
        DesignService.design(p.serverLevel(), box, prompt, p, c -> say(p, c), rec -> {
            if (pay) consume(p, ModRegistry.BLANK_BLUEPRINT.get());
            sendJobs(p);
        });
    }

    private static void consume(ServerPlayer p, Item item) {
        for (int i = 0; i < p.getInventory().getContainerSize(); i++) {
            ItemStack st = p.getInventory().getItem(i);
            if (st.is(item)) {
                st.shrink(1);
                return;
            }
        }
    }

    private static boolean owns(ServerPlayer p, DesignJobs.Rec r) {
        return p.getUUID().equals(r.owner) || p.hasPermissions(2) || p.server.isSingleplayerOwner(p.getGameProfile());
    }

    public static void jobAction(Payloads.JobAction m, IPayloadContext ctx) { jobAction((ServerPlayer) ctx.player(), m.job(), m.action(), m.text()); }

    /** cancel | revise (text = instruction) | take | preview, on one of the player's jobs. */
    public static void jobAction(ServerPlayer p, String job, String action, String text) {
        MinecraftServer s = p.server;
        DesignJobs.Rec r = DesignJobs.find(s, job);
        if (r == null || !owns(p, r)) {
            say(p, Component.translatable("voxelcraft.job.unknown").withStyle(ChatFormatting.RED));
            return;
        }
        switch (action) {
            case "cancel" -> BridgeManager.get().cancel(r.id).whenComplete((ok, err) -> s.execute(() -> {
                if (err != null) say(p, Component.literal(DesignService.rootMessage(err)).withStyle(ChatFormatting.RED));
            }));
            case "revise" -> {
                if (!"done".equals(r.status)) {
                    say(p, Component.translatable("voxelcraft.job.not_done").withStyle(ChatFormatting.RED));
                    return;
                }
                if (text.isBlank()) return;
                if (!DesignService.mayDesign(p)) {
                    say(p, Component.translatable("voxelcraft.no_permission").withStyle(ChatFormatting.RED));
                    return;
                }
                DesignService.revise(s, r, text, p, c -> say(p, c), x -> sendJobs(p));
            }
            case "take" -> {
                Blueprint bp = r.blueprint == null ? null : BlueprintStore.get(s).get(r.blueprint);
                if (bp != null) {
                    p.getInventory().placeItemBackInInventory(VoxelCommands.blueprintItem(bp));
                    say(p, Component.translatable("voxelcraft.blueprint.given", bp.name).withStyle(ChatFormatting.GREEN));
                }
            }
            case "preview" -> {
                if (r.preview != null) sendImage(p, "job:" + r.id, Path.of(r.preview));
            }
            default -> {}
        }
    }

    public static void requestJobs(Payloads.RequestJobs m, IPayloadContext ctx) { sendJobs((ServerPlayer) ctx.player()); }

    /** The job list the player's VoxelCraft screen shows: their last 30 jobs, designs and revisions alike. */
    public static List<Payloads.JobInfo> jobsFor(ServerPlayer p) {
        List<Payloads.JobInfo> l = new ArrayList<>();
        List<DesignJobs.Rec> mine = DesignJobs.of(p.server, p.getUUID());
        for (DesignJobs.Rec r : mine.subList(Math.max(0, mine.size() - 30), mine.size()))
            l.add(new Payloads.JobInfo(r.id, r.prompt, r.status, r.phase, r.iteration, r.maxIterations, r.critique, r.blueprint, r.error, r.preview != null, r.kind, r.parent));
        return l;
    }

    public static void sendJobs(ServerPlayer p) {
        BridgeManager b = BridgeManager.get();
        send(p, new Payloads.JobList(jobsFor(p), b.state() == BridgeManager.State.READY ? "" : b.state().name() + " " + b.lastError()));
    }

    private static void sendImage(ServerPlayer p, String key, Path file) {
        try {
            if (!Files.exists(file)) return;
            byte[] all = Files.readAllBytes(file);
            int total = (all.length + CHUNK - 1) / CHUNK;
            for (int i = 0; i < total; i++)
                send(p, new Payloads.ImageData(key, i, total, Arrays.copyOfRange(all, i * CHUNK, Math.min(all.length, (i + 1) * CHUNK))));
        } catch (IOException ignored) {
        }
    }

    public static void requestBlueprint(Payloads.RequestBlueprint m, IPayloadContext ctx) {
        ServerPlayer p = (ServerPlayer) ctx.player();
        BlueprintStore store = BlueprintStore.get(p.server);
        BlueprintStore.Meta meta = store.meta(m.id());
        if (meta == null) return;
        try {
            byte[] all = Files.readAllBytes(store.dir().resolve(meta.id + ".nbt"));
            int total = Math.max(1, (all.length + CHUNK - 1) / CHUNK);
            for (int i = 0; i < total; i++)
                send(p, new Payloads.BlueprintData(meta.id, meta.name, meta.revision, meta.origin[0], meta.origin[1], meta.origin[2],
                        meta.jobId, i, total, Arrays.copyOfRange(all, i * CHUNK, Math.min(all.length, (i + 1) * CHUNK))));
        } catch (IOException ignored) {
        }
        if (meta.preview) sendImage(p, "bp:" + meta.id, store.previewFile(meta.id));
    }

    public static void setPlacement(Payloads.SetPlacement m, IPayloadContext ctx) {
        ServerPlayer p = (ServerPlayer) ctx.player();
        ItemStack st = held(p, ModRegistry.BLUEPRINT.get());
        Placement cur = st.get(ModRegistry.PLACEMENT.get());
        if (cur == null || !cur.id().equals(m.placement().id())) return;
        if (!m.placement().anchor().closerThan(p.blockPosition(), 1024)) return;
        st.set(ModRegistry.PLACEMENT.get(), m.placement());
    }

    public static void blueprintAction(Payloads.BlueprintAction m, IPayloadContext ctx) {
        blueprintAction((ServerPlayer) ctx.player(), m.action(), m.id(), m.a(), m.b());
    }

    private static boolean mayEdit(ServerPlayer p, BlueprintStore.Meta meta) {
        return meta.owner == null || meta.owner.equals(p.getGameProfile().getName()) || p.hasPermissions(2) || p.server.isSingleplayerOwner(p.getGameProfile());
    }

    /** See {@link Payloads.BlueprintAction}. {@code id} empty = the held blueprint. */
    public static void blueprintAction(ServerPlayer p, String action, String id, String a, String b) {
        ItemStack st = held(p, ModRegistry.BLUEPRINT.get());
        Placement pl = st.get(ModRegistry.PLACEMENT.get());
        BlueprintStore store = BlueprintStore.get(p.server);
        String bid = id.isEmpty() ? (pl == null ? "" : pl.id()) : id;
        Blueprint bp = store.get(bid);
        BlueprintStore.Meta meta = store.meta(bid);
        if (bp == null || meta == null) {
            say(p, Component.translatable("voxelcraft.blueprint.unknown").withStyle(ChatFormatting.RED));
            return;
        }
        switch (action) {
            case "instant" -> {
                if (pl == null || !pl.id().equals(bid)) {
                    say(p, Component.translatable("voxelcraft.blueprint.hold_it").withStyle(ChatFormatting.RED));
                    return;
                }
                if (!p.getAbilities().instabuild && !p.hasPermissions(Config.PERMISSION_LEVEL.get())) {
                    say(p, Component.translatable("voxelcraft.place.creative_only").withStyle(ChatFormatting.RED));
                    return;
                }
                boolean clear = "clear".equals(a);
                say(p, Component.translatable("voxelcraft.place.started", bp.name, bp.blocks.size()));
                Tasks.add(new InstantPlace(p.serverLevel(), bp, pl, clear, Config.INSTANT_PER_TICK.get(), p.getUUID(), err -> say(p, err != null ? Component.literal(err)
                        : Component.translatable("voxelcraft.place.done", bp.name).append(" ").append(DesignJobs.link("voxelcraft.place.undo", "/voxelcraft undo")))));
            }
            case "book" -> p.getInventory().placeItemBackInInventory(materialBook(bp, p));
            case "swap" -> {
                if (!mayEdit(p, meta)) {
                    say(p, Component.translatable("voxelcraft.blueprint.not_yours").withStyle(ChatFormatting.RED));
                    return;
                }
                BlockState from = bp.palette().stream().filter(x -> ScanTask.stateString(x).equals(a)).findFirst().orElse(null);
                ResourceLocation rl = ResourceLocation.tryParse(b.trim());
                Block to = rl == null ? null : BuiltInRegistries.BLOCK.getOptional(rl).orElse(null);
                if (from == null || to == null || to.defaultBlockState().isAir()) {
                    say(p, Component.translatable("voxelcraft.swap.bad", b).withStyle(ChatFormatting.RED));
                    return;
                }
                int n = MaterialSwap.apply(bp, from, to, false);
                try {
                    store.save(bp);
                } catch (IOException e) {
                    say(p, Component.literal(e.getMessage()).withStyle(ChatFormatting.RED));
                    return;
                }
                say(p, Component.translatable("voxelcraft.swap.done", n, from.getBlock().getName(), to.getName()).withStyle(ChatFormatting.GREEN));
                for (ServerPlayer o : p.server.getPlayerList().getPlayers()) send(o, new Payloads.BlueprintChanged(bp.id, meta.revision));
            }
            case "upgrade" -> {
                // the held blueprint becomes this (revised) version, at the same place: shift by the origin difference
                if (pl == null) {
                    say(p, Component.translatable("voxelcraft.blueprint.hold_any").withStyle(ChatFormatting.RED));
                    return;
                }
                Blueprint old = store.get(pl.id());
                BlockPos shift = old == null ? BlockPos.ZERO : bp.origin.subtract(old.origin);
                Placement np = new Placement(bp.id, pl.anchor().offset(shift), pl.rotation(), pl.mirror());
                st.set(ModRegistry.PLACEMENT.get(), np);
                say(p, Component.translatable("voxelcraft.blueprint.upgraded", bp.name).withStyle(ChatFormatting.GREEN));
            }
            default -> {}
        }
    }

    /** Written book: one line per item, "count × name", largest first. */
    public static ItemStack materialBook(Blueprint bp, ServerPlayer p) {
        Map<Item, Integer> bill = ItemRequirement.bill(bp, p.level());
        List<Filterable<Component>> pages = new ArrayList<>();
        StringBuilder page = new StringBuilder();
        int lines = 0;
        page.append(bp.name).append("\n").append(bp.size.getX()).append("×").append(bp.size.getY()).append("×").append(bp.size.getZ()).append("\n\n");
        lines = 3;
        for (Map.Entry<Item, Integer> e : bill.entrySet()) {
            String line = e.getValue() + " × " + e.getKey().getDescription().getString();
            if (e.getValue() >= 64) line += " (" + (e.getValue() / 64) + "组" + (e.getValue() % 64 > 0 ? "+" + e.getValue() % 64 : "") + ")";
            if (lines >= 12) {
                pages.add(Filterable.passThrough(Component.literal(page.toString())));
                page.setLength(0);
                lines = 0;
            }
            page.append(line).append("\n");
            lines++;
            if (pages.size() >= 99) break;
        }
        if (!page.isEmpty()) pages.add(Filterable.passThrough(Component.literal(page.toString())));
        ItemStack book = new ItemStack(Items.WRITTEN_BOOK);
        String title = bp.name.length() > 30 ? bp.name.substring(0, 30) : bp.name;
        book.set(DataComponents.WRITTEN_BOOK_CONTENT, new WrittenBookContent(Filterable.passThrough(title), "VoxelCraft", 0, pages, true));
        return book;
    }

    /** Used by gametests and the builder: the bill as a printable list. */
    public static List<String> billLines(Blueprint bp, ServerPlayer p) {
        List<String> out = new ArrayList<>();
        ItemRequirement.bill(bp, p.level()).forEach((k, v) -> out.add(v + " " + BuiltInRegistries.ITEM.getKey(k)));
        return out;
    }

    private ServerNet() {}
}
