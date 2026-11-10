package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.neoforged.neoforge.network.PacketDistributor;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.net.Payloads;
import voxelcraft.mod.scan.ScanTask;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Blueprint screen (Shift+right click the held blueprint): material list (need / in inventory / missing),
 * pick a block and swap it for another, ask the AI for a revision, reset/toggle the ghost,
 * written-book export, and instant build for creative players and operators.
 */
public class BlueprintScreen extends Screen {
    private record Row(Block block, BlockState any, Item item, int need) {}

    private final List<Row> rows = new ArrayList<>();
    private Blueprint bp;
    private Placement pl;
    private int scroll, selected = -1, listX = 12, listY = 40, listW, rowH = 18;
    private EditBox swapTo, revise;

    public BlueprintScreen() { super(Component.translatable("voxelcraft.blueprint.title")); }

    private boolean load() {
        ItemStack st = ClientEvents.held(ModRegistry.BLUEPRINT.get());
        pl = st.get(ModRegistry.PLACEMENT.get());
        bp = pl == null ? null : ClientState.blueprint(pl.id());
        if (bp == null) return false;
        rows.clear();
        Map<Block, int[]> need = new LinkedHashMap<>();
        Map<Block, BlockState> any = new LinkedHashMap<>();
        Map<Block, Item> item = new LinkedHashMap<>();
        for (Blueprint.Entry e : bp.blocks) {
            BlockState s = e.state();
            if (s.isAir()) continue;
            Block b = s.getBlock();
            any.putIfAbsent(b, s);
            ItemStack cost = ItemRequirement.of(s);
            need.computeIfAbsent(b, k -> new int[1])[0] += cost.getCount();
            if (!cost.isEmpty()) item.putIfAbsent(b, cost.getItem());
        }
        need.entrySet().stream().sorted((a, b) -> Integer.compare(b.getValue()[0], a.getValue()[0]))
                .forEach(x -> rows.add(new Row(x.getKey(), any.get(x.getKey()), item.getOrDefault(x.getKey(), x.getKey().asItem()), x.getValue()[0])));
        return true;
    }

