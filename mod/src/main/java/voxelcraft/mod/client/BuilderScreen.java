package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.block.BuilderMenu;

import java.util.Map;

/** Builder GUI, drawn with plain fills (no texture): slots, progress bar, status and the missing-material list. */
public class BuilderScreen extends AbstractContainerScreen<BuilderMenu> {
    private Button power, mode;

    public BuilderScreen(BuilderMenu menu, Inventory inv, Component title) {
        super(menu, inv, title);
        imageWidth = 176;
        imageHeight = 232;
        inventoryLabelY = 139;
    }

    @Override
    protected void init() {
        super.init();
        power = addRenderableWidget(Button.builder(Component.empty(), b -> click(BuilderMenu.BTN_POWER)).bounds(leftPos + 30, topPos + 18, 44, 20).build());
        mode = addRenderableWidget(Button.builder(Component.empty(), b -> click(BuilderMenu.BTN_MODE)).bounds(leftPos + 76, topPos + 18, 60, 20).build());
        addRenderableWidget(Button.builder(Component.literal("⟲"), b -> click(BuilderMenu.BTN_RESTART)).bounds(leftPos + 138, topPos + 18, 20, 20)
                .tooltip(net.minecraft.client.gui.components.Tooltip.create(Component.translatable("voxelcraft.builder.restart"))).build());
    }

    private void click(int id) {
        if (minecraft != null && minecraft.gameMode != null) minecraft.gameMode.handleInventoryButtonClick(menu.containerId, id);
    }

    @Override
    protected void containerTick() {
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        power.setMessage(Component.translatable(be.enabled ? "voxelcraft.builder.on" : "voxelcraft.builder.off").withStyle(be.enabled ? ChatFormatting.GREEN : ChatFormatting.RED));
        mode.setMessage(Component.translatable(be.pauseOnMissing ? "voxelcraft.builder.mode_pause" : "voxelcraft.builder.mode_skip"));
    }

    @Override
    protected void renderBg(GuiGraphics g, float pt, int mx, int my) {
        int x = leftPos, y = topPos;
        g.fill(x, y, x + imageWidth, y + imageHeight, 0xFFC6C6C6);
        g.fill(x, y, x + imageWidth, y + 1, 0xFFFFFFFF);
        g.fill(x, y + imageHeight - 1, x + imageWidth, y + imageHeight, 0xFF555555);
        for (var s : menu.slots) {
            g.fill(x + s.x - 1, y + s.y - 1, x + s.x + 17, y + s.y + 17, 0xFF8B8B8B);
            g.fill(x + s.x, y + s.y, x + s.x + 16, y + s.y + 16, 0xFF6F6F6F);
        }
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        int bx = x + 8, by = y + 44, bw = 160;
        g.fill(bx, by, bx + bw, by + 6, 0xFF404040);
        if (be.total > 0) g.fill(bx, by, bx + (int) ((long) bw * be.cursor / be.total), by + 6, be.status == BuilderBlockEntity.Status.DONE ? 0xFF40C040 : 0xFF4090E0);
        if (be.status == BuilderBlockEntity.Status.DONE) g.fill(bx, by, bx + bw, by + 6, 0xFF40C040);
    }

    @Override
    protected void renderLabels(GuiGraphics g, int mx, int my) {
        g.drawString(font, title, 8, 6, 0x404040, false);
        g.drawString(font, playerInventoryTitle, 8, inventoryLabelY, 0x404040, false);
        BuilderBlockEntity be = menu.be;
        if (be == null) return;
        Component st = Component.translatable("voxelcraft.builder.status." + be.status.name().toLowerCase());
        g.drawString(font, st, 8, 53, statusColor(be.status), false);
        String nums = be.placed + " · " + be.cursor + "/" + be.total + (be.status == BuilderBlockEntity.Status.RUNNING ? " · y" + be.currentY : "");
        g.drawString(font, nums, 168 - font.width(nums), 53, 0x404040, false);
        int yy = 63;
        if (!be.missing.isEmpty()) {
            g.drawString(font, Component.translatable("voxelcraft.builder.missing"), 8, yy, 0xA02020, false);
            int xx = 8 + font.width(Component.translatable("voxelcraft.builder.missing")) + 4;
            int shown = 0;
            for (Map.Entry<Item, Integer> e : be.missing.entrySet()) {
                if (xx > 150) break;
                g.renderItem(new ItemStack(e.getKey()), xx, yy - 4);
                g.renderItemDecorations(font, new ItemStack(e.getKey(), Math.min(99, e.getValue())), xx, yy - 4, e.getValue() > 99 ? "99+" : String.valueOf(e.getValue()));
                xx += 18;
                shown++;
            }
        } else if (be.blocked > 0) {
            g.drawString(font, Component.translatable("voxelcraft.builder.blocked", be.blocked), 8, yy, 0x806020, false);
        }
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
    public void render(GuiGraphics g, int mx, int my, float pt) {
        super.render(g, mx, my, pt);
        BuilderBlockEntity be = menu.be;
        if (be != null && !be.missing.isEmpty() && my >= topPos + 59 && my < topPos + 75 && mx > leftPos + 8 && mx < leftPos + 168) {
            StringBuilder sb = new StringBuilder();
            int n = 0;
            for (Map.Entry<Item, Integer> e : be.missing.entrySet()) {
                if (n++ >= 16) break;
                sb.append(e.getValue()).append(" × ").append(e.getKey().getDescription().getString()).append('\n');
            }
            g.renderComponentTooltip(font, java.util.Arrays.stream(sb.toString().split("\n")).map(s -> (Component) Component.literal(s)).toList(), mx, my);
        } else renderTooltip(g, mx, my);
    }
}
