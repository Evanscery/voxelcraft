package voxelcraft.mod.net;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.blueprint.Placement;

import java.util.ArrayList;
import java.util.List;

public final class Payloads {
    private static <T extends CustomPacketPayload> CustomPacketPayload.Type<T> typeOf(String n) {
        return new CustomPacketPayload.Type<>(ResourceLocation.fromNamespaceAndPath(VoxelCraft.MODID, n));
    }

    // ---------------- client → server ----------------

    /** Survey wand: replace the held wand's selection (corner nudging with Ctrl+scroll). */
    public record SelectionEdit(ModRegistry.Selection sel) implements CustomPacketPayload {
        public static final Type<SelectionEdit> TYPE = typeOf("selection_edit");
        public static final StreamCodec<RegistryFriendlyByteBuf, SelectionEdit> CODEC = ModRegistry.Selection.STREAM_CODEC.<RegistryFriendlyByteBuf>cast().map(SelectionEdit::new, SelectionEdit::sel);
        @Override public Type<SelectionEdit> type() { return TYPE; }
    }

    /** Scan the held wand's selection and start an AI design with this prompt. */
    public record StartDesign(String prompt) implements CustomPacketPayload {
        public static final Type<StartDesign> TYPE = typeOf("start_design");
        public static final StreamCodec<RegistryFriendlyByteBuf, StartDesign> CODEC = CustomPacketPayload.codec((p, b) -> b.writeUtf(p.prompt, 4000), b -> new StartDesign(b.readUtf(4000)));
        @Override public Type<StartDesign> type() { return TYPE; }
    }

    /** cancel | revise (text = instruction) | take | preview */
    public record JobAction(String job, String action, String text) implements CustomPacketPayload {
        public static final Type<JobAction> TYPE = typeOf("job_action");
        public static final StreamCodec<RegistryFriendlyByteBuf, JobAction> CODEC = CustomPacketPayload.codec(
                (p, b) -> { b.writeUtf(p.job); b.writeUtf(p.action); b.writeUtf(p.text, 4000); },
                b -> new JobAction(b.readUtf(), b.readUtf(), b.readUtf(4000)));
        @Override public Type<JobAction> type() { return TYPE; }
    }

    public record RequestJobs() implements CustomPacketPayload {
        public static final Type<RequestJobs> TYPE = typeOf("request_jobs");
        public static final StreamCodec<RegistryFriendlyByteBuf, RequestJobs> CODEC = StreamCodec.unit(new RequestJobs());
        @Override public Type<RequestJobs> type() { return TYPE; }
    }

    public record RequestBlueprint(String id) implements CustomPacketPayload {
        public static final Type<RequestBlueprint> TYPE = typeOf("request_blueprint");
        public static final StreamCodec<RegistryFriendlyByteBuf, RequestBlueprint> CODEC = CustomPacketPayload.codec((p, b) -> b.writeUtf(p.id), b -> new RequestBlueprint(b.readUtf()));
        @Override public Type<RequestBlueprint> type() { return TYPE; }
    }

    /** Move/rotate/mirror the held blueprint. */
    public record SetPlacement(Placement placement) implements CustomPacketPayload {
        public static final Type<SetPlacement> TYPE = typeOf("set_placement");
        public static final StreamCodec<RegistryFriendlyByteBuf, SetPlacement> CODEC = Placement.STREAM_CODEC.<RegistryFriendlyByteBuf>cast().map(SetPlacement::new, SetPlacement::placement);
        @Override public Type<SetPlacement> type() { return TYPE; }
    }

    /**
     * Blueprint actions. {@code id} names the blueprint (empty = the held one).
     * instant (a = "clear" to also clear the design box) | book | swap (a = from state, b = to block id) |
     * upgrade (held blueprint becomes blueprint {@code id}, keeping its position)
     */
    public record BlueprintAction(String action, String id, String a, String b) implements CustomPacketPayload {
        public static final Type<BlueprintAction> TYPE = typeOf("blueprint_action");
        public static final StreamCodec<RegistryFriendlyByteBuf, BlueprintAction> CODEC = CustomPacketPayload.codec(
                (p, b) -> { b.writeUtf(p.action); b.writeUtf(p.id); b.writeUtf(p.a, 4000); b.writeUtf(p.b, 4000); },
                b -> new BlueprintAction(b.readUtf(), b.readUtf(), b.readUtf(4000), b.readUtf(4000)));
        @Override public Type<BlueprintAction> type() { return TYPE; }
    }

    /** writeUtf(s, max) throws past max characters: long critiques / errors are cut instead. */
    static String cut(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }

    // ---------------- server → client ----------------

