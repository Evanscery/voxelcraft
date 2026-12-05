// 导出：建造结果 → 蓝图。内容为相对场地扫描的 diff：建筑放置/改动的方块 + 被挖开的原地形格（写空气），
// 未改动的格标为 keep（.nbt 省略、.blueprint 写 structure_void）。原点记录为真实世界坐标，便于原位放置。
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseState } from "../core/state.js";
import { unkey, VoxelWorld, type ModelData } from "../core/world.js";
import { AIR, DATA_VERSION_1_21_1, paletteId, type Volume } from "../scan/format.js";
import { FORMATS, type WriteOpts } from "./registry.js";

/** child 写出的 export.json：diff 方块（ModelData，空气 = 需要挖开）+ 世界原点偏移 */
export interface ExportData {
  model: ModelData; worldOffset: [number, number, number]; name?: string;
  /** 扫描框（模型坐标，含两端）：蓝图范围至少覆盖它，原点 = 选区角，游戏里的虚影与选区对齐 */
  box?: { min: [number, number, number]; max: [number, number, number] };
}

/** 建造后的世界 vs 场地原始方块 → diff */
export function diffExport(now: VoxelWorld, orig: VoxelWorld | null, worldOffset: [number, number, number] = [0, 0, 0], entities?: ModelData["entities"], box?: ExportData["box"]): ExportData {
  const w = new VoxelWorld();
  for (const [k, id] of now.blocks) {
    const s = now.palette[id], o = orig?.blocks.get(k);
    if (o !== undefined && orig!.palette[o] === s) continue;
    const [x, y, z] = unkey(k); w.set(x, y, z, s);
  }
  if (orig) for (const k of orig.blocks.keys()) if (!now.blocks.has(k)) { const [x, y, z] = unkey(k); w.set(x, y, z, AIR); }
  const model = w.toModel();
  if (entities?.length) model.entities = entities;
  return { model, worldOffset, ...(box ? { box } : {}) };
}

/** diff（或整个模型）→ 稠密 Volume；withKeep 时未出现在 diff 中的格标 keep */
export function exportVolume(e: ExportData, name = e.name ?? "voxelcraft", withKeep = true): Volume {
  const w = VoxelWorld.fromModel(e.model);
  const ents = e.model.entities ?? [];
  const b = w.bounds() ?? (e.box ? { min: [...e.box.min] as [number, number, number], max: [...e.box.max] as [number, number, number] } : { min: [0, 0, 0] as [number, number, number], max: [0, 0, 0] as [number, number, number] });
  if (e.box) for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], e.box.min[i]); b.max[i] = Math.max(b.max[i], e.box.max[i]); }
  for (const en of ents) for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], Math.floor(en.pos[i])); b.max[i] = Math.max(b.max[i], Math.floor(en.pos[i])); }
  const [W, H, D] = [0, 1, 2].map(i => b.max[i] - b.min[i] + 1);
  const v: Volume = {
    meta: { name, mc: "1.21.1", dataVersion: DATA_VERSION_1_21_1, origin: [b.min[0] + e.worldOffset[0], b.min[1] + e.worldOffset[1], b.min[2] + e.worldOffset[2]], size: [W, H, D], scanner: { id: "voxelcraft" } },
    palette: [{ state: AIR }], idx: new Uint16Array(W * H * D),
  };
  if (withKeep) v.keep = new Uint8Array(W * H * D).fill(1);
  const cache = new Map<string, number>();
  for (const [k, id] of w.blocks) {
    const [x, y, z] = unkey(k), i = ((y - b.min[1]) * D + z - b.min[2]) * W + x - b.min[0];
    v.idx[i] = paletteId(v, w.palette[id], cache);
    if (v.keep) v.keep[i] = 0;
  }
  v.entities = ents.map(en => ({ ...en, pos: [en.pos[0] - b.min[0], en.pos[1] - b.min[1], en.pos[2] - b.min[2]] }));
  return v;
}

/** 材料清单：方块 id → 数量（双层台阶算 2 个台阶；空气不计） */
export function billOfMaterials(m: ModelData): { total: number; items: { id: string; count: number }[] } {
  const w = VoxelWorld.fromModel(m), counts = new Map<string, number>();
  for (const id of w.blocks.values()) {
    const st = parseState(w.palette[id]);
    if (st.name === "air") continue;
    let n = 1, name = st.name;
    if (st.props.type === "double" && name.endsWith("_slab")) n = 2;
    if (st.props.half === "upper" && name.endsWith("_door")) continue; // 门算一个物品
    if (st.props.part === "head" && name.endsWith("_bed")) continue;
    name = name.includes(":") ? name : `minecraft:${name}`;
    counts.set(name, (counts.get(name) ?? 0) + n);
  }
  for (const e of m.entities ?? []) { const id = e.id.includes(":") ? e.id : `minecraft:${e.id}`; counts.set(id, (counts.get(id) ?? 0) + 1); }
  const items = [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
  return { total: items.reduce((s, i) => s + i.count, 0), items };
}

/** 写出所有已注册格式 + 材料清单，返回文件名与提示 */
export function writeAll(e: ExportData, dir: string, base = "final", opts: WriteOpts = {}): { files: string[]; warnings: string[] } {
  const v = exportVolume(e, opts.name ?? e.name);
  const files: string[] = [], warnings: string[] = [];
  for (const f of FORMATS) {
    const buf = f.write(v, opts), file = `${base}${f.ext}`;
    writeFileSync(join(dir, file), buf); files.push(file);
    const w = f.check?.(buf); if (w) warnings.push(w);
  }
  const bom = billOfMaterials(e.model);
  writeFileSync(join(dir, `${base}-materials.json`), JSON.stringify({ origin: v.meta.origin, size: v.meta.size, ...bom }, null, 1));
  files.push(`${base}-materials.json`);
  return { files, warnings };
}


