// 多边形平面上的构件：围墙（walls）、环柱（ringPillars）、栏杆，以及 footprint 信息。八角塔、六角亭、圆塔都用它们。
import type { Dir } from "../core/state.js";
import { blockInfo } from "../core/blocks.js";
import { DIR_VEC, parseState } from "../core/state.js";
import type { Builder, BlockArg, PillarMeta, Rect, V2 } from "./builder.js";
import { bbox, cells, centroid, edges, nearestCell, offset, ring, ringEdges, toShape, type Footprint } from "./shape.js";

type B = Builder & {
  pillar(o: { at: V2; top: number; bottom?: number | "ground"; block?: string; size?: number; base?: string; baseHeight?: number }): PillarMeta;
  door(o: { at: [number, number, number]; facing: Dir; block?: string; hinge?: "left" | "right" }): void;
  validatorKnows(n: string): boolean;
};

export interface FootprintInfo {
  cells: V2[]; ring: V2[]; center: V2; bbox: Rect;
  edges: { a: V2; b: V2; mid: V2; out: Dir; len: number }[];
  /** 离每个顶点最近的格（柱位） */
  corners: V2[];
}

export function footprintInfo(fp: Footprint): FootprintInfo {
  const s = toShape(fp), cs = cells(s);
  return {
    cells: cs, ring: ring(s, cs), center: centroid(s), bbox: bbox(s),
    edges: edges(s).map(e => ({ a: e.a, b: e.b, mid: e.mid, out: e.out, len: Math.round(e.len * 10) / 10 })),
    corners: s.circle ? [] : s.poly.map(p => nearestCell(cs, p)),
  };
}

export interface WallsOptions {
  fp: Footprint; y: number; height: number; block: BlockArg;
  /** 顶点处的角柱（方块名，原木自动竖放） */
  corners?: string;
  /** 每条边开窗：width×height，窗台高 sill；perEdge 每边几扇（默认 1，边太短则不开） */
  windows?: { width?: number; height?: number; sill?: number; perEdge?: number; block?: string; skip?: number[]; count?: number };
  /** 门：开在第 edge 条边（edges 的下标，见 footprint()）中点，width 1 或 2 */
  door?: { edge: number; width?: 1 | 2; block?: string };
  /** 顶部一圈压顶（方块名），如石砖台阶/半砖 */
  cap?: string;
}

/** 沿多边形轮廓的围墙：边界格（4 连通闭环，斜边呈阶梯状不漏缝）逐层砌高 */
export function walls(b: B, o: WallsOptions) {
  const s = toShape(o.fp), cs = cells(s), rc = ring(s, cs), re = ringEdges(s, rc), es = edges(s);
  const top = o.y + o.height - 1;
  for (const [x, z] of rc) for (let y = o.y; y <= top; y++) b.set([x, y, z], o.block);
  if (o.cap) for (const [x, z] of rc) b.set([x, top + 1, z], o.cap);
  // 角柱
  if (o.corners && !s.circle) {
    const props = blockInfo(parseState(o.corners).name).shape === "axis" ? { axis: "y" } : undefined;
    for (const p of s.poly) { const [x, z] = nearestCell(rc, p); for (let y = o.y; y <= top; y++) b.set([x, y, z], o.corners, props); }
  }
  // 窗：每条边按 perEdge 均分，取该边上 t 落在窗宽内的边界格
  if (o.windows) {
    const w = o.windows, ww = w.width ?? 1, wh = w.height ?? 2, sill = w.sill ?? 1, per = Math.max(1, w.perEdge ?? 1);
    if (s.circle) {
      // 圆没有可用的边：按 count（默认 4，从正东起）等角度开窗，取弧长落在窗宽内的边界格
      const [cx, cz] = s.circle.center, r = s.circle.r, n = Math.max(1, w.count ?? 4), blk = w.block ?? "glass";
      for (const [x, z] of rc) {
        const a = Math.atan2(z - cz, x - cx), step = (2 * Math.PI) / n;
        const d = Math.abs(((a % step) + step + step / 2) % step - step / 2);
        if (d * r <= ww / 2 + 1e-6) for (let y = o.y + sill; y < o.y + sill + wh && y <= top; y++) b.set([x, y, z], blk);
      }
    } else es.forEach((e, k) => {
      if (w.skip?.includes(k) || o.door?.edge === k) return;
      if (e.len < ww + 2) return;
      const diag = Math.abs(e.n[0]) > 0.01 && Math.abs(e.n[1]) > 0.01;
      const blk = w.block ?? (diag ? "glass" : "glass_pane");
      for (let i = 0; i < per; i++) {
        const c = (i + 0.5) / per;
        for (const r of re) {
          if (r.edge !== k || Math.abs(r.t - c) * e.len > ww / 2 + 1e-6) continue;
          for (let y = o.y + sill; y < o.y + sill + wh && y <= top; y++) b.set([r.cell[0], y, r.cell[1]], blk);
        }
      }
    });
  }
  if (o.door) {
    const e = es[((o.door.edge % es.length) + es.length) % es.length], width = o.door.width ?? 1;
    const onEdge = re.filter(r => r.edge === es.indexOf(e)).sort((p, q) => Math.abs(p.t - 0.5) - Math.abs(q.t - 0.5));
    const picks = onEdge.slice(0, width);
    picks.sort((p, q) => p.t - q.t).forEach((r, i) => b.door({ at: [r.cell[0], o.y, r.cell[1]], facing: e.out, block: o.door!.block, hinge: i % 2 ? "right" : "left" }));
    // 第一扇门登记为正面（世界坐标），voxel_finish 按它取景
    if (!b.meta.notes.some(n => n.startsWith("front:"))) {
      const [dx, dz] = DIR_VEC[e.out], w0 = b.toWorld(0, 0, 0), w1 = b.toWorld(dx, 0, dz);
      b.meta.notes.push(`front:${w1[0] - w0[0]},${w1[2] - w0[2]}`);
    }
  }
  return { ring: rc, cells: cs, top };
}

