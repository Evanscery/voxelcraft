// 平面形状（footprint）：矩形、任意多边形、正多边形（八角塔、六角亭）、圆。
// 连续坐标约定：格 (x,z) 的中心在 (x,z)；矩形 [[x1,z1],[x2,z2]] 覆盖 x1..x2 各格，轮廓在 x1-0.5 … x2+0.5。
import type { Rect, V2 } from "./builder.js";
import { vecToDir, type Dir } from "../core/state.js";

export type Footprint =
  | Rect
  | { rect: Rect }
  | { poly: V2[] }
  | { regular: { center: V2; r: number; sides: number; rot?: number } }
  | { circle: { center: V2; r: number } };

export interface Shape {
  /** 轮廓多边形（逆时针，俯视 +x 东 +z 南）；圆用 64 边形近似 */
  poly: V2[];
  circle?: { center: V2; r: number };
  /** 是否凸（正多边形/矩形/圆为凸，偏移用斜接） */
  convex: boolean;
}

const EPS = 1e-6;
const isRect = (f: any): f is Rect => Array.isArray(f) && f.length === 2 && Array.isArray(f[0]) && typeof f[0][0] === "number" && Array.isArray(f[1]);

export function isFootprint(f: unknown): boolean {
  return isRect(f) || (!!f && typeof f === "object" && ("rect" in (f as any) || "poly" in (f as any) || "regular" in (f as any) || "circle" in (f as any)));
}

/** 正多边形顶点：r 为外接圆半径。默认朝向让一条边正对南北（八角形四条边轴对齐，六角形南北两条边水平） */
export function regularPoly(center: V2, r: number, sides: number, rot?: number): V2[] {
  const n = Math.max(3, Math.round(sides));
  const a0 = rot !== undefined ? (rot * Math.PI) / 180 : n % 4 === 0 ? Math.PI / n : n % 2 === 0 ? 0 : -Math.PI / 2;
  return Array.from({ length: n }, (_, k) => {
    const a = a0 + (2 * Math.PI * k) / n;
    return [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)] as V2;
  });
}

export function toShape(f: Footprint): Shape {
  if (isRect(f) || "rect" in (f as any)) {
    const r = isRect(f) ? f : (f as { rect: Rect }).rect;
    const x1 = Math.min(r[0][0], r[1][0]) - 0.5, x2 = Math.max(r[0][0], r[1][0]) + 0.5, z1 = Math.min(r[0][1], r[1][1]) - 0.5, z2 = Math.max(r[0][1], r[1][1]) + 0.5;
    return { poly: [[x1, z1], [x2, z1], [x2, z2], [x1, z2]], convex: true };
  }
  if ("regular" in f) { const g = f.regular; return { poly: regularPoly(g.center, g.r, g.sides, g.rot), convex: true }; }
  if ("circle" in f) { const c = f.circle; return { poly: regularPoly(c.center, c.r + 0.3, 64, 0), circle: { center: c.center, r: c.r }, convex: true }; }
  const poly = (f as { poly: V2[] }).poly.map(p => [p[0], p[1]] as V2);
  if (area(poly) < 0) poly.reverse();
  return { poly, convex: isConvex(poly) };
}

/** 有向面积（> 0 为本文件约定的「逆时针」：x→东、z→南 下的顺序） */
export function area(p: V2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
function isConvex(p: V2[]): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < EPS) continue;
    if (sign && Math.sign(cr) !== sign) return false;
    sign = Math.sign(cr);
  }
  return true;
}

/** 边：线段 + 外法线（单位向量） */
export function edges(s: Shape): { a: V2; b: V2; n: V2; len: number; mid: V2; out: Dir }[] {
  return s.poly.map((a, i) => {
    const b = s.poly[(i + 1) % s.poly.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    // 面积 > 0 的顶点顺序下，外法线为 (dz, -dx)
    const n: V2 = [dz / len, -dx / len];
    return { a, b, n, len, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as V2, out: vecToDir(n[0], n[1]) };
  });
}

function segDist(p: V2, a: V2, b: V2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

/** 点是否在形状内（边界上算内） */
export function inside(s: Shape, x: number, z: number): boolean {
  if (s.circle) return Math.hypot(x - s.circle.center[0], z - s.circle.center[1]) <= s.circle.r + 0.3;
  const p = s.poly;
  if (s.convex) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < -EPS) return false;
    }
    return true;
  }
  let inn = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (segDist([x, z], p[j], p[i]) < EPS) return true;
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inn = !inn;
  }
  return inn;
}

