package voxelcraft.mod.client;

import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.resources.ResourceLocation;
import net.neoforged.neoforge.network.PacketDistributor;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.net.Payloads;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Client caches: job list, downloaded blueprints and preview textures. Cleared on logout. */
public final class ClientState {
    public record Image(ResourceLocation tex, int w, int h) {}

    public static List<Payloads.JobInfo> jobs = new ArrayList<>();
    public static String bridge = "";
    public static long jobsVersion;

    private static final Map<String, Blueprint> BLUEPRINTS = new HashMap<>();
    private static final Map<String, Integer> REVISION = new HashMap<>();
    private static final Set<String> REQUESTED = new HashSet<>();
    private static final Map<String, byte[][]> PARTS = new HashMap<>();
    private static final Map<String, Image> IMAGES = new HashMap<>();
    private static final Set<String> IMAGE_REQUESTED = new HashSet<>();
    public static final Map<String, String> JOB_OF_BLUEPRINT = new HashMap<>();

    /** Ghost view: true = construction view (hide correct cells, outline conflicts); false = show everything. */
    public static boolean construction = true;
    public static boolean ghostVisible = true;
    /** Layer view: show only blueprint layers with local y <= layer; Integer.MAX_VALUE = all. */
    public static int layer = Integer.MAX_VALUE;

    public static Blueprint blueprint(String id) {
        Blueprint bp = BLUEPRINTS.get(id);
        if (bp == null && REQUESTED.add(id)) PacketDistributor.sendToServer(new Payloads.RequestBlueprint(id));
        return bp;
    }

    public static int revision(String id) { return REVISION.getOrDefault(id, -1); }

    static void onBlueprint(Payloads.BlueprintData m) {
        byte[][] parts = PARTS.computeIfAbsent(m.id(), k -> new byte[m.total()][]);
        if (parts.length != m.total()) return;
        parts[m.part()] = m.data();
        for (byte[] p : parts) if (p == null) return;
        PARTS.remove(m.id());
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        for (byte[] p : parts) all.writeBytes(p);
        try {
            CompoundTag tag = NbtIo.readCompressed(new ByteArrayInputStream(all.toByteArray()), NbtAccounter.unlimitedHeap());
            Blueprint bp = Blueprint.fromStructure(m.id(), m.name(), new BlockPos(m.ox(), m.oy(), m.oz()), tag, BuiltInRegistries.BLOCK.asLookup());
            BLUEPRINTS.put(m.id(), bp);
            REVISION.put(m.id(), m.revision());
            if (!m.jobId().isEmpty()) JOB_OF_BLUEPRINT.put(m.id(), m.jobId());
        } catch (Exception e) {
            VoxelCraft.LOG.warn("[voxelcraft] bad blueprint data {}: {}", m.id(), e.toString());
        }
    }

    static void onChanged(Payloads.BlueprintChanged m) {
        if (!BLUEPRINTS.containsKey(m.id()) && !REQUESTED.contains(m.id())) return;
        BLUEPRINTS.remove(m.id());
        REQUESTED.remove(m.id());
        IMAGE_REQUESTED.remove("bp:" + m.id());
        blueprint(m.id());
    }

    public static Image image(String key) { return IMAGES.get(key); }

    /** Ask for a job preview once; blueprint previews arrive with the blueprint data. */
    public static Image jobImage(String jobId) {
        String key = "job:" + jobId;
        Image im = IMAGES.get(key);
        if (im == null && IMAGE_REQUESTED.add(key)) PacketDistributor.sendToServer(new Payloads.JobAction(jobId, "preview", ""));
        return im;
    }

    /** Drop a job preview so the next look fetches the newer render (a running job keeps re-rendering). */
    static void invalidateJobImage(String jobId) { IMAGE_REQUESTED.remove("job:" + jobId); }

    static void onImage(Payloads.ImageData m) {
        byte[][] parts = PARTS.computeIfAbsent("img:" + m.key(), k -> new byte[m.total()][]);
        if (parts.length != m.total()) {
            PARTS.remove("img:" + m.key());
            return;
        }
        parts[m.part()] = m.data();
        for (byte[] p : parts) if (p == null) return;
        PARTS.remove("img:" + m.key());
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        for (byte[] p : parts) all.writeBytes(p);
        try {
            BufferedImage bi = ImageIO.read(new ByteArrayInputStream(all.toByteArray()));
            if (bi == null) return;
            NativeImage ni = new NativeImage(bi.getWidth(), bi.getHeight(), false);
            for (int y = 0; y < bi.getHeight(); y++)
                for (int x = 0; x < bi.getWidth(); x++) {
                    int argb = bi.getRGB(x, y);
                    int abgr = (argb & 0xFF00FF00) | ((argb >> 16) & 0xFF) | ((argb & 0xFF) << 16);
                    ni.setPixelRGBA(x, y, abgr);
                }
            ResourceLocation rl = ResourceLocation.fromNamespaceAndPath(VoxelCraft.MODID,
                    "dynamic/" + m.key().toLowerCase().replaceAll("[^a-z0-9/._-]", "_"));
            Image old = IMAGES.get(m.key());
            Minecraft.getInstance().getTextureManager().register(rl, new DynamicTexture(ni)); // replaces (and closes) the old one
            IMAGES.put(m.key(), new Image(rl, bi.getWidth(), bi.getHeight()));
            if (old != null && !old.tex().equals(rl)) Minecraft.getInstance().getTextureManager().release(old.tex());
        } catch (Exception e) {
            VoxelCraft.LOG.warn("[voxelcraft] bad image {}: {}", m.key(), e.toString());
        }
    }

    public static void clear() {
        BLUEPRINTS.clear();
        REVISION.clear();
        REQUESTED.clear();
        PARTS.clear();
        IMAGES.values().forEach(i -> Minecraft.getInstance().getTextureManager().release(i.tex()));
        IMAGES.clear();
        IMAGE_REQUESTED.clear();
        JOB_OF_BLUEPRINT.clear();
        jobs = new ArrayList<>();
        bridge = "";
        layer = Integer.MAX_VALUE;
        GhostRenderer.reset();
    }

    private ClientState() {}
}
