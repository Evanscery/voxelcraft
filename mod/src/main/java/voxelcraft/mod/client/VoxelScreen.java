package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.MultiLineEditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FormattedText;
import net.minecraft.util.FormattedCharSequence;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.neoforged.neoforge.network.PacketDistributor;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.item.SurveyWandItem;
import voxelcraft.mod.net.Payloads;
import voxelcraft.mod.scan.ScanTask;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * The one VoxelCraft screen, opened by Shift+right click with the survey wand or with a blueprint.
 * Left: "New design" and every design job (revisions marked ↳). Right: the selected entry —
 * a new design (selection with typed coordinates, prompt), or a job with three tabs:
 * Overview (progress, preview, critique, take / revise / use this version), Materials (bill, swap, book) and
 * Place (typed position, rotate, mirror, instant build). Submitting a design or a revision selects the new job
 * right here, so nothing disappears into another screen.
 */
public class VoxelScreen extends Screen {
    enum Tab { OVERVIEW, MATERIALS, PLACE }

    private static final String NEW = "new", BP = "bp:";
    private static String selected = NEW;
    private static Tab tab = Tab.OVERVIEW;
    private static String draft = "", reviseDraft = "";
    /** Job ids known when a design / revision was submitted: the first new id that shows up gets selected. */
    private static Set<String> awaiting;
    private static boolean clearOnInstant;

    private long seenJobs = -1;
    private int seenRev = -2;
    private boolean seenHeld;
    private int left, listW, rx, rw, contentTop;
    private EditBox reviseBox, swapTo;
    private MultiLineEditBox promptBox;
    private final EditBox[] coords = new EditBox[6];
    private final List<MatRow> mats = new ArrayList<>();
    private Blueprint matsFor;
    private int matScroll, matSel = -1, listScroll;

    private record MatRow(Block block, BlockState any, Item item, int need) {}

    public VoxelScreen() { super(Component.translatable("voxelcraft.hub.title")); }

    /** Shift+right click with the survey wand: start on "New design". */
    public static void openFromWand() {
        selected = NEW;
        tab = Tab.OVERVIEW;
        Minecraft.getInstance().setScreen(new VoxelScreen());
    }

    /** Shift+right click with a blueprint: open the job that made it (or the blueprint itself). */
    public static void openFromBlueprint() {
        Placement pl = heldPlacement();
        if (pl != null) {
            ClientState.blueprint(pl.id());
            String job = jobOf(pl.id());
            selected = job != null ? job : BP + pl.id();
        }
        tab = Tab.OVERVIEW;
        Minecraft.getInstance().setScreen(new VoxelScreen());
    }

    /** The job that produced a blueprint: from the job list, else from the blueprint data. */
    private static String jobOf(String blueprintId) {
        for (Payloads.JobInfo j : ClientState.jobs) if (blueprintId.equals(j.blueprint())) return j.id();
        return ClientState.JOB_OF_BLUEPRINT.get(blueprintId);
    }

    private static Placement heldPlacement() { return ClientEvents.held(ModRegistry.BLUEPRINT.get()).get(ModRegistry.PLACEMENT.get()); }

    private static ItemStack heldWand() { return ClientEvents.held(ModRegistry.SURVEY_WAND.get()); }

    // ------------------------------------------------------------------ model

    private static Payloads.JobInfo job(String id) {
        for (Payloads.JobInfo j : ClientState.jobs) if (j.id().equals(id)) return j;
        return null;
    }

    private Payloads.JobInfo job() { return job(selected); }

    /** Blueprint id of the selection ("" = none yet). */
    private String blueprintId() {
        if (selected.startsWith(BP)) return selected.substring(BP.length());
        Payloads.JobInfo j = job();
        return j == null ? "" : j.blueprint();
    }

    private boolean holdsThis() {
        Placement pl = heldPlacement();
        return pl != null && !blueprintId().isEmpty() && pl.id().equals(blueprintId());
    }

