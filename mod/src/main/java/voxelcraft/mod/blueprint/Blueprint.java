package voxelcraft.mod.blueprint;

import net.minecraft.core.BlockPos;
import net.minecraft.core.HolderGetter;
import net.minecraft.core.Vec3i;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.DoubleTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtUtils;
import net.minecraft.nbt.Tag;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A design in vanilla structure-template layout (the final.nbt the bridge exports): a diff against the scanned
 * terrain, so air entries mean "dig this out" and cells not listed are left as they are.
 * {@code origin} is the world position of local (0,0,0) at scan time, i.e. the default in-place anchor.
 */
public final class Blueprint {
    public record Entry(BlockPos pos, BlockState state, CompoundTag nbt) {}
    public record EntityEntry(Vec3 pos, CompoundTag nbt) {}

    public final String id;
    public String name;
    public BlockPos origin;
    public Vec3i size;
    public final List<Entry> blocks = new ArrayList<>();
    public final List<EntityEntry> entities = new ArrayList<>();
    /** Block ids in the file that this game does not have (cells skipped, never turned into air): id → cells. */
    public final Map<String, Integer> unknown = new LinkedHashMap<>();

    public Blueprint(String id, String name, BlockPos origin, Vec3i size) {
        this.id = id;
        this.name = name;
        this.origin = origin;
        this.size = size;
    }

    public static Blueprint fromStructure(String id, String name, BlockPos origin, CompoundTag root, HolderGetter<Block> blocks) {
        ListTag sz = root.getList("size", Tag.TAG_INT);
        Blueprint bp = new Blueprint(id, name, origin, new Vec3i(sz.getInt(0), sz.getInt(1), sz.getInt(2)));
        ListTag palTag = root.contains("palette", Tag.TAG_LIST) ? root.getList("palette", Tag.TAG_COMPOUND)
                : root.getList("palettes", Tag.TAG_LIST).getList(0);
        List<BlockState> pal = new ArrayList<>(palTag.size());
        List<String> missing = new ArrayList<>(palTag.size());
        for (int i = 0; i < palTag.size(); i++) {
            CompoundTag t = palTag.getCompound(i);
            BlockState s = NbtUtils.readBlockState(blocks, t);
            // an unknown id reads back as air, which would mean "dig this cell out": skip it instead
            String key = t.getString("Name");
            boolean bad = s.isAir() && !isAirId(key);
            pal.add(s);
            missing.add(bad ? key : null);
        }
        ListTag list = root.getList("blocks", Tag.TAG_COMPOUND);
        for (int i = 0; i < list.size(); i++) {
            CompoundTag b = list.getCompound(i);
            ListTag p = b.getList("pos", Tag.TAG_INT);
            String bad = missing.get(b.getInt("state"));
            if (bad != null) {
                bp.unknown.merge(bad, 1, Integer::sum);
                continue;
            }
            BlockState s = pal.get(b.getInt("state"));
            bp.blocks.add(new Entry(new BlockPos(p.getInt(0), p.getInt(1), p.getInt(2)), s, b.contains("nbt") ? b.getCompound("nbt") : null));
        }
        ListTag ents = root.getList("entities", Tag.TAG_COMPOUND);
        for (int i = 0; i < ents.size(); i++) {
            CompoundTag e = ents.getCompound(i);
            ListTag p = e.getList("pos", Tag.TAG_DOUBLE);
            bp.entities.add(new EntityEntry(new Vec3(p.getDouble(0), p.getDouble(1), p.getDouble(2)), e.getCompound("nbt")));
        }
        return bp;
    }

    static boolean isAirId(String name) {
        String n = name.startsWith("minecraft:") ? name.substring(10) : name;
        return n.equals("air") || n.equals("cave_air") || n.equals("void_air");
    }

    public int unknownCells() { return unknown.values().stream().mapToInt(Integer::intValue).sum(); }

    public CompoundTag toStructure(int dataVersion) {
        CompoundTag root = new CompoundTag();
        root.putInt("DataVersion", dataVersion);
        ListTag sz = new ListTag();
        sz.add(IntTag.valueOf(size.getX()));
        sz.add(IntTag.valueOf(size.getY()));
        sz.add(IntTag.valueOf(size.getZ()));
        root.put("size", sz);
        Map<BlockState, Integer> pal = new LinkedHashMap<>();
        ListTag list = new ListTag();
        for (Entry e : blocks) {
            int k = pal.computeIfAbsent(e.state(), s -> pal.size());
            CompoundTag b = new CompoundTag();
            ListTag p = new ListTag();
            p.add(IntTag.valueOf(e.pos().getX()));
            p.add(IntTag.valueOf(e.pos().getY()));
            p.add(IntTag.valueOf(e.pos().getZ()));
            b.put("pos", p);
            b.putInt("state", k);
            if (e.nbt() != null) b.put("nbt", e.nbt());
            list.add(b);
        }
        ListTag palTag = new ListTag();
        pal.keySet().forEach(s -> palTag.add(NbtUtils.writeBlockState(s)));
        root.put("palette", palTag);
        root.put("blocks", list);
        ListTag ents = new ListTag();
        for (EntityEntry e : entities) {
            CompoundTag t = new CompoundTag();
            ListTag p = new ListTag();
            p.add(DoubleTag.valueOf(e.pos().x));
            p.add(DoubleTag.valueOf(e.pos().y));
            p.add(DoubleTag.valueOf(e.pos().z));
            t.put("pos", p);
            ListTag bpos = new ListTag();
            bpos.add(IntTag.valueOf((int) Math.floor(e.pos().x)));
            bpos.add(IntTag.valueOf((int) Math.floor(e.pos().y)));
            bpos.add(IntTag.valueOf((int) Math.floor(e.pos().z)));
            t.put("blockPos", bpos);
            t.put("nbt", e.nbt());
            ents.add(t);
        }
        root.put("entities", ents);
        root.putString("author", "voxelcraft");
        return root;
    }

    /** Distinct block states in this design (air excluded), for the material-swap screen. */
    public List<BlockState> palette() {
        Map<BlockState, Boolean> seen = new LinkedHashMap<>();
        for (Entry e : blocks) if (!e.state().isAir()) seen.put(e.state(), true);
        return new ArrayList<>(seen.keySet());
    }

    public int solidCount() {
        int n = 0;
        for (Entry e : blocks) if (!e.state().isAir()) n++;
        return n;
    }
}
