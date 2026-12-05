// 扫描格式 voxelcraft-scan@1：游戏内扫描出的一块地形（未来 mod 直接输出此格式；现在由 litematic/schem/nbt/存档 导入得到）。
// 规范见 docs/scan-format.md。内存表示 Volume 与各蓝图格式共用：稠密体，索引 (y*D + z)*W + x，palette[0] 恒为空气。
import { gunzipSync, gzipSync } from "node:zlib";
import type { EntityData } from "../core/world.js";

export const DATA_VERSION_1_21_1 = 3955;
export const AIR = "minecraft:air";

export interface PaletteEntry {
  /** 完整方块状态 "ns:id[k=v,...]"（属性按键名排序） */
  state: string;
  /** 方块 tags（mod 扫描时可得，如 minecraft:logs / c:stones），用于分类 */
  tags?: string[];
  /** 地图色 "#rrggbb"（模组方块无原版贴图时用于渲染） */
  color?: string;
  /** 该方块是液体时的液体 id（含水方块不填，用 waterlogged 属性） */
  fluid?: string;
}

export interface BlockEntityData { pos: [number, number, number]; id: string; nbt?: Record<string, unknown> }

export interface ScanMeta {
  name: string;
  mc?: string;
  dataVersion?: number;
  loader?: string;
  mods?: { id: string; version?: string }[];
  dimension?: string;
  /** 局部 (0,0,0) 对应的世界坐标 */
  origin: [number, number, number];
  size: [number, number, number];
  scanner: { id: string; version?: string };
  scannedAt?: string;
  biome?: string;
  seed?: string;
  /** 游戏目录文件（voxelcraft-catalog@1），相对扫描文件所在目录 */
  catalog?: string;
}

/** 内存中的稠密体（导入、导出、扫描共用） */
export interface Volume {
  meta: ScanMeta;
  palette: PaletteEntry[];
  idx: Uint16Array;
  /** 导出用：1 = 该格保持原样（不覆盖世界）。稠密格式（litematic/schem）无法表达，按空气写出；.nbt 省略、.blueprint 写 structure_void */
  keep?: Uint8Array;
  blockEntities?: BlockEntityData[];
  entities?: EntityData[];
}

export interface ScanFile {
  format: "voxelcraft-scan@1";
  meta: ScanMeta;
  palette: PaletteEntry[];
  /** 游程编码：varint 序列 (runLength, paletteIndex)*，按 yzx 顺序，base64 */
  blocks: { encoding: "rle-varint"; order: "yzx"; data: string };
  blockEntities?: BlockEntityData[];
  entities?: EntityData[];
}

export const volIndex = (v: { meta: { size: [number, number, number] } }, x: number, y: number, z: number) => {
  const [W, , D] = v.meta.size;
  return (y * D + z) * W + x;
};

export function emptyVolume(meta: ScanMeta): Volume {
  const [W, H, D] = meta.size;
  return { meta, palette: [{ state: AIR }], idx: new Uint16Array(W * H * D) };
}

/** 给 Volume 加调色板项（同 state 复用），返回下标 */
export function paletteId(v: Volume, state: string, cache?: Map<string, number>): number {
  const c = cache?.get(state);
  if (c !== undefined) return c;
  let i = v.palette.findIndex(p => p.state === state);
  if (i < 0) { i = v.palette.length; v.palette.push({ state }); }
  cache?.set(state, i);
  return i;
}

export function writeVarint(out: number[], n: number) {
  while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n >>>= 7; }
  out.push(n);
}
export function readVarint(buf: Uint8Array, pos: { i: number }): number {
  let n = 0, shift = 0, b: number;
  do { b = buf[pos.i++]; n |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80 && shift < 35);
  return n >>> 0;
}

export function encodeScan(v: Volume): ScanFile {
  const out: number[] = [];
  const a = v.idx;
  for (let i = 0; i < a.length;) {
    let j = i + 1;
    while (j < a.length && a[j] === a[i]) j++;
    writeVarint(out, j - i); writeVarint(out, a[i]);
    i = j;
  }
  return {
    format: "voxelcraft-scan@1", meta: v.meta, palette: v.palette,
    blocks: { encoding: "rle-varint", order: "yzx", data: Buffer.from(out).toString("base64") },
    ...(v.blockEntities?.length ? { blockEntities: v.blockEntities } : {}),
    ...(v.entities?.length ? { entities: v.entities } : {}),
  };
}

export function decodeScan(f: ScanFile): Volume {
  if (f.format !== "voxelcraft-scan@1") throw new Error(`不是 voxelcraft-scan@1 文件（format=${(f as any).format}）`);
  const [W, H, D] = f.meta.size, n = W * H * D;
  const idx = new Uint16Array(n), buf = Buffer.from(f.blocks.data, "base64"), pos = { i: 0 };
  let k = 0;
  while (pos.i < buf.length && k < n) {
    const run = readVarint(buf, pos), id = readVarint(buf, pos);
    if (id >= f.palette.length) throw new Error(`扫描数据损坏：调色板下标 ${id} 越界`);
    idx.fill(id, k, Math.min(n, k + run)); k += run;
  }
  if (k !== n) throw new Error(`扫描数据损坏：方块数 ${k} ≠ ${W}×${H}×${D}`);
  return { meta: f.meta, palette: f.palette, idx, blockEntities: f.blockEntities, entities: f.entities };
}

export const scanToBuffer = (v: Volume, gz = true) => { const j = Buffer.from(JSON.stringify(encodeScan(v))); return gz ? gzipSync(j) : j; };
export function scanFromBuffer(raw: Buffer): Volume {
  const txt = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8");
  return decodeScan(JSON.parse(txt));
}

/** 裁剪到非空气方块的 y 范围（导入整个世界高度时去掉上下的空层） */
export function trimY(v: Volume): Volume {
  const [W, H, D] = v.meta.size, layer = W * D;
  let lo = 0, hi = H - 1;
  const empty = (y: number) => { for (let i = y * layer; i < (y + 1) * layer; i++) if (v.palette[v.idx[i]].state !== AIR) return false; return true; };
  while (lo < hi && empty(lo)) lo++;
  while (hi > lo && empty(hi)) hi--;
  if (lo === 0 && hi === H - 1) return v;
  const meta = { ...v.meta, size: [W, hi - lo + 1, D] as [number, number, number], origin: [v.meta.origin[0], v.meta.origin[1] + lo, v.meta.origin[2]] as [number, number, number] };
  return { ...v, meta, idx: v.idx.slice(lo * layer, (hi + 1) * layer),
    blockEntities: v.blockEntities?.map(e => ({ ...e, pos: [e.pos[0], e.pos[1] - lo, e.pos[2]] })) };
}
