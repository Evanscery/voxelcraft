// 地形融合指标：与原始场地对比，统计挖填方、地形改动面积、被砍成半截的树、建筑占地。
import { parseState } from "../core/state.js";
import { key, unkey, VoxelWorld } from "../core/world.js";
import type { Dsl } from "../dsl/index.js";
import { currentGround } from "../site/ops.js";

const isVeg = (n: string) => /(_log|_wood|_leaves)$/.test(n);

export interface SiteMetrics {
  cut: number; fill: number; maxCut: number; maxFill: number;
  /** 地面高度有改动的列数、占场地比例 */
  changedColumns: number; changedPct: number;
  /** 建筑占地（有非地形方块的列） */
  footprint: number;
  /** (挖+填) / 占地：>3 说明大挖大填，没有顺应地形 */
  earthworkPerFootprint: number;
  trees: { original: number; removedWhole: number; partial: number; partialSamples: number[][] };
  ops: { op: string; cut: number; fill: number; trees?: number }[];
}

export function siteMetrics(b: Dsl): SiteMetrics | undefined {
  const s = b.site;
  if (!s) return undefined;
  const { W, D } = s;
  let cut = 0, fill = 0, maxCut = 0, maxFill = 0, changed = 0;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const g0 = s.data.ground[z * W + x], g1 = currentGround(b, x, z) ?? g0;
    if (g1 < g0) { cut += g0 - g1; maxCut = Math.max(maxCut, g0 - g1); }
    if (g1 > g0) { fill += g1 - g0; maxFill = Math.max(maxFill, g1 - g0); }
    if (g1 !== g0) changed++;
  }
  // 建筑占地
  const cols = new Set<number>();
  for (const k of b.world.blocks.keys()) if (!b.meta.terrain.has(k)) { const [x, , z] = unkey(k); cols.add(x * 65536 + z); }
  // 原始树木：原木 + 树叶按 26 邻域连通成团，每团算一棵（或一丛）树
  const orig = VoxelWorld.fromModel(s.data.model);
  const veg = new Map<number, string>();
  for (const [k, id] of orig.blocks) { const st = orig.palette[id]; if (isVeg(parseState(st).name)) veg.set(k, st); }
  const seen = new Set<number>();
  let original = 0, removedWhole = 0, partial = 0;
  const samples: number[][] = [];
  for (const start of veg.keys()) {
    if (seen.has(start)) continue;
    const comp: number[] = [start]; seen.add(start);
    let hasLog = false;
    for (let i = 0; i < comp.length; i++) {
      const [x, y, z] = unkey(comp[i]);
      if (/_log|_wood/.test(veg.get(comp[i])!)) hasLog = true;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const k = key(x + dx, y + dy, z + dz);
        if (veg.has(k) && !seen.has(k)) { seen.add(k); comp.push(k); }
      }
    }
    if (!hasLog || comp.length < 4) continue;
    original++;
    let left = 0;
    for (const k of comp) { const id = b.world.blocks.get(k); if (id !== undefined && b.meta.terrain.has(k) && b.world.palette[id] === veg.get(k)) left++; }
    if (left === 0) removedWhole++;
    // 剩下 10%–95%：被建筑或挖方切成了半截
    else if (left < comp.length * 0.95 && left > comp.length * 0.1) { partial++; if (samples.length < 5) samples.push(unkey(comp[0])); }
  }
  const footprint = cols.size;
  return {
    cut, fill, maxCut, maxFill, changedColumns: changed, changedPct: Math.round((changed / (W * D)) * 1000) / 10,
    footprint, earthworkPerFootprint: footprint ? Math.round(((cut + fill) / footprint) * 10) / 10 : 0,
    trees: { original, removedWhole, partial, partialSamples: samples },
    ops: s.ops,
  };
}
