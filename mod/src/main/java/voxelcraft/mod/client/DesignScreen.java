package voxelcraft.mod.client;

import net.minecraft.ChatFormatting;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.MultiLineEditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FormattedText;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.neoforged.neoforge.network.PacketDistributor;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.item.SurveyWandItem;
import voxelcraft.mod.net.Payloads;

import java.util.List;

/**
 * Design screen (opened with Shift+right click of the survey wand): write what to build, scan the selection and
 * start an AI design; follow jobs (phase, iteration, critique, preview render); cancel, take the blueprint, revise.
 */
public class DesignScreen extends Screen {
    private static String draft = "";
    private static String selected;
    private MultiLineEditBox prompt;
    private EditBox revise;
    private long seenVersion = -1;
    private int listTop, rightX;

    public DesignScreen() { super(Component.translatable("voxelcraft.design.title")); }

    @Override
    protected void init() {
        PacketDistributor.sendToServer(new Payloads.RequestJobs());
        build();
    }

    private void build() {
        clearWidgets();
        int left = 12, colW = Math.min(240, width / 2 - 18);
        rightX = left + colW + 12;
        prompt = new MultiLineEditBox(font, left, 34, colW, 70, Component.translatable("voxelcraft.design.placeholder"), Component.translatable("voxelcraft.design.prompt"));
        prompt.setCharacterLimit(2000);
        prompt.setValue(draft);
        prompt.setValueListener(v -> draft = v);
        addRenderableWidget(prompt);
        BoundingBox box = SurveyWandItem.box(SurveyWandItem.selection(ClientEvents.held(ModRegistry.SURVEY_WAND.get())));
        Button start = Button.builder(Component.translatable("voxelcraft.design.start"), b -> {
            if (draft.isBlank()) return;
            PacketDistributor.sendToServer(new Payloads.StartDesign(draft.trim()));
            draft = "";
            prompt.setValue("");
        }).bounds(left, 108, colW, 20).build();
        start.active = box != null;
        addRenderableWidget(start);

        listTop = 146;
        List<Payloads.JobInfo> jobs = ClientState.jobs;
        int rows = Math.max(1, (height - listTop - 10) / 22);
        for (int k = 0; k < Math.min(rows, jobs.size()); k++) {
            Payloads.JobInfo j = jobs.get(jobs.size() - 1 - k);
            String p = j.prompt().replace('\n', ' ');
            int maxW = colW - 50;
            if (font.width(p) > maxW) p = font.plainSubstrByWidth(p, maxW - 6) + "…";
            Component label = Component.literal(p).withStyle(j.id().equals(selected) ? ChatFormatting.YELLOW : ChatFormatting.WHITE);
            addRenderableWidget(Button.builder(label, b -> {
                selected = j.id();
                build();
            }).bounds(left + 46, listTop + k * 22, colW - 46, 20).build());
        }
        if (selected == null && !jobs.isEmpty()) selected = jobs.get(jobs.size() - 1).id();

        Payloads.JobInfo j = job();
        if (j != null) {
            int bx = rightX, bw = width - rightX - 12, by = height - 28;
            if (j.active()) addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.cancel"),
                    b -> PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "cancel", ""))).bounds(bx, by, 80, 20).build());
            if (!j.blueprint().isEmpty()) addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.take"),
                    b -> PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "take", ""))).bounds(bx, by, 80, 20).build());
            if ("done".equals(j.status())) {
                revise = new EditBox(font, bx + 86, by, Math.max(60, bw - 86 - 66), 20, Component.translatable("voxelcraft.design.revise_hint"));
                revise.setMaxLength(1000);
                revise.setHint(Component.translatable("voxelcraft.design.revise_hint").withStyle(ChatFormatting.DARK_GRAY));
                addRenderableWidget(revise);
                addRenderableWidget(Button.builder(Component.translatable("voxelcraft.design.revise"), b -> {
                    if (revise.getValue().isBlank()) return;
                    PacketDistributor.sendToServer(new Payloads.JobAction(j.id(), "revise", revise.getValue().trim()));
                    revise.setValue("");
                }).bounds(bx + bw - 60, by, 60, 20).build());
            }
        }
        seenVersion = ClientState.jobsVersion;
    }

    private Payloads.JobInfo job() {
        for (Payloads.JobInfo j : ClientState.jobs) if (j.id().equals(selected)) return j;
        return null;
    }

    @Override
    public void tick() {
        if (seenVersion != ClientState.jobsVersion && (revise == null || !revise.isFocused())) build();
    }

    @Override
    public void render(GuiGraphics g, int mx, int my, float pt) {
        super.render(g, mx, my, pt);
        int left = 12;
        g.drawString(font, title, left, 10, 0xFFFFFF);
        BoundingBox box = SurveyWandItem.box(SurveyWandItem.selection(ClientEvents.held(ModRegistry.SURVEY_WAND.get())));
        g.drawString(font, box == null ? Component.translatable("voxelcraft.wand.need_selection").withStyle(ChatFormatting.RED)
                : Component.translatable("voxelcraft.wand.size", box.getXSpan(), box.getYSpan(), box.getZSpan()).withStyle(ChatFormatting.GRAY), left, 22, 0xFFFFFF);
        if (!ClientState.bridge.isEmpty())
            g.drawString(font, Component.translatable("voxelcraft.bridge.down", ClientState.bridge).withStyle(ChatFormatting.RED), left, 132, 0xFFFFFF);
        else g.drawString(font, Component.translatable("voxelcraft.design.jobs").withStyle(ChatFormatting.GRAY), left, 132, 0xFFFFFF);

        List<Payloads.JobInfo> jobs = ClientState.jobs;
        int rows = Math.max(1, (height - listTop - 10) / 22);
        for (int k = 0; k < Math.min(rows, jobs.size()); k++) {
            Payloads.JobInfo j = jobs.get(jobs.size() - 1 - k);
            g.drawString(font, statusText(j), left, listTop + k * 22 + 6, 0xFFFFFF);
        }

        Payloads.JobInfo j = job();
        if (j == null) {
            g.drawString(font, Component.translatable("voxelcraft.design.no_jobs").withStyle(ChatFormatting.GRAY), rightX, 34, 0xFFFFFF);
            return;
        }
        int bw = width - rightX - 12, y = 10;
        g.drawString(font, Component.literal(j.kind() + " · " + j.status() + " · " + j.phase()
                + (j.maxIterations() > 0 ? " · " + j.iteration() + "/" + j.maxIterations() : "")).withStyle(j.active() ? ChatFormatting.YELLOW : "done".equals(j.status()) ? ChatFormatting.GREEN : ChatFormatting.RED), rightX, y, 0xFFFFFF);
        y += 12;
        g.drawWordWrap(font, FormattedText.of(j.prompt()), rightX, y, bw, 0xBBBBBB);
        y += Math.min(4, font.split(FormattedText.of(j.prompt()), bw).size()) * 9 + 4;
        if (j.preview()) {
            ClientState.Image im = ClientState.jobImage(j.id());
            if (im != null) {
                int ih = Math.min(height / 2 - 20, (int) ((long) bw * im.h() / Math.max(1, im.w())));
                int iw = (int) ((long) ih * im.w() / Math.max(1, im.h()));
                g.blit(im.tex(), rightX, y, iw, ih, 0, 0, im.w(), im.h(), im.w(), im.h());
                y += ih + 4;
            } else {
                g.drawString(font, Component.translatable("voxelcraft.design.loading_preview").withStyle(ChatFormatting.DARK_GRAY), rightX, y, 0xFFFFFF);
                y += 12;
            }
        }
        String text = !j.error().isEmpty() ? j.error() : j.critique();
        if (!text.isEmpty()) {
            int maxLines = Math.max(1, (height - 34 - y) / 9);
            List<net.minecraft.util.FormattedCharSequence> lines = font.split(FormattedText.of(text), bw);
            for (int i = 0; i < Math.min(maxLines, lines.size()); i++)
                g.drawString(font, lines.get(i), rightX, y + i * 9, j.error().isEmpty() ? 0xDDDDDD : 0xFF7777);
        }
    }

    private static Component statusText(Payloads.JobInfo j) {
        ChatFormatting c = j.active() ? ChatFormatting.YELLOW : "done".equals(j.status()) ? ChatFormatting.GREEN : ChatFormatting.RED;
        String s = switch (j.status()) {
            case "queued" -> "…";
            case "running" -> j.maxIterations() > 0 ? j.iteration() + "/" + j.maxIterations() : "▶";
            case "done" -> "✔";
            case "cancelled" -> "✖";
            default -> "!";
        };
        return Component.literal(s).withStyle(c);
    }

    @Override
    public boolean isPauseScreen() { return false; }
}
