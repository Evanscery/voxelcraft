package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.chat.Component;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.InputEvent;
import net.neoforged.neoforge.client.event.RegisterMenuScreensEvent;
import net.neoforged.neoforge.client.event.RenderGuiEvent;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.network.PacketDistributor;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.item.SurveyWandItem;
import voxelcraft.mod.net.Payloads;

import java.util.Optional;

/** Client-only wiring: input (wand corners, blueprint tools), world rendering (ghost, selection) and HUD. */
public final class ClientEvents {
    public enum Tool { MOVE, MOVE_Y, ROTATE, MIRROR, LAYER }

    public static Tool tool = Tool.MOVE;
    private static long lastCorner;
    private static final int PICK_RANGE = 160;

    public static void init(IEventBus modBus) {
        modBus.addListener((RegisterMenuScreensEvent e) -> e.register(ModRegistry.BUILDER_MENU.get(), BuilderScreen::new));
        NeoForge.EVENT_BUS.addListener(ClientEvents::onTick);
        NeoForge.EVENT_BUS.addListener(ClientEvents::onRender);
        NeoForge.EVENT_BUS.addListener(ClientEvents::onClick);
        NeoForge.EVENT_BUS.addListener(ClientEvents::onScroll);
        NeoForge.EVENT_BUS.addListener(ClientEvents::onHud);
        NeoForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut e) -> ClientState.clear());
    }

    static ItemStack held(net.minecraft.world.item.Item item) {
        LocalPlayer p = Minecraft.getInstance().player;
        if (p == null) return ItemStack.EMPTY;
        for (InteractionHand h : InteractionHand.values()) if (p.getItemInHand(h).is(item)) return p.getItemInHand(h);
        return ItemStack.EMPTY;
    }

    private static void onTick(ClientTickEvent.Post e) {
        ItemStack st = held(ModRegistry.BLUEPRINT.get());
        Placement pl = st.get(ModRegistry.PLACEMENT.get());
        Blueprint bp = pl == null ? null : ClientState.blueprint(pl.id());
        GhostRenderer.tick(bp, pl);
    }

    private static void onRender(RenderLevelStageEvent e) {
        if (e.getStage() != RenderLevelStageEvent.Stage.AFTER_TRANSLUCENT_BLOCKS) return;
        GhostRenderer.render(e);
        ItemStack wand = held(ModRegistry.SURVEY_WAND.get());
        if (wand.isEmpty()) return;
        Vec3 cam = e.getCamera().getPosition();
        Lines.begin(cam);
        ModRegistry.Selection s = SurveyWandItem.selection(wand);
        s.a().ifPresent(a -> Lines.box(a.getX() - 0.01, a.getY() - 0.01, a.getZ() - 0.01, a.getX() + 1.01, a.getY() + 1.01, a.getZ() + 1.01, 1f, 0.3f, 0.3f, 1f));
        s.b().ifPresent(b -> Lines.box(b.getX() - 0.01, b.getY() - 0.01, b.getZ() - 0.01, b.getX() + 1.01, b.getY() + 1.01, b.getZ() + 1.01, 0.3f, 0.5f, 1f, 1f));
        BoundingBox box = SurveyWandItem.box(s);
        if (box != null) Lines.box(box.minX(), box.minY(), box.minZ(), box.maxX() + 1, box.maxY() + 1, box.maxZ() + 1, 1f, 0.95f, 0.4f, 1f);
        BlockPos linking = wand.get(ModRegistry.LINKING.get());
        var level = Minecraft.getInstance().level;
        if (linking != null && level != null && level.getBlockEntity(linking) instanceof BuilderBlockEntity be) {
            Lines.box(linking.getX(), linking.getY(), linking.getZ(), linking.getX() + 1, linking.getY() + 1, linking.getZ() + 1, 0.3f, 1f, 0.5f, 1f);
            for (BlockPos l : be.links()) Lines.box(l.getX() + 0.05, l.getY() + 0.05, l.getZ() + 0.05, l.getX() + 0.95, l.getY() + 0.95, l.getZ() + 0.95, 0.3f, 1f, 0.5f, 1f);
        }
        Lines.draw(e.getModelViewMatrix(), e.getProjectionMatrix());
    }

    /** Wand: attack = corner A, use = corner B, at any range (WorldEdit-style long-range selection). */
    private static void onClick(InputEvent.InteractionKeyMappingTriggered e) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer p = mc.player;
        if (p == null || !p.getItemInHand(e.getHand()).is(ModRegistry.SURVEY_WAND.get())) return;
        if (!e.isAttack() && !(e.isUseItem() && !p.isSecondaryUseActive())) return;
        e.setCanceled(true);
        e.setSwingHand(false);
        long now = System.currentTimeMillis();
        if (now - lastCorner < 200) return;
        lastCorner = now;
        HitResult hr = p.pick(PICK_RANGE, 1f, false);
        if (!(hr instanceof BlockHitResult bh) || hr.getType() != HitResult.Type.BLOCK) {
            p.displayClientMessage(Component.translatable("voxelcraft.wand.no_target").withStyle(ChatFormatting.RED), true);
            return;
        }
        ItemStack st = p.getItemInHand(e.getHand());
        ModRegistry.Selection s = SurveyWandItem.selection(st);
        BlockPos at = bh.getBlockPos().immutable();
        s = e.isAttack() ? new ModRegistry.Selection(Optional.of(at), s.b()) : new ModRegistry.Selection(s.a(), Optional.of(at));
        setSelection(st, s, Component.translatable(e.isAttack() ? "voxelcraft.wand.corner_a" : "voxelcraft.wand.corner_b", at.toShortString()));
    }

    private static void setSelection(ItemStack st, ModRegistry.Selection s, Component what) {
        st.set(ModRegistry.SELECTION.get(), s);
        PacketDistributor.sendToServer(new Payloads.SelectionEdit(s));
        BoundingBox b = SurveyWandItem.box(s);
        Component msg = b == null ? what : what.copy().append("  ").append(Component.translatable("voxelcraft.wand.size", b.getXSpan(), b.getYSpan(), b.getZSpan()));
        Minecraft.getInstance().player.displayClientMessage(msg, true);
    }

    private static void onScroll(InputEvent.MouseScrollingEvent e) {
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer p = mc.player;
        if (p == null || mc.screen != null) return;
        int d = (int) Math.signum(e.getScrollDeltaY());
        if (d == 0) return;
        ItemStack bpSt = held(ModRegistry.BLUEPRINT.get());
        ItemStack wand = held(ModRegistry.SURVEY_WAND.get());
        if (!bpSt.isEmpty() && Screen.hasAltDown()) {
            tool = Tool.values()[Math.floorMod(tool.ordinal() - d, Tool.values().length)];
            p.displayClientMessage(Component.translatable("voxelcraft.tool." + tool.name().toLowerCase()).withStyle(ChatFormatting.AQUA)
                    .append(Component.translatable("voxelcraft.tool.hint").withStyle(ChatFormatting.GRAY)), true);
            e.setCanceled(true);
        } else if (!bpSt.isEmpty() && Screen.hasControlDown()) {
            applyTool(p, bpSt, d);
            e.setCanceled(true);
        } else if (!wand.isEmpty() && Screen.hasControlDown()) {
            pushFace(p, wand, d);
            e.setCanceled(true);
        }
    }

    private static void applyTool(LocalPlayer p, ItemStack st, int d) {
        Placement pl = st.get(ModRegistry.PLACEMENT.get());
        if (pl == null) return;
        Blueprint bp = ClientState.blueprint(pl.id());
        Placement next = pl;
        switch (tool) {
            case MOVE -> next = pl.withAnchor(pl.anchor().relative(p.getDirection(), d));
            case MOVE_Y -> next = pl.withAnchor(pl.anchor().above(d));
            case ROTATE -> next = pl.rotated(d > 0 ? Rotation.CLOCKWISE_90 : Rotation.COUNTERCLOCKWISE_90);
            case MIRROR -> next = pl.mirrored(d > 0 ? Mirror.LEFT_RIGHT : Mirror.FRONT_BACK);
            case LAYER -> {
                if (bp == null) return;
                int top = bp.size.getY() - 1;
                int l = ClientState.layer == Integer.MAX_VALUE ? (d > 0 ? top : top - 1) : ClientState.layer + d;
                ClientState.layer = l >= top ? Integer.MAX_VALUE : Math.max(0, l);
                p.displayClientMessage(ClientState.layer == Integer.MAX_VALUE ? Component.translatable("voxelcraft.tool.layer_all")
                        : Component.translatable("voxelcraft.tool.layer_n", ClientState.layer + 1, top + 1), true);
                return;
            }
        }
        st.set(ModRegistry.PLACEMENT.get(), next);
        PacketDistributor.sendToServer(new Payloads.SetPlacement(next));
        p.displayClientMessage(Component.translatable("voxelcraft.blueprint.at", next.anchor().toShortString(), next.rotation().getSerializedName(), next.mirror().getSerializedName()), true);
    }

    /** Ctrl+scroll with the wand: grow (up) or shrink (down) the selection on the side you look at. */
    private static void pushFace(LocalPlayer p, ItemStack wand, int d) {
        ModRegistry.Selection s = SurveyWandItem.selection(wand);
        BoundingBox b = SurveyWandItem.box(s);
        if (b == null) return;
        Vec3 look = p.getLookAngle();
        Direction dir = Direction.getNearest(look.x, look.y, look.z);
        int x0 = b.minX(), y0 = b.minY(), z0 = b.minZ(), x1 = b.maxX(), y1 = b.maxY(), z1 = b.maxZ();
        switch (dir) {
            case EAST -> x1 = Math.max(x0, x1 + d);
            case WEST -> x0 = Math.min(x1, x0 - d);
            case UP -> y1 = Math.max(y0, y1 + d);
            case DOWN -> y0 = Math.min(y1, y0 - d);
            case SOUTH -> z1 = Math.max(z0, z1 + d);
            case NORTH -> z0 = Math.min(z1, z0 - d);
        }
        setSelection(wand, new ModRegistry.Selection(Optional.of(new BlockPos(x0, y0, z0)), Optional.of(new BlockPos(x1, y1, z1))),
                Component.translatable("voxelcraft.wand.pushed", Component.translatable("voxelcraft.dir." + dir.getName())));
    }

    private static void onHud(RenderGuiEvent.Post e) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.options.hideGui || mc.screen != null) return;
        ItemStack st = held(ModRegistry.BLUEPRINT.get());
        if (st.isEmpty()) return;
        GuiGraphics g = e.getGuiGraphics();
        Placement pl = st.get(ModRegistry.PLACEMENT.get());
        Blueprint bp = pl == null ? null : ClientState.blueprint(pl.id());
        Component line = bp == null ? Component.translatable("voxelcraft.blueprint.loading")
                : Component.literal(bp.name + "  ").append(Component.translatable("voxelcraft.tool." + tool.name().toLowerCase()).withStyle(ChatFormatting.AQUA))
                .append(GhostRenderer.total > 0 ? Component.literal("  " + GhostRenderer.done + "/" + GhostRenderer.total).withStyle(ChatFormatting.GRAY) : Component.empty());
        int w = mc.font.width(line);
        g.drawString(mc.font, line, (g.guiWidth() - w) / 2, g.guiHeight() - 90, 0xFFFFFF, true);
    }

    private ClientEvents() {}
}