/** 沿轮廓立柱：默认在每个顶点（圆形按 every 均布）；返回柱子（可接 tieBeams） */
export function ringPillars(b: B, o: { fp: Footprint; top: number; bottom?: number | "ground"; block?: string; every?: number; base?: string; inset?: number }): PillarMeta[] {
  const s = toShape(o.fp), cs = cells(s), rc = ring(s, cs);
  let pts: V2[];
  if (o.every && o.every > 0) {
    // 沿轮廓按弧长均布
    const per: V2[] = [], es = edges(s), total = es.reduce((a, e) => a + e.len, 0), n = Math.max(3, Math.round(total / o.every));
    for (let i = 0; i < n; i++) {
      let d = (i / n) * total;
      for (const e of es) { if (d <= e.len) { per.push([e.a[0] + ((e.b[0] - e.a[0]) * d) / e.len, e.a[1] + ((e.b[1] - e.a[1]) * d) / e.len]); break; } d -= e.len; }
    }
    pts = per;
  } else pts = s.poly;
  const c = centroid(s), inset = o.inset ?? 0;
  const seen = new Set<string>(), out: PillarMeta[] = [];
  for (const p of pts) {
    const q: V2 = inset ? [p[0] + ((c[0] - p[0]) * inset) / Math.hypot(c[0] - p[0], c[1] - p[1]), p[1] + ((c[1] - p[1]) * inset) / Math.hypot(c[0] - p[0], c[1] - p[1])] : p;
    const at = nearestCell(inset ? cs : rc, q), k = `${at[0]},${at[1]}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(b.pillar({ at, top: o.top, bottom: o.bottom, block: o.block, base: o.base }));
  }
  return out;
}

/** 沿轮廓一圈栏杆（边界格上放栅栏/墙，可加压顶），openings 处留口 */
export function ringRailing(b: B, o: { fp: Footprint; y: number; block?: string; cap?: string; openings?: V2[] }) {
  const s = toShape(o.fp), rc = ring(s, cells(s)), block = o.block ?? "spruce_fence";
  for (const [x, z] of rc) {
    if (o.openings?.some(g => g[0] === x && g[1] === z)) continue;
    b.set([x, o.y, z], block);
    if (o.cap) b.set([x, o.y + 1, z], o.cap, o.cap.endsWith("_slab") ? { type: "bottom" } : undefined);
  }
}

export interface TerraceOptions {
  /** 最上一层台面的平面（建筑落在上面），矩形或多边形 */
  fp: Footprint;
  /** 最上层台面 y */
  top: number;
  /** 每级的高度（默认 3）与外扩的台面宽度（默认 2）；最多 tiers 级（默认一直退到地面） */
  rise?: number; ledge?: number; tiers?: number;
  /** 挡土墙、台面压顶（默认墙材的半砖）、下面几级台面的面层（默认草方块；"same" = 与墙同材） */
  wall?: string; cap?: string | false; surface?: string;
  /** 每级台面外沿种一圈矮篱（树叶、杜鹃丛等），false 不要 */
  hedge?: string | false;
}
/** 台地：高台基按 rise 一级级退台到地面，每级是一道挡土墙 + 压顶 + 一圈台面（可种植），比一整块垂直高墙更有层次、更像依山而筑。返回各级的高度与格数 */
export function terrace(b: B & { foundationBase(x: number, z: number, top: number): number | null }, o: TerraceOptions) {
  const rise = Math.max(1, o.rise ?? 3), ledge = Math.max(1, o.ledge ?? 2), wall = o.wall ?? b.st.masonry;
  const fam = parseState(wall).name.replace(/_bricks$/, "_brick").replace(/_tiles$/, "_tile").replace(/s$/, "");
  const cap = o.cap === false ? null : o.cap ?? ([`${fam}_slab`, `${parseState(wall).name}_slab`].find(n => b.validatorKnows(n)) ?? "stone_brick_slab");
  const surface = o.surface === "same" ? wall : o.surface ?? "grass_block";
  const base = toShape(o.fp), maxT = o.tiers ?? 12, out: { y: number; cells: number }[] = [];
  let inner = new Set<string>();
  for (let t = 0; t <= maxT; t++) {
    const sh = t ? offset(base, t * ledge) : base, cs = cells(sh), rim = new Set(ring(sh, cs).map(c => c.join(",")));
    const y = o.top - t * rise;
    let n = 0;
    for (const [x, z] of cs) {
      const k = `${x},${z}`;
      if (inner.has(k)) continue;
      const g = b.foundationBase(x, z, y);
      if (g === null || g >= y) continue;
      const edge = rim.has(k);
      for (let yy = g + 1; yy <= y; yy++) b.set([x, yy, z], edge || t === 0 || yy < y ? wall : surface);
      if (edge && t > 0 && o.hedge) b.set([x, y + 1, z], o.hedge, /_leaves$/.test(o.hedge) ? { persistent: "true" } : undefined);
      else if (edge && cap && t > 0) b.set([x, y + 1, z], cap, { type: "bottom" });
      n++;
    }
    inner = new Set(cs.map(c => c.join(",")));
    out.push({ y, cells: n });
    if (!n && t > 0) break;
  }
  if (out.length > 1 && out[out.length - 1].cells === 0) out.pop();
  return { tiers: out };
}