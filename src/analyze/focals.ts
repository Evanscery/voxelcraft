// 大作品的特写区域：长边超过 LARGE 格时，成品图每格只剩两三个像素，细节看不见。
// 脚本用 b.focal() 标了就用它的；没标就自动挑两处：方块最密的一块、最高处的一块。
import { unkey } from "../core/world.js";
import type { Builder } from "../dsl/builder.js";

export const LARGE = 90;
export interface Focal { name: string; min: number[]; max: number[] }

export function focalsFor(b: Builder, building: { min: number[]; max: number[] } | null): Focal[] {
  if (b.meta.focals.length) return b.meta.focals.slice(0, 4);
  if (!building || Math.max(building.max[0] - building.min[0], building.max[2] - building.min[2]) + 1 <= LARGE) return [];
  const W = 28, cols = new Map<string, { n: number; top: number; lo: number; hi: number; x: number; z: number }>();
  for (const k of b.world.blocks.keys()) {
    if (b.meta.terrain.has(k)) continue;
    const [x, y, z] = unkey(k), gx = Math.floor((x - building.min[0]) / (W / 2)), gz = Math.floor((z - building.min[2]) / (W / 2)), key = `${gx},${gz}`;
    const c = cols.get(key) ?? { n: 0, top: -Infinity, lo: Infinity, hi: -Infinity, x: gx, z: gz };
    c.n++; c.top = Math.max(c.top, y); c.lo = Math.min(c.lo, y); c.hi = Math.max(c.hi, y);
    cols.set(key, c);
  }
  // 以半窗为步长，窗口 = 2×2 个半窗
  const win = (gx: number, gz: number) => { let n = 0, top = -Infinity, lo = Infinity, hi = -Infinity; for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const c = cols.get(`${gx + dx},${gz + dz}`); if (c) { n += c.n; top = Math.max(top, c.top); lo = Math.min(lo, c.lo); hi = Math.max(hi, c.hi); } } return { n, top, lo, hi }; };
  const cands = [...cols.values()].map(c => ({ gx: c.x, gz: c.z, ...win(c.x, c.z) }));
  const box = (c: typeof cands[number], name: string): Focal => {
    const x0 = building.min[0] + c.gx * (W / 2), z0 = building.min[2] + c.gz * (W / 2);
    return { name, min: [x0, c.lo, z0], max: [x0 + W - 1, Math.min(c.hi, c.lo + W * 1.5), z0 + W - 1] };
  };
  const dense = cands.sort((a, c) => c.n - a.n)[0];
  const out = [box(dense, "最密处")];
  const tall = cands.filter(c => Math.abs(c.gx - dense.gx) > 1 || Math.abs(c.gz - dense.gz) > 1).sort((a, c) => c.top - a.top)[0];
  if (tall) out.push(box(tall, "最高处"));
  return out;
}
