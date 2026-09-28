// 地形融合指标：与原始场地对比，统计挖填方、地形改动面积、被砍成半截的树、建筑占地。
import { parseState } from "../core/state.js";
import { unkey, VoxelWorld } from "../core/world.js";
import type { Dsl } from "../dsl/index.js";
import { currentGround } from "../site/ops.js";
import { isLeaf, isLog, segmentTrees } from "../site/trees.js";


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
  // 原始树木：按树干分割（树冠连片也能分开），逐棵检查还剩多少
  const orig = VoxelWorld.fromModel(s.data.model);
  const veg = new Map<number, string>();
  for (const [k, id] of orig.blocks) { const n = parseState(orig.palette[id]).name; if (isLog(n) || isLeaf(n)) veg.set(k, orig.palette[id]); }
  const vegNames = new Map([...veg].map(([k, st]) => [k, parseState(st).name]));
  const alive = (k: number) => { const id = b.world.blocks.get(k); return id !== undefined && b.meta.terrain.has(k) && b.world.palette[id] === veg.get(k); };
  let original = 0, removedWhole = 0, partial = 0;
  const samples: number[][] = [];
  for (const t of segmentTrees(vegNames)) {
    if (t.logs.length + t.leaves.length < 4) continue;
    original++;
    const logsLeft = t.logs.filter(alive).length, leavesLeft = t.leaves.filter(alive).length;
    const leafLoss = t.leaves.length - leavesLeft;
    // 整棵清除：原木全没了，树叶也基本没了
    if (logsLeft === 0 && leavesLeft <= t.leaves.length * 0.1) removedWhole++;
    // 半截树：树干被截断、树干没了但树冠悬在空中、或树冠被切掉一块（≥6 块且 ≥15%）
    else if (logsLeft < t.logs.length || leafLoss >= Math.max(6, t.leaves.length * 0.15)) { partial++; if (samples.length < 5) samples.push(t.base); }
  }
  const footprint = cols.size;
  return {
    cut, fill, maxCut, maxFill, changedColumns: changed, changedPct: Math.round((changed / (W * D)) * 1000) / 10,
    footprint, earthworkPerFootprint: footprint ? Math.round(((cut + fill) / footprint) * 10) / 10 : 0,
    trees: { original, removedWhole, partial, partialSamples: samples },
    ops: s.ops,
  };
}

/** 逐列的地面高差（新 − 原，限幅 ±127）与建筑占地，base64 存进 build.json，给报告画挖填热力图（不返回给 AI） */
export function siteGrid(b: Dsl): { W: number; D: number; delta: string; foot: string } | undefined {
  const s = b.site;
  if (!s) return undefined;
  const { W, D } = s, delta = new Int8Array(W * D), foot = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const g0 = s.data.ground[z * W + x], g1 = currentGround(b, x, z) ?? g0;
    delta[z * W + x] = Math.max(-127, Math.min(127, g1 - g0));
  }
  for (const k of b.world.blocks.keys()) {
    if (b.meta.terrain.has(k)) continue;
    const [x, , z] = unkey(k);
    if (x >= 0 && z >= 0 && x < W && z < D) foot[z * W + x] = 1;
  }
  return { W, D, delta: Buffer.from(delta.buffer).toString("base64"), foot: Buffer.from(foot).toString("base64") };
}
