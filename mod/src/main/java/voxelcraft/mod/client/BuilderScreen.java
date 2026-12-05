package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.item.ItemStack;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.block.BuilderMenu;

/**
 * Builder GUI, drawn with plain fills (no texture). Left: blueprint slot, Start/Stop, missing-material mode,
 * clear-area toggle, progress and the material buffer. Right: the material check for everything not built yet
 * (needed / in buffer + linked containers / missing), so you can stock up before pressing Start.
 */
public class BuilderScreen extends AbstractContainerScreen<BuilderMenu> {
    private static final int MAIN_W = 176, SIDE_X = 180, SIDE_W = 150, ROW_H = 18, LIST_Y = 30;
    private Button power, mode, clear;
    private int scroll;

    public BuilderScreen(BuilderMenu menu, Inventory inv, Component title) {
        super(menu, inv, title);
        imageWidth = SIDE_X + SIDE_W;
        imageHeight = 232;
        inventoryLabelY = 139;
    }

    @Override
    protected void init() {
        super.init();
        power = addRenderableWidget(Button.builder(Component.empty(), b -> click(BuilderMenu.BTN_POWER)).bounds(leftPos + 30, topPos + 18, 52, 20).build());
        mode = addRenderableWidget(Button.builder(Component.empty(), b -> click(BuilderMenu.BTN_MODE)).bounds(leftPos + 84, topPos + 18, 66, 20)
                .tooltip(Tooltip.create(Component.translatable("voxelcraft.builder.mode_tip"))).build());
        addRenderableWidget(Button.builder(Component.literal("⟲"), b -> click(BuilderMenu.BTN_RESTART)).bounds(leftPos + 152, topPos + 18, 18, 20)
                .tooltip(Tooltip.create(Component.translatable("voxelcraft.builder.restart"))).build());
        clear = addRenderableWidget(Button.builder(Component.empty(), b -> click(BuilderMenu.BTN_CLEAR)).bounds(leftPos + 8, topPos + 40, 162, 16)
                .tooltip(Tooltip.create(Component.translatable("voxelcraft.builder.clear_tip"))).build());
    }

    private void click(int id) {
        if (minecraft != null && minecraft.gameMode != null) minecraft.gameMode.handleInventoryButtonClick(menu.containerId, id);
    }

    @Override
    protected void containerTick() {
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        boolean hasPlan = be.status != BuilderBlockEntity.Status.NO_BLUEPRINT;
        power.active = hasPlan;
        power.setMessage(Component.translatable(be.enabled ? "voxelcraft.builder.stop" : "voxelcraft.builder.start").withStyle(be.enabled ? ChatFormatting.RED : ChatFormatting.GREEN));
        mode.setMessage(Component.translatable(be.pauseOnMissing ? "voxelcraft.builder.mode_pause" : "voxelcraft.builder.mode_skip"));
        clear.setMessage(Component.translatable(be.clearArea ? "voxelcraft.builder.clear_on" : "voxelcraft.builder.clear_off"));
    }

    @Override
    protected void renderBg(GuiGraphics g, float pt, int mx, int my) {
        int x = leftPos, y = topPos;
        panel(g, x, y, MAIN_W, imageHeight);
        panel(g, x + SIDE_X, y, SIDE_W, imageHeight);
        for (var s : menu.slots) {
            g.fill(x + s.x - 1, y + s.y - 1, x + s.x + 17, y + s.y + 17, 0xFF8B8B8B);
            g.fill(x + s.x, y + s.y, x + s.x + 16, y + s.y + 16, 0xFF6F6F6F);
        }
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        int bx = x + 8, by = y + 60, bw = 160;
        g.fill(bx, by, bx + bw, by + 5, 0xFF404040);
        int done = Math.max(0, be.placed), all = done + Math.max(0, be.todo);
        if (be.status == BuilderBlockEntity.Status.DONE) g.fill(bx, by, bx + bw, by + 5, 0xFF40C040);
        else if (all > 0) g.fill(bx, by, bx + (int) ((long) bw * done / all), by + 5, 0xFF4090E0);
    }

    private static void panel(GuiGraphics g, int x, int y, int w, int h) {
        g.fill(x, y, x + w, y + h, 0xFFC6C6C6);
        g.fill(x, y, x + w, y + 1, 0xFFFFFFFF);
        g.fill(x, y + h - 1, x + w, y + h, 0xFF555555);
    }

