package voxelcraft.mod.blueprint;

import com.mojang.serialization.Codec;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import io.netty.buffer.ByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate;
import net.minecraft.world.phys.Vec3;

/**
 * Where a blueprint goes: world anchor of local (0,0,0) plus a rotation/mirror about the footprint centre
 * (so rotating spins the design in place, like Create's schematic tool). Stored on the blueprint item.
 */
public record Placement(String id, BlockPos anchor, Rotation rotation, Mirror mirror) {
    public static final Codec<Placement> CODEC = RecordCodecBuilder.create(i -> i.group(
            Codec.STRING.fieldOf("id").forGetter(Placement::id),
            BlockPos.CODEC.fieldOf("anchor").forGetter(Placement::anchor),
            Rotation.CODEC.optionalFieldOf("rotation", Rotation.NONE).forGetter(Placement::rotation),
            Mirror.CODEC.optionalFieldOf("mirror", Mirror.NONE).forGetter(Placement::mirror)
    ).apply(i, Placement::new));

    public static final StreamCodec<ByteBuf, Placement> STREAM_CODEC = StreamCodec.composite(
            ByteBufCodecs.STRING_UTF8, Placement::id,
            BlockPos.STREAM_CODEC, Placement::anchor,
            ByteBufCodecs.idMapper(i -> Rotation.values()[i], Rotation::ordinal), Placement::rotation,
            ByteBufCodecs.idMapper(i -> Mirror.values()[i], Mirror::ordinal), Placement::mirror,
            Placement::new);

    public static Placement inPlace(Blueprint bp) { return new Placement(bp.id, bp.origin, Rotation.NONE, Mirror.NONE); }

    public Placement withAnchor(BlockPos a) { return new Placement(id, a, rotation, mirror); }
    public Placement rotated(Rotation r) { return new Placement(id, anchor, rotation.getRotated(r), mirror); }
    public Placement mirrored(Mirror m) { return new Placement(id, anchor, rotation, m == mirror ? Mirror.NONE : m); }

    public static BlockPos pivot(Blueprint bp) { return new BlockPos(bp.size.getX() / 2, 0, bp.size.getZ() / 2); }

    public BlockPos world(Blueprint bp, BlockPos local) {
        return anchor.offset(StructureTemplate.transform(local, mirror, rotation, pivot(bp)));
    }

    public Vec3 world(Blueprint bp, Vec3 local) {
        return Vec3.atLowerCornerOf(anchor).add(StructureTemplate.transform(local, mirror, rotation, pivot(bp)));
    }

    @SuppressWarnings("deprecation")
    public BlockState state(BlockState s) { return s.mirror(mirror).rotate(rotation); }

    /** World-space bounding box corners of the transformed design (min, max inclusive). */
    public BlockPos[] bounds(Blueprint bp) {
        BlockPos a = world(bp, BlockPos.ZERO);
        BlockPos b = world(bp, new BlockPos(bp.size.getX() - 1, bp.size.getY() - 1, bp.size.getZ() - 1));
        return new BlockPos[]{
                new BlockPos(Math.min(a.getX(), b.getX()), Math.min(a.getY(), b.getY()), Math.min(a.getZ(), b.getZ())),
                new BlockPos(Math.max(a.getX(), b.getX()), Math.max(a.getY(), b.getY()), Math.max(a.getZ(), b.getZ()))};
    }
}
