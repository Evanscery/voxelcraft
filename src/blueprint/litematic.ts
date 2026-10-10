// Litematica .litematic：gzip NBT。BlockStates 为跨 long 连续的 LSB 位流（bits = max(2, ceil(log2 n))），索引 (y*Z + z)*X + x。
// 写出 Version 6（兼容 1.20.x–1.21.x 的 Litematica），单区域；读入支持多区域与负 Size。
import { AIR, DATA_VERSION_1_21_1, emptyVolume, paletteId, type Volume } from "../scan/format.js";
import { entityFromTag, entityTag, readNbt, simplify, stateFromTag, stateTag, T, writeNbt, type Tag } from "./nbt.js";
import type { BlueprintFormat } from "./registry.js";

export const bitsFor = (n: number) => Math.max(2, Math.ceil(Math.log2(Math.max(2, n))));

/** 打包为 long 数组（[hi, lo] 有符号 int32 对），值跨 long 边界连续存放 */
export function packBits(vals: ArrayLike<number>, bits: number): [number, number][] {
  const nLongs = Math.ceil((vals.length * bits) / 64), words = new Uint32Array(nLongs * 2);
  for (let i = 0; i < vals.length; i++) {
    const p = i * bits, w = p >>> 5, off = p & 31, v = vals[i];
    words[w] = (words[w] | (v << off)) >>> 0;
    if (off + bits > 32) words[w + 1] = (words[w + 1] | (v >>> (32 - off))) >>> 0;
  }
  const out: [number, number][] = [];
  for (let k = 0; k < nLongs; k++) out.push([words[2 * k + 1] | 0, words[2 * k] | 0]);
  return out;
}
export function unpackBits(longs: [number, number][], bits: number, n: number): Uint16Array {
  const words = new Uint32Array(longs.length * 2 + 1);
  longs.forEach(([hi, lo], k) => { words[2 * k] = lo >>> 0; words[2 * k + 1] = hi >>> 0; });
  const out = new Uint16Array(n), mask = (1 << bits) - 1;
  for (let i = 0; i < n; i++) {
    const p = i * bits, w = p >>> 5, off = p & 31;
    let v = words[w] >>> off;
    if (off + bits > 32) v |= words[w + 1] << (32 - off);
    out[i] = v & mask;
  }
  return out;
}

const xyz = (o: any): [number, number, number] => [o.x, o.y, o.z];
const xyzTag = (v: [number, number, number]) => T.comp({ x: T.int(v[0]), y: T.int(v[1]), z: T.int(v[2]) });

export const litematic: BlueprintFormat = {
  id: "litematic", ext: ".litematic", mods: ["Litematica"],
  write(v, o = {}) {
    const [W, H, D] = v.meta.size;
    // Litematica 约定 palette[0] 为空气
    const palette = v.palette.map(p => p.state);
    if (palette[0] !== AIR) throw new Error("litematic: palette[0] 必须是空气");
    const total = v.idx.reduce((n, id) => n + (palette[id] === AIR ? 0 : 1), 0);
    const now = Date.now();
    const region = T.comp({
      Position: xyzTag([0, 0, 0]), Size: xyzTag([W, H, D]),
      BlockStatePalette: T.list("compound", palette.map(s => stateTag(s).value)),
      BlockStates: T.longArray(packBits(v.idx, bitsFor(palette.length))),
      TileEntities: T.list("compound", (v.blockEntities ?? []).map(e => ({ ...((e.nbt as any)?.value ?? {}), id: T.string(e.id), x: T.int(e.pos[0]), y: T.int(e.pos[1]), z: T.int(e.pos[2]) }))),
      Entities: T.list("compound", (v.entities ?? []).map(e => entityTag(e, e.pos).value)),
      PendingBlockTicks: T.list("compound", []), PendingFluidTicks: T.list("compound", []),
    });
    return writeNbt(T.comp({
      MinecraftDataVersion: T.int(v.meta.dataVersion ?? DATA_VERSION_1_21_1), Version: T.int(6), SubVersion: T.int(1),
      Metadata: T.comp({
        Name: T.string(o.name ?? v.meta.name), Author: T.string(o.author ?? "voxelcraft"), Description: T.string(o.description ?? ""),
        EnclosingSize: xyzTag([W, H, D]), RegionCount: T.int(1), TotalVolume: T.int(W * H * D), TotalBlocks: T.int(total),
        TimeCreated: T.long(now), TimeModified: T.long(now),
      }),
      Regions: T.comp({ [o.name ?? v.meta.name ?? "main"]: region }),
    }));
  },
  read(buf, o = {}) {
    const root = readNbt(buf);
    const regions = Object.entries(root.Regions.value as Record<string, Tag>).map(([name, t]) => {
      const r = t.value as Record<string, Tag>;
      const pos = xyz(simplify(r.Position)), size = xyz(simplify(r.Size));
      const min = pos.map((p, i) => (size[i] < 0 ? p + size[i] + 1 : p)) as [number, number, number];
      return { name, r, min, abs: size.map(Math.abs) as [number, number, number] };
    });
    const lo = [0, 1, 2].map(i => Math.min(...regions.map(g => g.min[i]))) as [number, number, number];
    const hi = [0, 1, 2].map(i => Math.max(...regions.map(g => g.min[i] + g.abs[i]))) as [number, number, number];
    const meta = simplify(root.Metadata) ?? {};
    const v = emptyVolume({
      name: o.name ?? meta.Name ?? "litematic", dataVersion: simplify(root.MinecraftDataVersion), origin: lo,
      size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], scanner: { id: "litematic", version: String(simplify(root.Version)) },
    });
    const cache = new Map<string, number>(), [W, , D] = v.meta.size;
    v.blockEntities = []; v.entities = [];
    for (const g of regions) {
      const pal = (g.r.BlockStatePalette.value.value as Record<string, Tag>[]).map(stateFromTag);
      const ids = pal.map(s => paletteId(v, s, cache));
      const [X, Y, Z] = g.abs, vals = unpackBits(g.r.BlockStates.value, bitsFor(pal.length), X * Y * Z);
      const [ox, oy, oz] = [0, 1, 2].map(i => g.min[i] - lo[i]);
      for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) {
        const id = ids[vals[(y * Z + z) * X + x]];
        if (id) v.idx[((y + oy) * D + z + oz) * W + x + ox] = id;
      }
      for (const te of (g.r.TileEntities?.value?.value ?? []) as Record<string, Tag>[]) {
        const { x, y, z, id, ...rest } = te;
        v.blockEntities.push({ pos: [x.value + ox, y.value + oy, z.value + oz], id: id?.value ?? "", nbt: { type: "compound", value: rest } as any });
      }
      for (const en of (g.r.Entities?.value?.value ?? []) as Record<string, Tag>[]) {
        const e = entityFromTag(en);
        v.entities.push({ id: e.id, pos: [e.pos[0] + ox, e.pos[1] + oy, e.pos[2] + oz], yaw: e.yaw, nbt: e.nbt as any });
      }
    }
    return v;
  },
};
