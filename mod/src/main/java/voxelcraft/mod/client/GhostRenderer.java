package voxelcraft.mod.client;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.BufferBuilder;
import com.mojang.blaze3d.vertex.ByteBufferBuilder;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.MeshData;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexBuffer;
import com.mojang.blaze3d.vertex.VertexFormat;
import it.unimi.dsi.fastutil.longs.Long2IntOpenHashMap;
import it.unimi.dsi.fastutil.longs.Long2ObjectOpenHashMap;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.GameRenderer;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.client.renderer.ShaderInstance;
import net.minecraft.client.renderer.block.BlockRenderDispatcher;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.SectionPos;
import net.minecraft.util.RandomSource;
import net.minecraft.world.level.BlockAndTintGetter;
import net.minecraft.world.level.ColorResolver;
import net.minecraft.world.level.LightLayer;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.lighting.LevelLightEngine;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import org.jetbrains.annotations.Nullable;
import org.joml.Matrix4f;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.Placement;

import java.util.ArrayList;
import java.util.List;

/**
 * Translucent ghost of the held blueprint (Litematica-style construction view):
 * cells still to place are drawn as see-through blocks, correct cells disappear, a wrong state of the right block
 * gets a yellow outline, a different block in the way a red one, and blocks to dig out an orange one.
 * Geometry is baked per 16³ section into static vertex buffers (vanilla block models through a fake
 * full-bright level) and rebuilt incrementally when the world or the placement changes.
 */
public final class GhostRenderer {
    static final byte HIDDEN = 0, MISSING = 1, OK = 2, WRONG = 3, CONFLICT = 4, DIG = 5;
    private static final int CHECKS_PER_TICK = 16_384, MAX_BOXES = 2_048, BOX_RADIUS = 48;
    private static final long FRAME_BUDGET_NS = 3_000_000L;

    private static final class Section {
        final BlockPos origin;
        final List<Integer> cells = new ArrayList<>();
        VertexBuffer vb;
        boolean dirty = true, empty = true;

        Section(BlockPos origin) { this.origin = origin; }
    }

    private static String key;
    private static Blueprint bp;
    private static Placement pl;
    private static BlockPos[] pos = new BlockPos[0];
    private static BlockState[] want = new BlockState[0];
    private static int[] localY = new int[0];
    private static byte[] status = new byte[0];
    private static final Long2IntOpenHashMap INDEX = new Long2IntOpenHashMap();
    private static final Long2ObjectOpenHashMap<Section> SECTIONS = new Long2ObjectOpenHashMap<>();
    private static int cursor;
    private static int[] boxes = new int[0];
    private static int tick;
    /** Progress for the HUD: cells done / cells total (air cells count as "done" once dug). */
    public static int done, total;

    static { INDEX.defaultReturnValue(-1); }

    public static void reset() {
        SECTIONS.values().forEach(s -> { if (s.vb != null) s.vb.close(); });
        SECTIONS.clear();
        INDEX.clear();
        key = null;
        bp = null;
        pl = null;
        pos = new BlockPos[0];
        want = new BlockState[0];
        localY = new int[0];
        status = new byte[0];
        boxes = new int[0];
        done = total = 0;
    }

    /** Client tick: follow the held blueprint, re-check world state incrementally. */
    static void tick(@Nullable Blueprint b, @Nullable Placement p) {
        ClientLevel level = Minecraft.getInstance().level;
        if (b == null || p == null || level == null || !ClientState.ghostVisible) {
            if (key != null) reset();
            return;
        }
        String k = b.id + "@" + ClientState.revision(b.id) + "@" + p + "@" + ClientState.layer + "@" + ClientState.construction + "@" + System.identityHashCode(b);
        if (!k.equals(key)) rebuild(k, b, p);
        int n = pos.length;
        if (n == 0) return;
        int budget = Math.min(n, CHECKS_PER_TICK);
        for (int c = 0; c < budget; c++) {
            int i = cursor;
            cursor = (cursor + 1) % n;
            byte s = check(level, i);
            if (s != status[i]) {
                byte old = status[i];
                status[i] = s;
                if (visible(old) != visible(s)) markDirty(pos[i]);
            }
        }
        if (++tick % 10 == 0) collectBoxes();
    }

    private static void rebuild(String k, Blueprint b, Placement p) {
        reset();
        key = k;
        bp = b;
        pl = p;
        int n = b.blocks.size();
        pos = new BlockPos[n];
        want = new BlockState[n];
        localY = new int[n];
        status = new byte[n];
        ClientLevel level = Minecraft.getInstance().level;
        for (int i = 0; i < n; i++) {
            Blueprint.Entry e = b.blocks.get(i);
            pos[i] = p.world(b, e.pos());
            want[i] = p.state(e.state());
            localY[i] = e.pos().getY();
            INDEX.put(pos[i].asLong(), i);
            status[i] = check(level, i);
            long sk = SectionPos.asLong(pos[i].getX() >> 4, pos[i].getY() >> 4, pos[i].getZ() >> 4);
            final int fi = i;
            SECTIONS.computeIfAbsent(sk, x -> new Section(new BlockPos(pos[fi].getX() & ~15, pos[fi].getY() & ~15, pos[fi].getZ() & ~15))).cells.add(i);
        }
        cursor = 0;
        collectBoxes();
    }