    @Override
    protected void renderLabels(GuiGraphics g, int mx, int my) {
        g.drawString(font, title, 8, 6, 0x404040, false);
        g.drawString(font, playerInventoryTitle, 8, inventoryLabelY, 0x404040, false);
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        Component st = Component.translatable("voxelcraft.builder.status." + be.status.name().toLowerCase());
        g.drawString(font, st, 8, 68, statusColor(be.status), false);
        String nums = be.status == BuilderBlockEntity.Status.NO_BLUEPRINT ? ""
                : Component.translatable("voxelcraft.builder.progress", be.placed, be.todo, BuilderBlockEntity.speedFor(be.total)).getString();
        g.drawString(font, nums, 168 - font.width(nums), 68, 0x404040, false);
        if (be.blocked > 0) g.drawString(font, Component.translatable("voxelcraft.builder.blocked", be.blocked), 8, 76, 0x806020, false);

        // ---- material check
        int sx = SIDE_X + 6, sw = SIDE_W - 12;
        g.drawString(font, Component.translatable("voxelcraft.builder.check"), sx, 6, 0x404040, false);
        if (be.status == BuilderBlockEntity.Status.NO_BLUEPRINT) {
            g.drawWordWrap(font, Component.translatable("voxelcraft.builder.check_empty"), sx, LIST_Y, sw, 0x606060);
            return;
        }
        g.drawString(font, Component.translatable("voxelcraft.builder.check_cols"), sx, 18, 0x707070, false);
        int rows = rows();
        for (int k = 0; k < rows && scroll + k < be.report.size(); k++) {
            BuilderBlockEntity.Mat r = be.report.get(scroll + k);
            int yy = LIST_Y + k * ROW_H;
            g.renderItem(new ItemStack(r.item()), sx, yy);
            String nh = fmt(r.need()) + " / " + fmt(r.have());
            g.drawString(font, nh, sx + 20, yy + 4, 0x303030, false);
            String miss = r.missing() > 0 ? "-" + fmt(r.missing()) : "✔";
            g.drawString(font, miss, sx + sw - font.width(miss), yy + 4, r.missing() > 0 ? 0xB02020 : 0x208020, false);
        }
        int miss = be.missingTotal();
        Component foot = be.report.isEmpty() ? Component.translatable("voxelcraft.builder.check_none")
                : miss > 0 ? Component.translatable("voxelcraft.builder.check_missing", fmt(miss)) : Component.translatable("voxelcraft.builder.check_ok");
        g.drawString(font, foot, sx, imageHeight - 24, miss > 0 ? 0xB02020 : 0x208020, false);
        if (!be.enabled && be.status == BuilderBlockEntity.Status.OFF)
            g.drawString(font, Component.translatable("voxelcraft.builder.press_start"), sx, imageHeight - 13, 0x404040, false);
    }

    private int rows() { return (imageHeight - 30 - LIST_Y) / ROW_H; }

    private static String fmt(int n) {
        if (n >= 10_000) return (n / 1000) + "k";
        return String.valueOf(n);
    }

    private static int statusColor(BuilderBlockEntity.Status s) {
        return switch (s) {
            case RUNNING -> 0x207020;
            case DONE -> 0x208020;
            case MISSING, RETRY, RANGE, CHUNK -> 0xA02020;
            default -> 0x404040;
        };
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        BuilderBlockEntity be = menu.be;
        if (be != null && mx >= leftPos + SIDE_X && mx < leftPos + SIDE_X + SIDE_W) {
            scroll = Math.max(0, Math.min(Math.max(0, be.report.size() - rows()), scroll - (int) Math.signum(dy)));
            return true;
        }
        return super.mouseScrolled(mx, my, dx, dy);
    }

    @Override
    public void render(GuiGraphics g, int mx, int my, float pt) {
        super.render(g, mx, my, pt);
        BuilderBlockEntity be = menu.be;
        int sx = leftPos + SIDE_X + 6;
        if (be != null && mx >= sx && mx < leftPos + SIDE_X + SIDE_W && my >= topPos + LIST_Y) {
            int k = (my - topPos - LIST_Y) / ROW_H;
            if (k < rows() && scroll + k < be.report.size()) {
                BuilderBlockEntity.Mat r = be.report.get(scroll + k);
                g.renderComponentTooltip(font, java.util.List.of(r.item().getDescription(),
                        Component.translatable("voxelcraft.builder.row_tip", r.need(), r.have(), r.missing(), r.need() / 64, r.need() % 64).withStyle(ChatFormatting.GRAY)), mx, my);
                return;
            }
        }
        renderTooltip(g, mx, my);
    }
}
