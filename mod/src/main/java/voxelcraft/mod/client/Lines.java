package voxelcraft.mod.client;

import com.mojang.blaze3d.vertex.BufferBuilder;
import com.mojang.blaze3d.vertex.ByteBufferBuilder;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.MeshData;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexBuffer;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.renderer.GameRenderer;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.world.phys.Vec3;
import org.joml.Matrix4f;

/**
 * Camera-relative line boxes drawn with explicit matrices (independent of the global model-view stack).
 * Usage per frame: begin(cam) → box(...)* → draw(modelView, projection).
 */
final class Lines {
    private static final PoseStack IDENTITY = new PoseStack();
    private static ByteBufferBuilder bytes;
    private static VertexBuffer vb;
    private static BufferBuilder buf;
    private static Vec3 cam;
    private static int count;

    static void begin(Vec3 camera) {
        if (bytes == null) bytes = new ByteBufferBuilder(1 << 16);
        buf = new BufferBuilder(bytes, VertexFormat.Mode.LINES, DefaultVertexFormat.POSITION_COLOR_NORMAL);
        cam = camera;
        count = 0;
    }

    /** World-space box [x0,x1]×[y0,y1]×[z0,z1]. */
    static void box(double x0, double y0, double z0, double x1, double y1, double z1, float r, float g, float b, float a) {
        LevelRenderer.renderLineBox(IDENTITY, buf, x0 - cam.x, y0 - cam.y, z0 - cam.z, x1 - cam.x, y1 - cam.y, z1 - cam.z, r, g, b, a);
        count++;
    }

    static void draw(Matrix4f modelView, Matrix4f projection) {
        MeshData mesh = buf.build();
        buf = null;
        if (mesh == null || count == 0) {
            if (mesh != null) mesh.close();
            return;
        }
        if (vb == null) vb = new VertexBuffer(VertexBuffer.Usage.DYNAMIC);
        RenderType rt = RenderType.lines();
        rt.setupRenderState();
        vb.bind();
        vb.upload(mesh);
        vb.drawWithShader(modelView, projection, GameRenderer.getRendertypeLinesShader());
        VertexBuffer.unbind();
        rt.clearRenderState();
    }

    private Lines() {}
}