    private static byte check(ClientLevel level, int i) {
        if (localY[i] > ClientState.layer) return HIDDEN;
        BlockState w = want[i];
        if (level == null || !level.hasChunkAt(pos[i])) return w.isAir() ? HIDDEN : MISSING;
        BlockState have = level.getBlockState(pos[i]);
        if (w.isAir()) return have.isAir() ? OK : DIG;
        if (have == w) return OK;
        if (have.getBlock() == w.getBlock()) return WRONG;
        if (have.isAir() || have.canBeReplaced()) return MISSING;
        return CONFLICT;
    }

    private static boolean visible(byte s) {
        if (ClientState.construction) return s == MISSING;
        return s != HIDDEN;
    }

    private static boolean visibleCell(int i) { return visible(status[i]) && !want[i].isAir(); }

    private static void markDirty(BlockPos p) {
        Section s = SECTIONS.get(SectionPos.asLong(p.getX() >> 4, p.getY() >> 4, p.getZ() >> 4));
        if (s != null) s.dirty = true;
        // neighbours' culled faces may change too
        for (Direction d : Direction.values()) {
            BlockPos q = p.relative(d);
            if ((q.getX() >> 4) == (p.getX() >> 4) && (q.getY() >> 4) == (p.getY() >> 4) && (q.getZ() >> 4) == (p.getZ() >> 4)) continue;
            Section t = SECTIONS.get(SectionPos.asLong(q.getX() >> 4, q.getY() >> 4, q.getZ() >> 4));
            if (t != null) t.dirty = true;
        }
    }

    private static void collectBoxes() {
        var player = Minecraft.getInstance().player;
        if (player == null || !ClientState.construction) {
            boxes = new int[0];
            done = total = 0;
            return;
        }
        int[] out = new int[MAX_BOXES];
        int k = 0, d = 0, t = 0;
        double r2 = BOX_RADIUS * BOX_RADIUS;
        for (int i = 0; i < pos.length; i++) {
            byte s = status[i];
            if (s == HIDDEN) continue;
            t++;
            if (s == OK) d++;
            if ((s == WRONG || s == CONFLICT || s == DIG) && k < MAX_BOXES && pos[i].distToCenterSqr(player.position()) < r2) out[k++] = i;
        }
        boxes = java.util.Arrays.copyOf(out, k);
        done = d;
        total = t;
    }

    /** Full-bright view of the ghost: ghost cells over the real world (for face culling and tints). */
    private static final class GhostLevel implements BlockAndTintGetter {
        final ClientLevel real;

        GhostLevel(ClientLevel real) { this.real = real; }

        @Override public BlockState getBlockState(BlockPos p) {
            int i = INDEX.get(p.asLong());
            if (i >= 0 && visibleCell(i)) return want[i];
            BlockState s = real.getBlockState(p);
            // a block that is going to be dug out should not hide the ghost next to it
            if (i >= 0 && status[i] == DIG) return Blocks.AIR.defaultBlockState();
            return s;
        }
        @Override public FluidState getFluidState(BlockPos p) { return getBlockState(p).getFluidState(); }
        @Override public @Nullable BlockEntity getBlockEntity(BlockPos p) { return null; }
        @Override public int getHeight() { return real.getHeight(); }
        @Override public int getMinBuildHeight() { return real.getMinBuildHeight(); }
        @Override public float getShade(Direction d, boolean shade) { return real.getShade(d, shade); }
        @Override public LevelLightEngine getLightEngine() { return real.getLightEngine(); }
        @Override public int getBlockTint(BlockPos p, ColorResolver r) { return real.getBlockTint(p, r); }
        @Override public int getBrightness(LightLayer layer, BlockPos p) { return 15; }
        @Override public int getRawBrightness(BlockPos p, int darken) { return 15; }
    }

