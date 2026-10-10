// 构建后的自动检查：悬空块、柱子落地、尺寸、对称性、材质统计。
import { blockInfo } from "../core/blocks.js";
import { parseState } from "../core/state.js";
import { key, unkey } from "../core/world.js";
import type { Builder, V3 } from "../dsl/builder.js";
import { interior, type InteriorReport } from "./interior.js";
import { fluidCheck, type FluidReport } from "./fluids.js";

export interface Analysis {
  blockCount: number;
  terrainCount: number;
  bounds: { min: V3; max: V3; size: V3 } | null;
  /** 不含地形与树的建筑本体包围盒 */
  building: { min: V3; max: V3; size: V3; meters: string } | null;
  paletteTop: [string, number][];
  floating: { blocks: number; groups: { size: number; min: V3; max: V3 }[] };
  pillars: { count: number; ungrounded: number; samples: V3[]; length?: { min: number; max: number; mean: number; distinct: number } };
  symmetry: { x: number; z: number };
  /** floorplan 登记的房间：面积、能否从外面走进去 */
  interior?: InteriorReport;
  /** 建造的液体：外溢出口、挖开后场地水灌入（见 fluids.ts） */
  fluids?: FluidReport;
}

export function analyze(b: Builder): Analysis {
  const w = b.world;
  const bounds = w.bounds();
  const counts = new Map<string, number>();
  let bmin: V3 | null = null, bmax: V3 | null = null;
  for (const [k, id] of w.blocks) {
    const name = w.stateOf(id).name;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (b.meta.terrain.has(k)) continue;
    const p = unkey(k);
    if (!bmin) { bmin = [...p]; bmax = [...p]; }
    for (let i = 0; i < 3; i++) { bmin[i] = Math.min(bmin[i], p[i]); bmax![i] = Math.max(bmax![i], p[i]); }
  }
  const size = (a: V3, c: V3): V3 => [c[0] - a[0] + 1, c[1] - a[1] + 1, c[2] - a[2] + 1];

  // 悬空：从最低层出发做 6 邻域连通，未到达的即悬空
  const floating = { blocks: 0, groups: [] as { size: number; min: V3; max: V3 }[] };
  if (bounds) {
    const seen = new Set<number>(), queue: number[] = [];
    // 液体不需要支撑（水源方块可以悬在空中），也不传递支撑
    const fluid = new Set<number>();
    for (const [k, id] of w.blocks) { const st = w.stateOf(id); if (st.name === "water" || st.name === "lava" || st.name === "bubble_column") { fluid.add(k); seen.add(k); } else if (st.name === "lily_pad") seen.add(k); }
    for (const k of w.blocks.keys()) if (unkey(k)[1] === bounds.min[1]) { seen.add(k); queue.push(k); }
    // 预载的场地方块（真实地形）本身就是支撑：场地边缘被裁掉树干的树冠等不算悬空
    for (const k of b.meta.anchors) if (!seen.has(k) && w.blocks.has(k) && b.meta.terrain.has(k)) { seen.add(k); queue.push(k); }
    const N: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const flood = (start: number[], mark: Set<number>) => {
      for (let i = 0; i < start.length; i++) {
        const [x, y, z] = unkey(start[i]);
        for (const [dx, dy, dz] of N) {
          const nk = key(x + dx, y + dy, z + dz);
          if (!mark.has(nk) && w.blocks.has(nk) && !fluid.has(nk)) { mark.add(nk); start.push(nk); }
        }
      }
      return start;
    };
    flood(queue, seen);
    // 浮在水上的船、悬浮的飞行器（aloft 组）：每组只认它最大的连通块为有支撑，与主体断开的碎块仍算悬空
    const groups = new Map<number, number[]>();
    for (const [k, g] of b.meta.afloat) if (!seen.has(k) && w.blocks.has(k)) { const l = groups.get(g); if (l) l.push(k); else groups.set(g, [k]); }
    for (const ks of groups.values()) {
      const mine = new Set(ks), tmp = new Set<number>(seen);
      let best: number[] = [], bestN = 0;
      for (const k of ks) {
        if (tmp.has(k)) continue;
        tmp.add(k);
        const comp = flood([k], tmp), n = comp.reduce((a, c) => a + (mine.has(c) ? 1 : 0), 0);
        if (n > bestN) { best = comp; bestN = n; }
      }
      for (const c of best) seen.add(c);
    }
    for (const k of w.blocks.keys()) {
      if (seen.has(k)) continue;
      seen.add(k);
      const comp = flood([k], seen);
      floating.blocks += comp.length;
      const pts = comp.map(unkey);
      const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
      for (const p of pts) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); }
      floating.groups.push({ size: comp.length, min: mn, max: mx });
    }
    floating.groups.sort((a, c) => c.size - a.size);
    floating.groups = floating.groups.slice(0, 6);
  }

  // 柱子是否落地：柱脚下方必须有实体方块
  const ung: V3[] = [];
  for (const p of b.meta.pillars) {
    for (let i = 0; i < p.size; i++) for (let j = 0; j < p.size; j++) {
      const below = w.get(p.x + i, p.bottom - 1, p.z + j);
      if (!below || blockInfo(below.name).shape === "leaves") { ung.push([p.x + i, p.bottom, p.z + j]); }
    }
  }

  // 对称性（只看建筑本体）：镜像位置方块名相同的比例
  const sym = (axis: 0 | 2) => {
    if (!bmin || !bmax) return 1;
    let same = 0, total = 0;
    for (const [k, id] of w.blocks) {
      if (b.meta.terrain.has(k)) continue;
      const p = unkey(k); total++;
      const q: V3 = [...p]; q[axis] = bmin[axis] + bmax[axis] - p[axis];
      const o = w.get(q[0], q[1], q[2]);
      if (o && o.name === w.stateOf(id).name) same++;
    }
    return total ? Math.round((same / total) * 100) / 100 : 1;
  };

  return {
    blockCount: w.size,
    terrainCount: b.meta.terrain.size,
    bounds: bounds ? { ...bounds, size: size(bounds.min, bounds.max) } : null,
    building: bmin && bmax ? { min: bmin, max: bmax, size: size(bmin, bmax), meters: size(bmin, bmax).map(v => `${(v * 0.5).toFixed(1)}m`).join(" × ") + "（按 1 格=0.5m）" } : null,
    paletteTop: [...counts.entries()].sort((a, c) => c[1] - a[1]).slice(0, 12),
    floating,
    pillars: { count: b.meta.pillars.length, ungrounded: ung.length, samples: ung.slice(0, 5), length: lengthStats(b.meta.pillars.map(p => p.top - p.bottom + 1)) },
    symmetry: { x: sym(0), z: sym(2) },
    interior: interior(b),
    fluids: fluidCheck(b),
  };
}

export function isStructural(name: string) { return blockInfo(parseState(name).name).shape !== "air"; }

/** 柱长分布：坡地上的柱子应当长短不一，distinct 很小说明地形与柱网没有形成高差 */
function lengthStats(ls: number[]) {
  if (!ls.length) return undefined;
  return { min: Math.min(...ls), max: Math.max(...ls), mean: Math.round(ls.reduce((a, c) => a + c, 0) / ls.length), distinct: new Set(ls).size };
}
