// Structurize / MineColonies .blueprint（Structurize version/1.21 的 BlueprintUtil）：gzip NBT，version=1。
// blocks 为 IntArray：每个 int 打包两个 short 调色板下标（偶数下标在高 16 位），索引 x + z*sx + y*sx*sz；奇数个时末尾低半补 0。
// tile_entities 位置为 Short 的 x/y/z；required_mods / tile_entities / entities / mcversion 必写（读取端不判空）。
import { AIR, DATA_VERSION_1_21_1, emptyVolume, paletteId } from "../scan/format.js";
import { entityFromTag, entityTag, readNbt, requiredMods, simplify, stateFromTag, stateTag, T, writeNbt, type Tag } from "./nbt.js";
import type { BlueprintFormat } from "./registry.js";

export function packShorts(vals: ArrayLike<number>): Int32Array {
  const out = new Int32Array(Math.ceil(vals.length / 2));
  for (let i = 0; i < vals.length; i += 2) out[i >> 1] = ((vals[i] & 0xffff) << 16) | (i + 1 < vals.length ? vals[i + 1] & 0xffff : 0);
  return out;
}
export function unpackShorts(ints: ArrayLike<number>, n: number): Uint16Array {
  const out = new Uint16Array(n);
  for (let i = 0; i < n; i++) out[i] = i & 1 ? ints[i >> 1] & 0xffff : (ints[i >> 1] >>> 16) & 0xffff;
  return out;
}

export const structurize: BlueprintFormat = {
  id: "blueprint", ext: ".blueprint", mods: ["Structurize", "MineColonies"],
  write(v, o = {}) {
    const [W, H, D] = v.meta.size;
    if (v.palette.length > 32767) throw new Error("blueprint: 调色板超过 32767 项");
    const states = v.palette.map(p => p.state);
    if (states[0] !== AIR) throw new Error("blueprint: palette[0] 必须是空气");
    // 保持原样的格写 structure_void（Structurize 放置时跳过）
    let idx: ArrayLike<number> = v.idx;
    if (v.keep) {
      const sv = states.length; states.push("minecraft:structure_void");
      idx = Uint16Array.from(v.idx, (id, i) => (v.keep![i] ? sv : id));
    }
    return writeNbt(T.comp({
      version: T.byte(1),
      size_x: T.short(W), size_y: T.short(H), size_z: T.short(D),
      palette: T.list("compound", states.map(s => stateTag(s).value)),
      blocks: T.intArray(packShorts(idx)), // Volume 的 yzx 顺序即 x + z*sx + y*sx*sz
      tile_entities: T.list("compound", (v.blockEntities ?? []).map(e => ({ ...((e.nbt as any)?.value ?? {}), id: T.string(e.id), x: T.short(e.pos[0]), y: T.short(e.pos[1]), z: T.short(e.pos[2]) }))),
      entities: T.list("compound", (v.entities ?? []).map(e => entityTag(e, e.pos).value)),
      required_mods: T.list("string", requiredMods(states)),
      name: T.string(o.name ?? v.meta.name),
      architects: T.list("string", [o.author ?? "voxelcraft"]),
      mcversion: T.int(v.meta.dataVersion ?? DATA_VERSION_1_21_1),
      optional_data: T.comp({ structurize: T.comp({ primary_offset: T.comp({ x: T.int(W >> 1), y: T.int(0), z: T.int(D >> 1) }) }) }),
    }));
  },
  read(buf, o = {}) {
    const root = readNbt(buf);
    if (simplify(root.version) !== 1) throw new Error(`blueprint: 不支持的版本 ${simplify(root.version)}`);
    const W = root.size_x.value, H = root.size_y.value, D = root.size_z.value;
    const pal = (root.palette.value.value as Record<string, Tag>[]).map(stateFromTag);
    const v = emptyVolume({ name: o.name ?? simplify(root.name) ?? "blueprint", dataVersion: simplify(root.mcversion), origin: [0, 0, 0], size: [W, H, D], scanner: { id: "blueprint" } });
    const cache = new Map<string, number>(), ids = pal.map(s => (s === AIR || s === "minecraft:structure_void" ? 0 : paletteId(v, s, cache)));
    const raw = unpackShorts(root.blocks.value as number[], W * H * D);
    for (let i = 0; i < raw.length; i++) v.idx[i] = ids[raw[i]] ?? 0;
    v.blockEntities = ((root.tile_entities?.value?.value ?? []) as Record<string, Tag>[]).map(te => {
      const { x, y, z, id, ...rest } = te;
      return { pos: [x.value, y.value, z.value] as [number, number, number], id: id?.value ?? "", nbt: { type: "compound", value: rest } as any };
    });
    v.entities = ((root.entities?.value?.value ?? []) as Record<string, Tag>[]).map(e => {
      const x = entityFromTag(e);
      return { id: x.id, pos: x.pos, yaw: x.yaw, nbt: x.nbt as any };
    });
    return v;
  },
};
