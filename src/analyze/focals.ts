// 大作品的特写区域：长边超过 LARGE 格时，成品图每格只剩两三个像素，细节看不见。
// 脚本用 b.focal() 标了就用它的；没标就自动挑两处：方块最密的一块、最高处的一块。
import { unkey } from "../core/world.js";
import { blockInfo } from "../core/blocks.js";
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

// 分区细节：每个特写区（通常一区一个 focal）有多少方块、多少种方块、细节形状（楼梯/台阶/栏杆/窗格/灯…）占多少。
// 大作品容易“注意力摊薄”：每个区都只有体块，最弱的那个区要点名给建造者。
const DETAIL = new Set(["stairs", "slab", "fence", "fence_gate", "wall", "pane", "trapdoor", "door", "carpet", "cross", "lantern", "chain", "torch"]);
export interface District { name: string; blocks: number; kinds: number; detail: number; plain?: boolean }

export function districtStats(b: Builder, focals: Focal[]): District[] {
  const out: District[] = focals.map(f => ({ name: f.name, blocks: 0, kinds: 0, detail: 0 }));
  const names = focals.map(() => new Set<string>()), det = focals.map(() => 0);
  for (const [k, id] of b.world.blocks) {
    if (b.meta.terrain.has(k)) continue;
    const st = b.world.stateOf(id);
    const [x, y, z] = unkey(k);
    for (const [i, f] of focals.entries()) {
      if (x < f.min[0] || x > f.max[0] || y < f.min[1] || y > f.max[1] || z < f.min[2] || z > f.max[2]) continue;
      out[i].blocks++; names[i].add(st.name);
      if (DETAIL.has(blockInfo(st.name).shape)) det[i]++;
    }
  }
  for (const [i, d] of out.entries()) { d.kinds = names[i].size; d.detail = d.blocks ? Math.round(det[i] / d.blocks * 100) / 100 : 0; }
  // 和其余各区的中位数比：细节占比或方块种类不到 60% 就算朴素
  if (out.length >= 2) for (const d of out) {
    const rest = out.filter(o => o !== d && o.blocks);
    if (!rest.length || !d.blocks) continue;
    const med = (v: number[]) => { const s = [...v].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    if (d.detail < 0.6 * med(rest.map(o => o.detail)) || d.kinds < 0.6 * med(rest.map(o => o.kinds))) d.plain = true;
  }
  return out;
}

/** 最朴素的区：细节占比和种类相对中位数之和最低的那个（只有一个区时为空） */
export function weakestDistrict(ds: District[]): District | undefined {
  const live = ds.filter(d => d.blocks);
  if (live.length < 2) return undefined;
  const md = Math.max(...live.map(d => d.detail)) || 1, mk = Math.max(...live.map(d => d.kinds)) || 1;
  return live.reduce((w, d) => d.detail / md + d.kinds / mk < w.detail / md + w.kinds / mk ? d : w);
}
