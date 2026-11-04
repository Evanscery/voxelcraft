// 规模化：大场景（村落、城区、营地、园林）靠「定义一次、到处摆」来控制脚本长度——
// 成本跟脚本长度（每轮都要重读）走，不跟方块数走。prefab 把一个构件定义成可复用的模板（带种子变化），
// layout 生成落位点（网格 / 环形 / 沿路两侧 / 随机散布），focal 标出成品要给特写的区域。
import { OPPOSITE, type Dir } from "../core/state.js";
import { hash3, type Builder, type Rect, type V2, type V3 } from "./builder.js";

type B = Builder;

/** prefab 每次摆放时拿到的变化工具（同一 seed 结果固定） */
export interface PrefabVariant {
  /** 第几次摆放（从 0 起） */
  i: number; seed: number;
  /** 0..1 随机数，k 区分不同用途 */
  rand(k?: number): number;
  /** 从数组里挑一个 */
  pick<T>(arr: T[], k?: number): T;
  /** [lo, hi] 的随机整数 */
  int(lo: number, hi: number, k?: number): number;
}
export interface PlaceOptions { at: V3; facing?: Dir; rotate?: 0 | 90 | 180 | 270; mirror?: "x" | "z"; seed?: number }
export interface Prefab { name: string; place(o: PlaceOptions): unknown; placeAll(spots: Spot[], extra?: Partial<PlaceOptions>): number; count: number }

/** 模板的正面朝南（+z）；facing 换算成绕 y 的旋转 */
const ROT: Record<Dir, 0 | 90 | 180 | 270> = { south: 0, west: 90, north: 180, east: 270 };

/**
 * 定义可复用构件：fn(b, v) 在局部坐标里建一个（原点在落位点，正面朝南），v 提供按种子变化的随机数。
 * 返回的 place({at, facing}) 把它摆到某处并转向，placeAll(layout(...)) 一次摆完。
 */
export function prefab(b: B, name: string, fn: (b: B, v: PrefabVariant) => unknown): Prefab {
  const p: Prefab = {
    name, count: 0,
    place(o) {
      const i = p.count++, seed = o.seed ?? i * 7919 + name.length * 131;
      let n = 0;
      const v: PrefabVariant = {
        i, seed,
        rand: (k = n++) => hash3(seed, k, 911, 17),
        pick: (arr, k) => arr[Math.floor(v.rand(k) * arr.length) % arr.length],
        int: (lo, hi, k) => lo + Math.floor(v.rand(k) * (hi - lo + 1)),
      };
      let out: unknown;
      b.with({ offset: o.at, rotate: o.rotate ?? (o.facing ? ROT[o.facing] : 0), mirror: o.mirror }, () => { out = fn(b, v); });
      const m = b.meta as any;
      m.prefabs ??= {};
      m.prefabs[name] = (m.prefabs[name] ?? 0) + 1;
      return out;
    },
    placeAll(spots, extra = {}) {
      for (const s of spots) p.place({ ...extra, at: [s.x, s.y, s.z], facing: s.facing });
      return spots.length;
    },
  };
  return p;
}

/**
 * 几种 prefab 轮流摆：按权重排成一个固定的循环（同一 seed 结果固定，相邻尽量不同），
 * 返回的对象和单个 prefab 一样用 place / placeAll。
 */