    @Override
    protected void init() {
        load();
        listW = Math.min(260, width / 2 - 18);
        int rx = listX + listW + 12, rw = width - rx - 12, y = height - 28;
        var p = Minecraft.getInstance().player;
        if (p == null) return;
        boolean mayInstant = p.isCreative() || p.hasPermissions(2);
        int bx = rx;
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.blueprint.reset"), b -> {
            if (bp == null) return;
            Placement np = Placement.inPlace(bp);
            ClientEvents.held(ModRegistry.BLUEPRINT.get()).set(ModRegistry.PLACEMENT.get(), np);
            PacketDistributor.sendToServer(new Payloads.SetPlacement(np));
        }).bounds(bx, 40, 90, 20).build());
        addRenderableWidget(Button.builder(viewLabel(), b -> {
            ClientState.construction = !ClientState.construction;
            b.setMessage(viewLabel());
        }).bounds(bx + 94, 40, 110, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.blueprint.book"),
                b -> PacketDistributor.sendToServer(new Payloads.BlueprintAction("book", "", ""))).bounds(bx, 64, 90, 20).build());
        Button inst = Button.builder(Component.translatable("voxelcraft.blueprint.instant"), b -> {
            PacketDistributor.sendToServer(new Payloads.BlueprintAction("instant", "", ""));
            onClose();
        }).bounds(bx + 94, 64, 110, 20).build();
        inst.active = mayInstant;
        addRenderableWidget(inst);

        swapTo = new EditBox(font, bx, 108, Math.max(80, rw - 64), 20, Component.translatable("voxelcraft.swap.to"));
        swapTo.setMaxLength(200);
        swapTo.setHint(Component.translatable("voxelcraft.swap.hint").withStyle(ChatFormatting.DARK_GRAY));
        addRenderableWidget(swapTo);
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.swap.do"), b -> {
            if (selected < 0 || selected >= rows.size() || swapTo.getValue().isBlank()) return;
            PacketDistributor.sendToServer(new Payloads.BlueprintAction("swap", ScanTask.stateString(rows.get(selected).any()), swapTo.getValue().trim()));
        }).bounds(bx + Math.max(80, rw - 64) + 4, 108, 60, 20).build());

        revise = new EditBox(font, bx, y, Math.max(80, rw - 64), 20, Component.translatable("voxelcraft.design.revise_hint"));
        revise.setMaxLength(1000);
        revise.setHint(Component.translatable("voxelcraft.design.revise_hint").withStyle(ChatFormatting.DARK_GRAY));
        addRenderableWidget(revise);
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.revise"), b -> {
            if (revise.getValue().isBlank()) return;
            PacketDistributor.sendToServer(new Payloads.BlueprintAction("revise", revise.getValue().trim(), ""));
            revise.setValue("");
        }).bounds(bx + Math.max(80, rw - 64) + 4, y, 60, 20).build());
    }

    private static Component viewLabel() {
        return Component.translatable(ClientState.construction ? "voxelcraft.blueprint.view_construction" : "voxelcraft.blueprint.view_all");
    }

    @Override
    public void tick() {
        if (bp == null && load()) rebuildWidgets();
        else if (bp != null && pl != null && ClientState.blueprint(pl.id()) != bp) { // swapped: newer copy arrived
            load();
        }
    }

    @Override
    public void render(GuiGraphics g, int mx, int my, float pt) {
        super.render(g, mx, my, pt);
        if (bp == null) {
            g.drawCenteredString(font, Component.translatable("voxelcraft.blueprint.loading"), width / 2, height / 2, 0xFFFFFF);
            return;
        }
        g.drawString(font, Component.literal(bp.name).withStyle(ChatFormatting.AQUA), 12, 10, 0xFFFFFF);
        g.drawString(font, Component.translatable("voxelcraft.blueprint.info", bp.size.getX(), bp.size.getY(), bp.size.getZ(), bp.solidCount(), bp.entities.size())
                .withStyle(ChatFormatting.GRAY), 12, 22, 0xFFFFFF);
        var inv = Minecraft.getInstance().player.getInventory();
        int visible = (height - listY - 12) / rowH;
        g.fill(listX - 2, listY - 2, listX + listW + 2, listY + visible * rowH + 2, 0x80000000);
        g.drawString(font, Component.translatable("voxelcraft.materials.header").withStyle(ChatFormatting.GRAY), listX, listY - 12 + 0, 0xFFFFFF);
        for (int k = 0; k < visible && scroll + k < rows.size(); k++) {
            int i = scroll + k;
            Row r = rows.get(i);
            int y = listY + k * rowH;
            if (i == selected) g.fill(listX, y, listX + listW, y + rowH, 0x6060A0FF);
            else if (mx >= listX && mx < listX + listW && my >= y && my < y + rowH) g.fill(listX, y, listX + listW, y + rowH, 0x30FFFFFF);
            g.renderItem(new ItemStack(r.item()), listX + 1, y + 1);
            String name = r.block().getName().getString();
            int have = inv.countItem(r.item());
            int missing = Math.max(0, r.need() - have);
            String nums = r.need() + " / " + have;
            int numW = font.width(nums) + (missing > 0 ? font.width(" -" + missing) : 0);
            int nameW = listW - 24 - numW - 6;
            if (font.width(name) > nameW) name = font.plainSubstrByWidth(name, nameW - 6) + "…";
            g.drawString(font, name, listX + 20, y + 5, 0xFFFFFF);
            int nx = listX + listW - numW - 2;
            g.drawString(font, nums, nx, y + 5, 0xCCCCCC);
            if (missing > 0) g.drawString(font, " -" + missing, nx + font.width(nums), y + 5, 0xFF6666);
        }
        int rx = listX + listW + 12, rw = width - rx - 12;
        if (selected >= 0 && selected < rows.size())
            g.drawString(font, Component.translatable("voxelcraft.swap.from", rows.get(selected).block().getName()).withStyle(ChatFormatting.YELLOW), rx, 96, 0xFFFFFF);
        else g.drawString(font, Component.translatable("voxelcraft.swap.pick").withStyle(ChatFormatting.GRAY), rx, 96, 0xFFFFFF);
        if (pl != null) g.drawString(font, Component.translatable("voxelcraft.blueprint.at", pl.anchor().toShortString(), pl.rotation().getSerializedName(), pl.mirror().getSerializedName())
                .withStyle(ChatFormatting.GRAY), rx, 22, 0xFFFFFF);
        ClientState.Image im = ClientState.image("bp:" + bp.id);
        int top = 134, bottom = height - 34;
        if (im != null && bottom - top > 30) {
            int ih = Math.min(bottom - top, (int) ((long) rw * im.h() / Math.max(1, im.w())));
            int iw = (int) ((long) ih * im.w() / Math.max(1, im.h()));
            g.blit(im.tex(), rx, top, iw, ih, 0, 0, im.w(), im.h(), im.w(), im.h());
        }
        String hover = null;
        if (mx >= listX && mx < listX + listW && my >= listY) {
            int i = scroll + (my - listY) / rowH;
            if (i < rows.size() && (my - listY) / rowH < visible) hover = BuiltInRegistries.BLOCK.getKey(rows.get(i).block()).toString();
        }
        if (hover != null) g.renderTooltip(font, Component.literal(hover), mx, my);
    }

    @Override
    public boolean mouseClicked(double mx, double my, int button) {
        if (mx >= listX && mx < listX + listW && my >= listY) {
            int i = scroll + (int) (my - listY) / rowH;
            if (i < rows.size()) {
                selected = i;
                if (swapTo != null && swapTo.getValue().isBlank()) swapTo.setValue(BuiltInRegistries.BLOCK.getKey(rows.get(i).block()).toString());
                return true;
            }
        }
        return super.mouseClicked(mx, my, button);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        if (mx >= listX && mx < listX + listW) {
            int visible = (height - listY - 12) / rowH;
            scroll = Math.max(0, Math.min(Math.max(0, rows.size() - visible), scroll - (int) Math.signum(dy) * 3));
            return true;
        }
        return super.mouseScrolled(mx, my, dx, dy);
    }

    @Override
    public boolean isPauseScreen() { return false; }
}