    /** A design job as the player sees it; {@code parent} = the job a revision was made from ("" for new designs). */
    public record JobInfo(String id, String prompt, String status, String phase, int iteration, int maxIterations,
                          String critique, String blueprint, String error, boolean preview, String kind, String parent) {
        public JobInfo {
            prompt = cut(prompt, 4000);
            status = status == null ? "queued" : status;
            phase = phase == null ? "" : phase;
            critique = cut(critique, 8000);
            blueprint = blueprint == null ? "" : blueprint;
            error = cut(error, 2000);
            kind = kind == null ? "design" : kind;
            parent = parent == null ? "" : parent;
        }

        void write(FriendlyByteBuf b) {
            b.writeUtf(id); b.writeUtf(prompt, 4000); b.writeUtf(status); b.writeUtf(phase);
            b.writeVarInt(iteration); b.writeVarInt(maxIterations);
            b.writeUtf(critique, 8000); b.writeUtf(blueprint);
            b.writeUtf(error, 2000); b.writeBoolean(preview); b.writeUtf(kind);
            b.writeUtf(parent);
        }

        static JobInfo read(FriendlyByteBuf b) {
            return new JobInfo(b.readUtf(), b.readUtf(4000), b.readUtf(), b.readUtf(), b.readVarInt(), b.readVarInt(),
                    b.readUtf(8000), b.readUtf(), b.readUtf(2000), b.readBoolean(), b.readUtf(), b.readUtf());
        }

        public boolean revision() { return !parent.isEmpty(); }

        public boolean active() { return "queued".equals(status) || "running".equals(status); }
    }

    public record JobList(List<JobInfo> jobs, String bridge) implements CustomPacketPayload {
        public static final Type<JobList> TYPE = typeOf("job_list");
        public static final StreamCodec<RegistryFriendlyByteBuf, JobList> CODEC = CustomPacketPayload.codec(
                (p, b) -> { b.writeVarInt(p.jobs.size()); p.jobs.forEach(j -> j.write(b)); b.writeUtf(cut(p.bridge, 2000), 2000); },
                b -> {
                    int n = b.readVarInt();
                    List<JobInfo> l = new ArrayList<>(n);
                    for (int i = 0; i < n; i++) l.add(JobInfo.read(b));
                    return new JobList(l, b.readUtf(2000));
                });
        @Override public Type<JobList> type() { return TYPE; }
    }

    /** A JPEG split into parts (key = "job:<id>" or "bp:<id>"). */
    public record ImageData(String key, int part, int total, byte[] data) implements CustomPacketPayload {
        public static final Type<ImageData> TYPE = typeOf("image_data");
        public static final StreamCodec<RegistryFriendlyByteBuf, ImageData> CODEC = CustomPacketPayload.codec(
                (p, b) -> { b.writeUtf(p.key); b.writeVarInt(p.part); b.writeVarInt(p.total); b.writeByteArray(p.data); },
                b -> new ImageData(b.readUtf(), b.readVarInt(), b.readVarInt(), b.readByteArray()));
        @Override public Type<ImageData> type() { return TYPE; }
    }

    /** The blueprint's gzipped structure NBT, split into parts; header fields repeat in every part. */
    public record BlueprintData(String id, String name, int revision, int ox, int oy, int oz, String jobId, int part, int total, byte[] data) implements CustomPacketPayload {
        public static final Type<BlueprintData> TYPE = typeOf("blueprint_data");
        public static final StreamCodec<RegistryFriendlyByteBuf, BlueprintData> CODEC = CustomPacketPayload.codec(
                (p, b) -> {
                    b.writeUtf(p.id); b.writeUtf(p.name); b.writeVarInt(p.revision);
                    b.writeInt(p.ox); b.writeInt(p.oy); b.writeInt(p.oz); b.writeUtf(p.jobId == null ? "" : p.jobId);
                    b.writeVarInt(p.part); b.writeVarInt(p.total); b.writeByteArray(p.data);
                },
                b -> new BlueprintData(b.readUtf(), b.readUtf(), b.readVarInt(), b.readInt(), b.readInt(), b.readInt(), b.readUtf(), b.readVarInt(), b.readVarInt(), b.readByteArray()));
        @Override public Type<BlueprintData> type() { return TYPE; }
    }

    /** A blueprint was edited; clients drop their cached copy. */
    public record BlueprintChanged(String id, int revision) implements CustomPacketPayload {
        public static final Type<BlueprintChanged> TYPE = typeOf("blueprint_changed");
        public static final StreamCodec<RegistryFriendlyByteBuf, BlueprintChanged> CODEC = CustomPacketPayload.codec(
                (p, b) -> { b.writeUtf(p.id); b.writeVarInt(p.revision); }, b -> new BlueprintChanged(b.readUtf(), b.readVarInt()));
        @Override public Type<BlueprintChanged> type() { return TYPE; }
    }

    private Payloads() {}
}