export function variants(b: B, list: Prefab[], o: { weights?: number[]; seed?: number } = {}): Prefab {
  if (!list.length) throw new Error("variants 需要至少一个 prefab");
  const w = list.map((_, i) => Math.max(0, Math.round(o.weights?.[i] ?? 1)));
  const bag: number[] = [];
  w.forEach((n, i) => { for (let k = 0; k < n; k++) bag.push(i); });
  if (!bag.length) throw new Error("variants 的 weights 全为 0");
  const seed = o.seed ?? 4099;
  // 固定种子洗牌，再把相邻重复的往后换
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(hash3(seed, i, 271, 3) * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  for (let i = 1; i < bag.length; i++) if (bag[i] === bag[i - 1]) { const j = bag.findIndex((x, k) => k > i && x !== bag[i - 1] && (k + 1 >= bag.length || bag[k + 1] !== bag[i - 1])); if (j > 0) [bag[i], bag[j]] = [bag[j], bag[i]]; }
  const g: Prefab = {
    name: list.map(p => p.name).join("|"), count: 0,
    place(po) { const p = list[bag[g.count++ % bag.length]]; return p.place(po); },
    placeAll(spots, extra = {}) {
      for (const s of spots) g.place({ ...extra, at: [s.x, s.y, s.z], facing: s.facing });
      return spots.length;
    },
  };
  return g;
}

export interface Spot { x: number; y: number; z: number; facing: Dir; i: number }
export interface LayoutOptions {
  /** 网格：rect 内每 every:[dx,dz] 一个点，jitter 随机偏移格数 */
  grid?: { rect: Rect; every: V2 | number; jitter?: number; facing?: Dir };
  /** 环形：绕 center 半径 r 均布 count 个，面朝外（inward:true 面朝内） */
  ring?: { center: V2; r: number; count: number; inward?: boolean; phase?: number };
  /** 沿路：折线 path 两侧（或一侧）每 every 格一个，离路中心 offset 格，面朝路 */
  path?: { points: V2[]; every: number; offset: number; side?: "both" | "left" | "right"; skipEnds?: number };
  /** 散布：rect 内 count 个，彼此至少 minDist（泊松盘式），面朝 facing 或朝 toward 点 */
  scatter?: { rect: Rect; count: number; minDist: number; facing?: Dir; toward?: V2 };
  /** 避开这些矩形（含 margin） */
  avoid?: Rect[]; margin?: number;
  /** y 的取法：数字 = 固定高度；"ground"（默认）= 场地或已建地面高度 + 1 */
  y?: number | "ground";
  seed?: number;
}

/** 生成落位点 [{x, y, z, facing, i}]，交给 prefab.placeAll 或自己循环 */
export function layout(b: B, o: LayoutOptions): Spot[] {
  const seed = o.seed ?? 0, pts: { x: number; z: number; facing: Dir }[] = [];
  const r = (i: number, k: number) => hash3(i, seed, k, 4049);
  if (o.grid) {
    const g = o.grid, [[x1, z1], [x2, z2]] = norm(g.rect), [dx, dz] = typeof g.every === "number" ? [g.every, g.every] : g.every;
    let i = 0;
    for (let x = x1; x <= x2; x += dx) for (let z = z1; z <= z2; z += dz, i++) {
      const j = g.jitter ?? 0;
      pts.push({ x: Math.round(x + (r(i, 1) * 2 - 1) * j), z: Math.round(z + (r(i, 2) * 2 - 1) * j), facing: g.facing ?? "south" });
    }
  }
  if (o.ring) {
    const g = o.ring;
    for (let i = 0; i < g.count; i++) {
      const a = ((g.phase ?? 0) * Math.PI) / 180 + (i * 2 * Math.PI) / g.count, dx = Math.cos(a), dz = Math.sin(a);
      const out = dirOf(dx, dz);
      pts.push({ x: Math.round(g.center[0] + dx * g.r), z: Math.round(g.center[1] + dz * g.r), facing: g.inward ? OPPOSITE[out] : out });
    }
  }
  if (o.path) {
    // 沿整条折线按弧长每 every 格取点（跨折点连续计数），两端各留 skipEnds
    const g = o.path, sides = g.side === "left" ? [-1] : g.side === "right" ? [1] : [-1, 1];
    const segs = g.points.slice(1).map((q, k) => { const p0 = g.points[k], len = Math.hypot(q[0] - p0[0], q[1] - p0[1]); return { p0, q, len }; }).filter(sg => sg.len > 0);
    const total = segs.reduce((acc, sg) => acc + sg.len, 0), skip = g.skipEnds ?? Math.floor(g.every / 2);
    for (let t = skip; t <= total - skip + 1e-9; t += g.every) {
      let rem = t, sg = segs[0];
      for (const x of segs) { sg = x; if (rem <= x.len) break; rem -= x.len; }
      const ux = (sg.q[0] - sg.p0[0]) / sg.len, uz = (sg.q[1] - sg.p0[1]) / sg.len, cx = sg.p0[0] + ux * Math.min(rem, sg.len), cz = sg.p0[1] + uz * Math.min(rem, sg.len);
      for (const s of sides) {
        // 右侧 = 前进方向顺时针 90°（+x 东、+z 南）：(−uz, ux)
        const nx = -uz * s, nz = ux * s;
        pts.push({ x: Math.round(cx + nx * g.offset), z: Math.round(cz + nz * g.offset), facing: dirOf(-nx, -nz) });
      }
    }
  }
  if (o.scatter) {
    const g = o.scatter, [[x1, z1], [x2, z2]] = norm(g.rect), got: { x: number; z: number; facing: Dir }[] = [];
    for (let i = 0; i < g.count * 40 && got.length < g.count; i++) {
      const x = Math.round(x1 + r(i, 3) * (x2 - x1)), z = Math.round(z1 + r(i, 4) * (z2 - z1));
      if (got.some(p => Math.hypot(p.x - x, p.z - z) < g.minDist)) continue;
      const facing = g.toward ? dirOf(g.toward[0] - x, g.toward[1] - z) : g.facing ?? (["north", "east", "south", "west"] as Dir[])[Math.floor(r(i, 5) * 4)];
      got.push({ x, z, facing });
    }
    pts.push(...got);
  }
  const m = o.margin ?? 2;
  const ok = (p: { x: number; z: number }) => !o.avoid?.some(rc => { const [[a, c], [bb, d]] = norm(rc); return p.x >= a - m && p.x <= bb + m && p.z >= c - m && p.z <= d + m; });
  return pts.filter(ok).map((p, i) => {
    let y: number;
    if (typeof o.y === "number") y = o.y;
    else { const g = (b as any).site ? (b as any).siteY(p.x, p.z) : b.groundY(p.x, p.z); y = (g ?? 0) + 1; }
    return { x: p.x, y, z: p.z, facing: p.facing, i };
  });
}

/** 标出要给特写的区域（成品与评论员会额外出这些区域的近景）。box 为 [min, max] 或中心点 + 半径 */
export function focal(b: B, name: string, box: [V3, V3] | { at: V3; r?: number }) {
  const [a, c] = Array.isArray(box) ? box : [[box.at[0] - (box.r ?? 10), box.at[1] - (box.r ?? 10), box.at[2] - (box.r ?? 10)] as V3, [box.at[0] + (box.r ?? 10), box.at[1] + (box.r ?? 10), box.at[2] + (box.r ?? 10)] as V3];
  const p = b.toWorld(a[0], a[1], a[2]), q = b.toWorld(c[0], c[1], c[2]);
  const f = { name, min: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], max: [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])] };
  b.meta.focals.push(f);
  return f;
}

/** 最接近 (dx, dz) 的正方向 */
const dirOf = (dx: number, dz: number): Dir => Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? "east" : "west") : dz >= 0 ? "south" : "north";
function norm(r: Rect): Rect { const [[a, b], [c, d]] = r; return [[Math.min(a, c), Math.min(b, d)], [Math.max(a, c), Math.max(b, d)]]; }