    private static void bake(Section s, GhostLevel level, BlockRenderDispatcher brd, RandomSource rnd) {
        s.dirty = false;
        ByteBufferBuilder bytes = new ByteBufferBuilder(Math.max(4096, s.cells.size() * 24 * DefaultVertexFormat.BLOCK.getVertexSize()));
        try {
            BufferBuilder buf = new BufferBuilder(bytes, VertexFormat.Mode.QUADS, DefaultVertexFormat.BLOCK);
            PoseStack ps = new PoseStack();
            for (int i : s.cells) {
                if (!visibleCell(i)) continue;
                BlockState st = want[i];
                BlockPos p = pos[i];
                if (st.getRenderShape() == RenderShape.MODEL) {
                    ps.pushPose();
                    ps.translate(p.getX() & 15, p.getY() & 15, p.getZ() & 15);
                    rnd.setSeed(st.getSeed(p));
                    brd.renderBatched(st, p, level, ps, buf, true, rnd);
                    ps.popPose();
                }
                FluidState fs = st.getFluidState();
                if (!fs.isEmpty()) brd.renderLiquid(p, level, buf, st, fs);
            }
            MeshData mesh = buf.build();
            if (mesh == null) {
                s.empty = true;
                return;
            }
            if (s.vb == null) s.vb = new VertexBuffer(VertexBuffer.Usage.STATIC);
            s.vb.bind();
            s.vb.upload(mesh);
            VertexBuffer.unbind();
            s.empty = false;
        } catch (RuntimeException e) {
            s.empty = true; // a broken modded model must not take the frame down
        } finally {
            bytes.close();
        }
    }

    static void render(RenderLevelStageEvent e) {
        if (key == null || bp == null) return;
        Minecraft mc = Minecraft.getInstance();
        ClientLevel level = mc.level;
        if (level == null) return;
        Vec3 cam = e.getCamera().getPosition();
        Matrix4f mv = e.getModelViewMatrix(), proj = e.getProjectionMatrix();

        // bake dirty sections, nearest first, within a frame budget
        long start = System.nanoTime();
        GhostLevel gl = new GhostLevel(level);
        BlockRenderDispatcher brd = mc.getBlockRenderer();
        RandomSource rnd = RandomSource.create();
        List<Section> dirty = new ArrayList<>();
        for (Section s : SECTIONS.values()) if (s.dirty) dirty.add(s);
        dirty.sort((a, b) -> Double.compare(a.origin.distToCenterSqr(cam), b.origin.distToCenterSqr(cam)));
        for (Section s : dirty) {
            bake(s, gl, brd, rnd);
            if (System.nanoTime() - start > FRAME_BUDGET_NS) break;
        }

        double maxDist = (mc.options.getEffectiveRenderDistance() + 1) * 16.0;
        RenderType rt = RenderType.translucent();
        ShaderInstance sh = GameRenderer.getRendertypeTranslucentShader();
        if (sh != null) {
            rt.setupRenderState();
            float pulse = 0.45f + 0.1f * (float) Math.sin((System.currentTimeMillis() % 2000L) / 2000.0 * Math.PI * 2);
            RenderSystem.setShaderColor(0.78f, 0.9f, 1f, pulse);
            for (Section s : SECTIONS.values()) {
                if (s.empty || s.vb == null) continue;
                AABB box = new AABB(s.origin.getX(), s.origin.getY(), s.origin.getZ(), s.origin.getX() + 16, s.origin.getY() + 16, s.origin.getZ() + 16);
                if (!e.getFrustum().isVisible(box)) continue;
                if (box.getCenter().distanceTo(cam) > maxDist) continue;
                if (sh.CHUNK_OFFSET != null) sh.CHUNK_OFFSET.set((float) (s.origin.getX() - cam.x), (float) (s.origin.getY() - cam.y), (float) (s.origin.getZ() - cam.z));
                s.vb.bind();
                s.vb.drawWithShader(mv, proj, sh);
            }
            VertexBuffer.unbind();
            if (sh.CHUNK_OFFSET != null) sh.CHUNK_OFFSET.set(0f, 0f, 0f);
            RenderSystem.setShaderColor(1f, 1f, 1f, 1f);
            rt.clearRenderState();
        }

        Lines.begin(cam);
        BlockPos[] b = pl.bounds(bp);
        Lines.box(b[0].getX(), b[0].getY(), b[0].getZ(), b[1].getX() + 1, b[1].getY() + 1, b[1].getZ() + 1, 0.55f, 0.85f, 1f, 1f);
        if (ClientState.layer != Integer.MAX_VALUE) {
            double y = pl.world(bp, new BlockPos(0, ClientState.layer, 0)).getY() + 1;
            Lines.box(b[0].getX(), y, b[0].getZ(), b[1].getX() + 1, y, b[1].getZ() + 1, 1f, 1f, 0.3f, 1f);
        }
        for (int i : boxes) {
            BlockPos p = pos[i];
            float r, g, bl;
            switch (status[i]) {
                case WRONG -> { r = 1f; g = 0.85f; bl = 0.1f; }
                case DIG -> { r = 1f; g = 0.5f; bl = 0.1f; }
                default -> { r = 1f; g = 0.15f; bl = 0.15f; }
            }
            Lines.box(p.getX() + 0.02, p.getY() + 0.02, p.getZ() + 0.02, p.getX() + 0.98, p.getY() + 0.98, p.getZ() + 0.98, r, g, bl, 1f);
        }
        Lines.draw(mv, proj);
    }

    private GhostRenderer() {}
}