    // ------------------------------------------------------------------ widgets

    @Override
    protected void init() {
        PacketDistributor.sendToServer(new Payloads.RequestJobs());
        rebuild();
    }

    private void rebuild() {
        clearWidgets();
        reviseBox = swapTo = null;
        promptBox = null;
        java.util.Arrays.fill(coords, null);
        left = 8;
        listW = Math.max(120, Math.min(170, width / 3));
        rx = left + listW + 10;
        rw = width - rx - 8;
        contentTop = 30;

        // left: new design + jobs, newest first
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.new").withStyle(NEW.equals(selected) ? ChatFormatting.YELLOW : ChatFormatting.WHITE),
                b -> select(NEW)).bounds(left, 22, listW, 18).build());
        List<Payloads.JobInfo> jobs = ClientState.jobs;
        int rows = Math.max(1, (height - 48 - 24) / 20);
        listScroll = Math.max(0, Math.min(listScroll, Math.max(0, jobs.size() - rows)));
        Placement held = heldPlacement();
        for (int k = 0; k < rows && listScroll + k < jobs.size(); k++) {
            Payloads.JobInfo j = jobs.get(jobs.size() - 1 - listScroll - k);
            String mark = (held != null && held.id().equals(j.blueprint()) ? "✋" : "") + (j.revision() ? "↳ " : "");
            String p = mark + j.prompt().replace('\n', ' ');
            int maxW = listW - 22;
            if (font.width(p) > maxW) p = font.plainSubstrByWidth(p, maxW - 6) + "…";
            addRenderableWidget(Button.builder(Component.literal(p).withStyle(j.id().equals(selected) ? ChatFormatting.YELLOW : ChatFormatting.WHITE),
                    b -> select(j.id())).bounds(left + 16, 44 + k * 20, listW - 16, 18).build());
        }

        if (NEW.equals(selected)) buildNew();
        else buildEntry();
        seenJobs = ClientState.jobsVersion;
        seenHeld = held != null;
    }

    private void select(String key) {
        if (!key.equals(selected)) {
            selected = key;
            tab = Tab.OVERVIEW;
            matSel = -1;
            matScroll = 0;
        }
        rebuild();
    }

    private void buildNew() {
        ItemStack wand = heldWand();
        BoundingBox box = SurveyWandItem.box(SurveyWandItem.selection(wand));
        int y = contentTop + 22;
        // typed corners: A x y z / B x y z
        ModRegistry.Selection sel = SurveyWandItem.selection(wand);
        int fw = Math.max(36, Math.min(54, (rw - 60) / 6));
        for (int i = 0; i < 6; i++) {
            Optional<BlockPos> c = i < 3 ? sel.a() : sel.b();
            int axis = i % 3;
            EditBox e = new EditBox(font, rx + 14 + (i < 3 ? 0 : 3 * fw + 18) + axis * fw, y, fw - 2, 16, Component.literal("xyz".charAt(axis) + ""));
            e.setMaxLength(9);
            e.setFilter(t -> t.matches("-?\\d*"));
            c.ifPresent(pos -> e.setValue(String.valueOf(axis == 0 ? pos.getX() : axis == 1 ? pos.getY() : pos.getZ())));
            e.active = !wand.isEmpty();
            coords[i] = addRenderableWidget(e);
        }
        Button apply = Button.builder(Component.translatable("voxelcraft.hub.apply"), b -> applySelection()).bounds(rx + 6 * fw + 36, y - 2, Math.max(40, rw - 6 * fw - 36), 20).build();
        apply.active = !wand.isEmpty();
        addRenderableWidget(apply);

        int py = y + 34;
        promptBox = new MultiLineEditBox(font, rx, py, rw, Math.max(40, Math.min(90, height - py - 60)), Component.translatable("voxelcraft.design.placeholder"), Component.translatable("voxelcraft.design.prompt"));
        promptBox.setCharacterLimit(2000);
        promptBox.setValue(draft);
        promptBox.setValueListener(v -> draft = v);
        addRenderableWidget(promptBox);
        Button start = Button.builder(Component.translatable("voxelcraft.design.start"), b -> {
            if (draft.isBlank()) return;
            expectNewJob();
            PacketDistributor.sendToServer(new Payloads.StartDesign(draft.trim()));
            draft = "";
            promptBox.setValue("");
        }).bounds(rx, height - 28, Math.min(200, rw), 20).build();
        start.active = box != null && ClientState.bridge.isEmpty();
        addRenderableWidget(start);
    }

    private void applySelection() {
        ItemStack wand = heldWand();
        if (wand.isEmpty()) return;
        int[] v = new int[6];
        for (int i = 0; i < 6; i++) {
            try {
                v[i] = Integer.parseInt(coords[i].getValue().trim());
            } catch (NumberFormatException e) {
                return;
            }
        }
        ModRegistry.Selection s = new ModRegistry.Selection(Optional.of(new BlockPos(v[0], v[1], v[2])), Optional.of(new BlockPos(v[3], v[4], v[5])));
        wand.set(ModRegistry.SELECTION.get(), s);
        PacketDistributor.sendToServer(new Payloads.SelectionEdit(s));
        rebuild();
    }

    private static void expectNewJob() {
        awaiting = new HashSet<>();
        for (Payloads.JobInfo j : ClientState.jobs) awaiting.add(j.id());
    }

    private void buildEntry() {
        String bid = blueprintId();
        int ty = contentTop + 30;
        if (!bid.isEmpty()) {
            int tw = Math.min(80, (rw - 8) / 3);
            for (Tab t : Tab.values())
                addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.tab." + t.name().toLowerCase()).withStyle(t == tab ? ChatFormatting.YELLOW : ChatFormatting.WHITE),
                        b -> { tab = t; rebuild(); }).bounds(rx + t.ordinal() * (tw + 4), ty, tw, 18).build());
        } else tab = Tab.OVERVIEW;
        switch (tab) {
            case OVERVIEW -> buildOverview();
            case MATERIALS -> buildMaterials();
            case PLACE -> buildPlace();
        }
    }

    private void buildOverview() {
        Payloads.JobInfo j = job();
        String bid = blueprintId();
        int by = height - 28, bx = rx;
        if (j != null && j.active()) {
            addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.cancel"),
                    b -> PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "cancel", ""))).bounds(bx, by, 70, 20).build());
            return;
        }
        if (!bid.isEmpty() && j != null) {
            addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.take"),
                    b -> PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "take", ""))).bounds(bx, by - 24, 90, 20).build());
            Placement held = heldPlacement();
            if (held != null && !held.id().equals(bid))
                addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.use_version"), b -> {
                    PacketDistributor.sendToServer(new Payloads.BlueprintAction("upgrade", bid, "", ""));
                    onClose();
                }).bounds(bx + 94, by - 24, Math.min(180, rw - 94), 20).build());
        }
        if (j != null && "done".equals(j.status())) {
            int w = Math.max(60, rw - 64);
            reviseBox = new EditBox(font, bx, by, w, 20, Component.translatable("voxelcraft.design.revise_hint"));
            reviseBox.setMaxLength(1000);
            reviseBox.setValue(reviseDraft);
            reviseBox.setResponder(v -> reviseDraft = v);
            reviseBox.setHint(Component.translatable("voxelcraft.design.revise_hint").withStyle(ChatFormatting.DARK_GRAY));
            addRenderableWidget(reviseBox);
            Button rev = Button.builder(Component.translatable("voxelcraft.design.revise"), b -> {
                if (reviseDraft.isBlank()) return;
                expectNewJob();
                PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "revise", reviseDraft.trim()));
                reviseDraft = "";
                reviseBox.setValue("");
            }).bounds(bx + w + 4, by, 60, 20).build();
            rev.active = ClientState.bridge.isEmpty();
            addRenderableWidget(rev);
        }
    }

    private void loadMaterials(Blueprint bp) {
        matsFor = bp;
        mats.clear();
        if (bp == null) return;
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
                .forEach(x -> mats.add(new MatRow(x.getKey(), any.get(x.getKey()), item.getOrDefault(x.getKey(), x.getKey().asItem()), x.getValue()[0])));
    }

    private void buildMaterials() {
        String bid = blueprintId();
        Blueprint bp = ClientState.blueprint(bid);
        if (bp != matsFor) loadMaterials(bp);
        int half = rw / 2, bx = rx + half + 6, bw = rw - half - 6;
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.blueprint.book"),
                b -> PacketDistributor.sendToServer(new Payloads.BlueprintAction("book", bid, "", ""))).bounds(bx, contentTop + 54, bw, 20).build());
        swapTo = new EditBox(font, bx, contentTop + 110, bw, 18, Component.translatable("voxelcraft.swap.to"));
        swapTo.setMaxLength(200);
        swapTo.setHint(Component.translatable("voxelcraft.swap.hint").withStyle(ChatFormatting.DARK_GRAY));
        if (matSel >= 0 && matSel < mats.size()) swapTo.setValue(BuiltInRegistries.BLOCK.getKey(mats.get(matSel).block()).toString());
        addRenderableWidget(swapTo);
        Button sw = Button.builder(Component.translatable("voxelcraft.swap.do"), b -> {
            if (matSel < 0 || matSel >= mats.size() || swapTo.getValue().isBlank()) return;
            PacketDistributor.sendToServer(new Payloads.BlueprintAction("swap", bid, ScanTask.stateString(mats.get(matSel).any()), swapTo.getValue().trim()));
        }).bounds(bx, contentTop + 132, bw, 20).build();
        sw.active = matSel >= 0;
        addRenderableWidget(sw);
    }

    private void buildPlace() {
        String bid = blueprintId();
        Placement pl = heldPlacement();
        Payloads.JobInfo j = job();
        int y = contentTop + 64;
        if (!holdsThis()) {
            if (j != null) addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.take"),
                    b -> PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "take", ""))).bounds(rx, y, 120, 20).build());
            return;
        }
        int fw = Math.max(40, Math.min(60, (rw - 70) / 3));
        int[] a = {pl.anchor().getX(), pl.anchor().getY(), pl.anchor().getZ()};
        for (int i = 0; i < 3; i++) {
            EditBox e = new EditBox(font, rx + 14 + i * fw, y, fw - 2, 16, Component.literal("xyz".charAt(i) + ""));
            e.setMaxLength(9);
            e.setFilter(t -> t.matches("-?\\d*"));
            e.setValue(String.valueOf(a[i]));
            coords[i] = addRenderableWidget(e);
        }
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.apply"), b -> {
            try {
                BlockPos p = new BlockPos(Integer.parseInt(coords[0].getValue().trim()), Integer.parseInt(coords[1].getValue().trim()), Integer.parseInt(coords[2].getValue().trim()));
                setPlacement(heldPlacement().withAnchor(p));
            } catch (NumberFormatException ignored) {
            }
        }).bounds(rx + 3 * fw + 18, y - 2, Math.max(40, rw - 3 * fw - 18), 20).build());
        int by = y + 24, w4 = (rw - 12) / 4;
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.rotate"), b -> setPlacement(heldPlacement().rotated(Rotation.CLOCKWISE_90))).bounds(rx, by, w4, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.hub.mirror"), b -> setPlacement(heldPlacement().mirrored(Mirror.LEFT_RIGHT))).bounds(rx + w4 + 4, by, w4, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("voxelcraft.blueprint.reset"), b -> {
            Blueprint bp = ClientState.blueprint(bid);
            if (bp != null) setPlacement(Placement.inPlace(bp));
        }).bounds(rx + 2 * (w4 + 4), by, w4, 20).build());
        addRenderableWidget(Button.builder(viewLabel(), b -> {
            ClientState.construction = !ClientState.construction;
            b.setMessage(viewLabel());
        }).bounds(rx + 3 * (w4 + 4), by, w4, 20).build());

        var p = Minecraft.getInstance().player;
        boolean mayInstant = p != null && (p.isCreative() || p.hasPermissions(2));
        int iy = height - 28;
        Button clr = Button.builder(clearLabel(), b -> {
            clearOnInstant = !clearOnInstant;
            b.setMessage(clearLabel());
        }).bounds(rx, iy, Math.min(150, rw / 2 - 2), 20).build();
        clr.active = mayInstant;
        addRenderableWidget(clr);
        Button inst = Button.builder(Component.translatable("voxelcraft.blueprint.instant"), b -> {
            PacketDistributor.sendToServer(new Payloads.BlueprintAction("instant", bid, clearOnInstant ? "clear" : "", ""));
            onClose();
        }).bounds(rx + Math.min(150, rw / 2 - 2) + 4, iy, Math.min(150, rw / 2 - 2), 20).build();
        inst.active = mayInstant;
        addRenderableWidget(inst);
    }

    private void setPlacement(Placement np) {
        ItemStack st = ClientEvents.held(ModRegistry.BLUEPRINT.get());
        if (st.isEmpty()) return;
        st.set(ModRegistry.PLACEMENT.get(), np);
        PacketDistributor.sendToServer(new Payloads.SetPlacement(np));
        rebuild();
    }

    private static Component viewLabel() {
        return Component.translatable(ClientState.construction ? "voxelcraft.blueprint.view_construction" : "voxelcraft.blueprint.view_all");
    }

    private static Component clearLabel() {
        return Component.translatable(clearOnInstant ? "voxelcraft.builder.clear_on" : "voxelcraft.builder.clear_off");
    }

    // ------------------------------------------------------------------ updates

    @Override
    public void tick() {
        // a blueprint opened before its data arrived: switch to the job that made it
        if (selected.startsWith(BP)) {
            String job = jobOf(selected.substring(BP.length()));
            if (job != null && job(job) != null) {
                select(job);
                return;
            }
        }
        if (awaiting != null && seenJobs != ClientState.jobsVersion) {
            for (Payloads.JobInfo j : ClientState.jobs)
                if (!awaiting.contains(j.id())) {
                    awaiting = null;
                    select(j.id());
                    return;
                }
        }
        boolean typing = (reviseBox != null && reviseBox.isFocused()) || (promptBox != null && promptBox.isFocused()) || (swapTo != null && swapTo.isFocused())
                || java.util.Arrays.stream(coords).anyMatch(e -> e != null && e.isFocused());
        String bid = blueprintId();
        int rev = bid.isEmpty() ? -1 : ClientState.revision(bid);
        boolean changed = seenJobs != ClientState.jobsVersion || seenRev != rev || seenHeld != (heldPlacement() != null);
        if (changed && !typing) {
            seenRev = rev;
            if (tab == Tab.MATERIALS) loadMaterials(ClientState.blueprint(bid));
            rebuild();
        }
    }

    // ------------------------------------------------------------------ drawing

    @Override
    public void render(GuiGraphics g, int mx, int my, float pt) {
        super.render(g, mx, my, pt);
        g.drawString(font, title, left, 8, 0xFFFFFF);
        List<Payloads.JobInfo> jobs = ClientState.jobs;
        int rows = Math.max(1, (height - 48 - 24) / 20);
        for (int k = 0; k < rows && listScroll + k < jobs.size(); k++)
            g.drawString(font, statusIcon(jobs.get(jobs.size() - 1 - listScroll - k)), left + 2, 49 + k * 20, 0xFFFFFF);
        if (jobs.isEmpty()) g.drawString(font, Component.translatable("voxelcraft.design.no_jobs").withStyle(ChatFormatting.GRAY), left, 48, 0xFFFFFF);
        if (!ClientState.bridge.isEmpty())
            g.drawWordWrap(font, Component.translatable("voxelcraft.bridge.down", ClientState.bridge).withStyle(ChatFormatting.RED), left, height - 22, listW, 0xFFFFFF);

        if (NEW.equals(selected)) renderNew(g);
        else renderEntry(g, mx, my);
    }

    private void renderNew(GuiGraphics g) {
        g.drawString(font, Component.translatable("voxelcraft.hub.new_title").withStyle(ChatFormatting.AQUA), rx, contentTop - 20, 0xFFFFFF);
        ItemStack wand = heldWand();
        BoundingBox box = SurveyWandItem.box(SurveyWandItem.selection(wand));
        Component line = wand.isEmpty() ? Component.translatable("voxelcraft.hub.hold_wand").withStyle(ChatFormatting.RED)
                : box == null ? Component.translatable("voxelcraft.wand.need_selection").withStyle(ChatFormatting.RED)
                : Component.translatable("voxelcraft.hub.selection", box.getXSpan(), box.getYSpan(), box.getZSpan()).withStyle(ChatFormatting.GRAY);
        g.drawString(font, line, rx, contentTop, 0xFFFFFF);
        int y = contentTop + 22;
        g.drawString(font, "A", rx + 2, y + 4, 0xFF8080);
        int fw = Math.max(36, Math.min(54, (rw - 60) / 6));
        g.drawString(font, "B", rx + 3 * fw + 20, y + 4, 0x8080FF);
        g.drawString(font, Component.translatable("voxelcraft.hub.prompt_label").withStyle(ChatFormatting.GRAY), rx, y + 22, 0xFFFFFF);
        var p = Minecraft.getInstance().player;
        if (p != null && !p.isCreative())
            g.drawString(font, Component.translatable("voxelcraft.hub.costs_blank").withStyle(ChatFormatting.DARK_GRAY), rx + Math.min(200, rw) + 6, height - 22, 0xFFFFFF);
    }

    private void renderEntry(GuiGraphics g, int mx, int my) {
        Payloads.JobInfo j = job();
        String bid = blueprintId();
        Blueprint bp = bid.isEmpty() ? null : ClientState.blueprint(bid);
        // header: what this is and where it stands
        if (j != null) {
            ChatFormatting c = j.active() ? ChatFormatting.YELLOW : "done".equals(j.status()) ? ChatFormatting.GREEN : ChatFormatting.RED;
            Component head = Component.translatable(j.revision() ? "voxelcraft.hub.kind_revise" : "voxelcraft.hub.kind_design")
                    .append(" · ").append(Component.translatable("voxelcraft.hub.status." + j.status()))
                    .append(j.active() ? Component.literal(" · " + j.phase() + (j.maxIterations() > 0 ? " " + j.iteration() + "/" + j.maxIterations() : "")) : Component.empty())
                    .withStyle(c);
            g.drawString(font, head, rx, contentTop - 20, 0xFFFFFF);
            List<FormattedCharSequence> pl = font.split(FormattedText.of(j.prompt()), rw);
            for (int i = 0; i < Math.min(2, pl.size()); i++) g.drawString(font, pl.get(i), rx, contentTop - 8 + i * 10, 0xBBBBBB);
        } else if (bp != null) {
            g.drawString(font, Component.literal(bp.name).withStyle(ChatFormatting.AQUA), rx, contentTop - 20, 0xFFFFFF);
            g.drawString(font, Component.translatable("voxelcraft.revise.no_job").withStyle(ChatFormatting.GRAY), rx, contentTop - 8, 0xFFFFFF);
        }
        if (bp != null)
            g.drawString(font, Component.translatable("voxelcraft.blueprint.info", bp.size.getX(), bp.size.getY(), bp.size.getZ(), bp.solidCount(), bp.entities.size())
                    .withStyle(ChatFormatting.GRAY), rx, contentTop + 14, 0xFFFFFF);
        int top = contentTop + (bid.isEmpty() ? 30 : 54);
        switch (tab) {
            case OVERVIEW -> renderOverview(g, j, bp, top);
            case MATERIALS -> renderMaterials(g, bp, top, mx, my);
            case PLACE -> renderPlace(g, bp, top);
        }
    }

    private void renderOverview(GuiGraphics g, Payloads.JobInfo j, Blueprint bp, int y) {
        int bottom = height - 34 - (j != null && !blueprintId().isEmpty() ? 24 : 0);
        ClientState.Image im = j != null && j.preview() ? ClientState.jobImage(j.id()) : bp != null ? ClientState.image(BP + bp.id) : null;
        if (im != null) {
            int ih = Math.min((bottom - y) * 3 / 5, (int) ((long) rw * im.h() / Math.max(1, im.w())));
            int iw = (int) ((long) ih * im.w() / Math.max(1, im.h()));
            g.blit(im.tex(), rx, y, iw, ih, 0, 0, im.w(), im.h(), im.w(), im.h());
            y += ih + 4;
        } else if (j != null && j.preview()) {
            g.drawString(font, Component.translatable("voxelcraft.design.loading_preview").withStyle(ChatFormatting.DARK_GRAY), rx, y, 0xFFFFFF);
            y += 12;
        }
        if (bp != null && bp.unknownCells() > 0) {
            g.drawWordWrap(font, Component.translatable("voxelcraft.blueprint.unknown_blocks", bp.unknownCells(), String.join(", ", bp.unknown.keySet())).withStyle(ChatFormatting.GOLD), rx, y, rw, 0xFFFFFF);
            y += 20;
        }
        if (j == null) return;
        String text = !j.error().isEmpty() ? j.error() : j.critique();
        if (text.isEmpty() && "done".equals(j.status())) text = Component.translatable("voxelcraft.hub.done_hint").getString();
        if (text.isEmpty()) return;
        List<FormattedCharSequence> lines = font.split(FormattedText.of(text), rw);
        int max = Math.max(0, (bottom - y) / 9);
        for (int i = 0; i < Math.min(max, lines.size()); i++) g.drawString(font, lines.get(i), rx, y + i * 9, j.error().isEmpty() ? 0xDDDDDD : 0xFF7777);
    }

    private void renderMaterials(GuiGraphics g, Blueprint bp, int y, int mx, int my) {
        if (bp == null) {
            g.drawString(font, Component.translatable("voxelcraft.blueprint.loading"), rx, y, 0xAAAAAA);
            return;
        }
        if (bp != matsFor) loadMaterials(bp);
        int half = rw / 2, rowH = 16;
        var inv = Minecraft.getInstance().player.getInventory();
        g.drawString(font, Component.translatable("voxelcraft.materials.header").withStyle(ChatFormatting.GRAY), rx, y, 0xFFFFFF);
        int ly = y + 12, visible = Math.max(1, (height - 10 - ly) / rowH);
        g.fill(rx - 2, ly - 2, rx + half + 2, ly + visible * rowH + 2, 0x80000000);
        for (int k = 0; k < visible && matScroll + k < mats.size(); k++) {
            int i = matScroll + k, yy = ly + k * rowH;
            MatRow r = mats.get(i);
            if (i == matSel) g.fill(rx, yy, rx + half, yy + rowH, 0x6060A0FF);
            else if (mx >= rx && mx < rx + half && my >= yy && my < yy + rowH) g.fill(rx, yy, rx + half, yy + rowH, 0x30FFFFFF);
            g.renderItem(new ItemStack(r.item()), rx, yy);
            String nums = r.need() + " / " + inv.countItem(r.item());
            String name = r.block().getName().getString();
            int nameW = half - 22 - font.width(nums) - 6;
            if (font.width(name) > nameW) name = font.plainSubstrByWidth(name, Math.max(0, nameW - 6)) + "…";
            g.drawString(font, name, rx + 18, yy + 4, 0xFFFFFF);
            g.drawString(font, nums, rx + half - font.width(nums) - 2, yy + 4, 0xCCCCCC);
        }
        int bx = rx + half + 6, bw = rw - half - 6;
        g.drawWordWrap(font, Component.translatable("voxelcraft.hub.materials_hint").withStyle(ChatFormatting.GRAY), bx, y, bw, 0xFFFFFF);
        g.drawString(font, matSel >= 0 && matSel < mats.size() ? Component.translatable("voxelcraft.swap.from", mats.get(matSel).block().getName()).withStyle(ChatFormatting.YELLOW)
                : Component.translatable("voxelcraft.swap.pick").withStyle(ChatFormatting.GRAY), bx, contentTop + 98, 0xFFFFFF);
    }

    private void renderPlace(GuiGraphics g, Blueprint bp, int y) {
        if (!holdsThis()) {
            g.drawWordWrap(font, Component.translatable("voxelcraft.blueprint.hold_it").withStyle(ChatFormatting.YELLOW), rx, y, rw, 0xFFFFFF);
            return;
        }
        Placement pl = heldPlacement();
        g.drawString(font, Component.translatable("voxelcraft.blueprint.at", pl.anchor().toShortString(), pl.rotation().getSerializedName(), pl.mirror().getSerializedName())
                .withStyle(ChatFormatting.GRAY), rx, y, 0xFFFFFF);
        g.drawString(font, Component.translatable("voxelcraft.hub.anchor").withStyle(ChatFormatting.GRAY), rx, y + 14, 0xFFFFFF);
        if (bp != null) {
            BlockPos[] b = pl.bounds(bp);
            g.drawString(font, Component.translatable("voxelcraft.hub.bounds", b[0].toShortString(), b[1].toShortString()).withStyle(ChatFormatting.DARK_GRAY), rx, y + 60, 0xFFFFFF);
        }
        g.drawWordWrap(font, Component.translatable("voxelcraft.hub.place_hint").withStyle(ChatFormatting.GRAY), rx, y + 74, rw, 0xFFFFFF);
    }

    private static Component statusIcon(Payloads.JobInfo j) {
        ChatFormatting c = j.active() ? ChatFormatting.YELLOW : "done".equals(j.status()) ? ChatFormatting.GREEN : ChatFormatting.RED;
        String s = switch (j.status()) {
            case "queued" -> "…";
            case "running" -> "▶";
            case "done" -> "✔";
            case "cancelled" -> "✖";
            default -> "!";
        };
        return Component.literal(s).withStyle(c);
    }

    // ------------------------------------------------------------------ input

    @Override
    public boolean mouseClicked(double mx, double my, int button) {
        if (!NEW.equals(selected) && tab == Tab.MATERIALS && matsFor != null) {
            int half = rw / 2, ly = contentTop + 54 + 12;
            if (mx >= rx && mx < rx + half && my >= ly) {
                int i = matScroll + (int) (my - ly) / 16;
                if (i < mats.size()) {
                    matSel = i;
                    rebuild();
                    return true;
                }
            }
        }
        return super.mouseClicked(mx, my, button);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        int d = (int) Math.signum(dy);
        if (mx < rx) {
            listScroll = Math.max(0, listScroll - d);
            rebuild();
            return true;
        }
        if (!NEW.equals(selected) && tab == Tab.MATERIALS && mx < rx + rw / 2) {
            int ly = contentTop + 54 + 12, visible = Math.max(1, (height - 10 - ly) / 16);
            matScroll = Math.max(0, Math.min(Math.max(0, mats.size() - visible), matScroll - d * 3));
            return true;
        }
        return super.mouseScrolled(mx, my, dx, dy);
    }

    @Override
    public boolean isPauseScreen() { return false; }
}