/** 到轮廓的距离（形状内为正） */
export function boundaryDist(s: Shape, x: number, z: number): number {
  if (s.circle) return s.circle.r + 0.5 - Math.hypot(x - s.circle.center[0], z - s.circle.center[1]);
  let d = Infinity;
  for (let i = 0; i < s.poly.length; i++) d = Math.min(d, segDist([x, z], s.poly[i], s.poly[(i + 1) % s.poly.length]));
  return inside(s, x, z) ? d : -d;
}

export function bbox(s: Shape): Rect {
  if (s.circle) { const { center: c, r } = s.circle, k = Math.ceil(r + 0.3); return [[Math.round(c[0] - k), Math.round(c[1] - k)], [Math.round(c[0] + k), Math.round(c[1] + k)]]; }
  const xs = s.poly.map(p => p[0]), zs = s.poly.map(p => p[1]);
  return [[Math.floor(Math.min(...xs) + 0.5 - EPS), Math.floor(Math.min(...zs) + 0.5 - EPS)], [Math.ceil(Math.max(...xs) - 0.5 + EPS), Math.ceil(Math.max(...zs) - 0.5 + EPS)]];
}

/** 形状覆盖的格（格心在形状内） */
export function cells(s: Shape): V2[] {
  const [[x1, z1], [x2, z2]] = bbox(s), out: V2[] = [];
  for (let z = z1; z <= z2; z++) for (let x = x1; x <= x2; x++) if (inside(s, x, z)) out.push([x, z]);
  return out;
}

/** 边界格：有 4 邻格在形状外的格（4 连通的闭环，斜边呈阶梯状，不漏缝） */
export function ring(s: Shape, cs = cells(s)): V2[] {
  const set = new Set(cs.map(c => `${c[0]},${c[1]}`));
  return cs.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !set.has(`${x + dx},${z + dz}`)));
}

/** 向外偏移 d 格（凸形斜接；圆加半径） */
export function offset(s: Shape, d: number): Shape {
  if (d === 0) return s;
  if (s.circle) return { ...s, circle: { center: s.circle.center, r: s.circle.r + d }, poly: regularPoly(s.circle.center, s.circle.r + d + 0.3, 64, 0) };
  const es = edges(s), n = es.length;
  const poly = es.map((e, i) => {
    const p = es[(i - 1 + n) % n];
    // 前一条边与本边各外移 d 后的交点
    const a1: V2 = [p.a[0] + p.n[0] * d, p.a[1] + p.n[1] * d], d1: V2 = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
    const a2: V2 = [e.a[0] + e.n[0] * d, e.a[1] + e.n[1] * d], d2: V2 = [e.b[0] - e.a[0], e.b[1] - e.a[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < EPS) return a2;
    const t = ((a2[0] - a1[0]) * d2[1] - (a2[1] - a1[1]) * d2[0]) / den;
    return [a1[0] + d1[0] * t, a1[1] + d1[1] * t] as V2;
  });
  return { poly, convex: s.convex };
}

/** 形状中心（顶点平均；圆为圆心） */
export function centroid(s: Shape): V2 {
  if (s.circle) return s.circle.center;
  return [s.poly.reduce((a, p) => a + p[0], 0) / s.poly.length, s.poly.reduce((a, p) => a + p[1], 0) / s.poly.length];
}

/** 离某点最近的形状内的格 */
export function nearestCell(cs: V2[], p: V2): V2 {
  let best = cs[0], bd = Infinity;
  for (const c of cs) { const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bd - EPS) { bd = d; best = c; } }
  return best;
}

/** 每个边界格归属的边（最近的边）及其朝外方向 */
export function ringEdges(s: Shape, rc: V2[]): { cell: V2; edge: number; out: Dir; t: number }[] {
  const es = edges(s);
  return rc.map(c => {
    let k = 0, bd = Infinity;
    es.forEach((e, i) => { const d = segDist(c, e.a, e.b); if (d < bd - EPS) { bd = d; k = i; } });
    const e = es[k], t = ((c[0] - e.a[0]) * (e.b[0] - e.a[0]) + (c[1] - e.a[1]) * (e.b[1] - e.a[1])) / (e.len * e.len);
    return { cell: c, edge: k, out: e.out, t };
  });
}
