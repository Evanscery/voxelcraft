// 水景与液体：水池、溪流（自动跌水）、护城河、喷泉、井、码头栈桥、船。
// 规则：液体格四周与下方必须是实心方块或液体，否则进游戏会外溢（analyze 的 fluid_leak 会报出口）；
// 这里的 op 都自带池壁/池底/河岸，并把悬空处向下补到实地。
import { blockInfo } from "../core/blocks.js";
import { parseState } from "../core/state.js";
import { isGround, type BlockArg, type Builder, type PillarMeta, type Rect, type V2, type V3 } from "./builder.js";
import { cells, offset, toShape, type Footprint } from "./shape.js";

type B = Builder & {
  pillar(o: { at: V2; top: number; bottom?: number | "ground"; block?: string; size?: number }): PillarMeta;
  roof(o: any): any;
};
type Fluid = "water" | "lava";
const K = (x: number, z: number) => `${x},${z}`;
const N4: V2[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8: V2[] = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** 只覆盖空格或地形格（不破坏已经建好的构件） */
function soft(b: B, p: V3, block: BlockArg) { if (b.isEmpty(p) || b.isTerrainAt(p)) b.set(p, block); }
/** 从 y 往下补到实地（最多 depth 格），避免池底、河岸悬空 */
function underpin(b: B, x: number, y: number, z: number, block: BlockArg, depth = 32) {
  for (let yy = y, n = 0; n < depth && yy >= b.minY - 1; yy--, n++) {
    const s = b.get([x, yy, z]);
    if (s && (!b.isTerrainAt([x, yy, z]) || isGround(parseState(s).name))) break;
    b.set([x, yy, z], block);
  }
}
/** 清掉地面以上的地形（草、花、土），直到 y 以上没有地形 */
function clearAbove(b: B, x: number, y: number, z: number) {
  const g = b.groundY(x, z) ?? y;
  for (let yy = y + 1; yy <= g + 2; yy++) if (b.isTerrainAt([x, yy, z])) b.set([x, yy, z], null);
}

interface BasinOpts { y: number | Map<string, number>; depth: number; lining: BlockArg; floor: BlockArg; rim?: BlockArg | false; fluid: Fluid; ring8?: boolean }
/** 通用水槽：cells 内注液体（水面 y，深 depth），外圈砌池壁，下面铺池底并补到实地 */
function basin(b: B, cs: V2[], o: BasinOpts) {
  const set = new Set(cs.map(([x, z]) => K(x, z)));
  const yOf = (x: number, z: number) => (typeof o.y === "number" ? o.y : o.y.get(K(x, z))!);
  for (const [x, z] of cs) {
    const y = yOf(x, z);
    clearAbove(b, x, y, z);
    for (let yy = y - o.depth + 1; yy <= y; yy++) b.set([x, yy, z], o.fluid);
    b.set([x, y - o.depth, z], o.floor);
    underpin(b, x, y - o.depth - 1, z, o.floor);
  }
  const border = new Map<string, number>();
  for (const [x, z] of cs) for (const [dx, dz] of o.ring8 === false ? N4 : N8) {
    const k = K(x + dx, z + dz);
    if (set.has(k)) continue;
    border.set(k, Math.max(border.get(k) ?? -Infinity, yOf(x, z)));
  }
  for (const [k, y] of border) {
    const [x, z] = k.split(",").map(Number);
    let lo = Infinity;
    for (const [dx, dz] of N8) if (set.has(K(x + dx, z + dz))) lo = Math.min(lo, yOf(x + dx, z + dz) - o.depth);
    for (let yy = lo; yy <= y; yy++) soft(b, [x, yy, z], o.lining);
    underpin(b, x, lo - 1, z, o.lining);
    if (o.rim) soft(b, [x, y + 1, z], o.rim);
  }
  return { border: [...border.keys()].map(k => k.split(",").map(Number) as V2) };
}

const defaultY = (b: B, cs: V2[]) => Math.min(...cs.map(([x, z]) => b.groundY(x, z) ?? 0));

export interface PoolOptions {
  fp: Footprint;
  /** 水面 y；默认取平面内最低的地面（水面与最低处地面齐平） */
  y?: number; depth?: number;
  /** 池壁 / 池底 / 压顶（压顶在水面上一格，false 不要） */
  lining?: BlockArg; floor?: BlockArg; rim?: BlockArg | false;
  fluid?: Fluid;
  /** 自然池塘：泥/砂砾岸、无压顶、零星睡莲 */
  natural?: boolean;
}
export function pool(b: B, o: PoolOptions) {
  const cs = cells(toShape(o.fp)), y = o.y ?? defaultY(b, cs), depth = Math.max(1, o.depth ?? 2), fluid = o.fluid ?? "water";
  const nat = !!o.natural;
  const lining = o.lining ?? (nat ? b.mix({ mud: 3, coarse_dirt: 1, gravel: 1 }) : "stone_bricks");
  const floor = o.floor ?? (nat ? b.mix({ gravel: 2, sand: 1, clay: 1 }) : lining);
  const rim = o.rim ?? (nat ? false : lining);
  const r = basin(b, cs, { y, depth, lining, floor, rim, fluid });
  if (nat && fluid === "water") {
    const set = new Set(r.border.map(([x, z]) => K(x, z)));
    for (const [x, z] of cs) if (!N4.some(([dx, dz]) => set.has(K(x + dx, z + dz))) && b.rand(x, y, z) < 0.08) b.set([x, y + 1, z], "lily_pad");
  }
  return { cells: cs, border: r.border, y };
}

export interface MoatOptions { fp: Footprint; width?: number; gap?: number; depth?: number; y?: number; lining?: BlockArg; fluid?: Fluid; rim?: BlockArg | false }
/** 护城河：围着 fp 外 gap 格处一圈宽 width 的水道（水面统一高度） */
export function moat(b: B, o: MoatOptions) {
  const s = toShape(o.fp), gap = o.gap ?? 1, width = Math.max(1, o.width ?? 3);
  const inner = new Set(cells(offset(s, gap)).map(([x, z]) => K(x, z)));
  const cs = cells(offset(s, gap + width)).filter(([x, z]) => !inner.has(K(x, z)));
  const y = o.y ?? defaultY(b, cs), depth = Math.max(1, o.depth ?? 3), lining = o.lining ?? "stone_bricks";
  const r = basin(b, cs, { y, depth, lining, floor: lining, rim: o.rim ?? false, fluid: o.fluid ?? "water" });
  return { cells: cs, border: r.border, y };
}

export interface StreamOptions {
  /** 折线路径（从上游到下游） */
  path: V2[]; width?: number; depth?: number;
  /** 起点水面 y；默认取起点地面。水面沿程只降不升：地面变低处自动形成跌水 */
  y?: number;
  bank?: BlockArg; bed?: BlockArg; fluid?: Fluid;
}
/** 溪流 / 水渠：沿 path 挖槽注水，两岸砌石；下坡处一格一格跌落（小瀑布） */
export function stream(b: B, o: StreamOptions) {
  if (o.path.length < 2) throw new Error("stream.path 至少需要 2 个点");
  const width = Math.max(1, o.width ?? 2), depth = Math.max(1, o.depth ?? 1), half = width / 2;
  // 沿程采样（0.5 格一步），每个采样点的水面 = min(上一点水面, 该处地面)
  const samples: { p: V2; y: number }[] = [];
  let cur = o.y ?? Infinity;
  for (let i = 0; i < o.path.length - 1; i++) {
    const a = o.path[i], c = o.path[i + 1], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) * 2));
    for (let j = 0; j <= n; j++) {
      if (i > 0 && j === 0) continue;
      const p: V2 = [a[0] + ((c[0] - a[0]) * j) / n, a[1] + ((c[1] - a[1]) * j) / n];
      const g = b.groundY(Math.round(p[0]), Math.round(p[1])) ?? cur;
      cur = Math.min(cur, g);
      samples.push({ p, y: cur });
    }
  }
  const ys = new Map<string, number>(), best = new Map<string, number>();
  for (const s of samples) {
    const r = Math.ceil(half + 1);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      const x = Math.round(s.p[0]) + dx, z = Math.round(s.p[1]) + dz, d = Math.hypot(x - s.p[0], z - s.p[1]);
      if (d > half + 0.01) continue;
      const k = K(x, z);
      if (d < (best.get(k) ?? Infinity)) { best.set(k, d); ys.set(k, s.y); }
    }
  }
  // 宽度方向同一截面取最低值，避免一侧高一侧低
  const cs = [...ys.keys()].map(k => k.split(",").map(Number) as V2);
  const bank = o.bank ?? b.mix({ mossy_cobblestone: 2, cobblestone: 1, stone: 1 }), bed = o.bed ?? b.mix({ gravel: 2, sand: 1 });
  basin(b, cs, { y: ys, depth, lining: bank, floor: bed, rim: false, fluid: o.fluid ?? "water" });
  let falls = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i].y < samples[i - 1].y) falls++;
  return { cells: cs, falls, start: samples[0].y, end: samples[samples.length - 1].y };
}

export interface FountainOptions {
  center: V2; r?: number; sides?: number; tiers?: number; y?: number;
  block?: BlockArg; trim?: BlockArg; fluid?: Fluid; spout?: boolean;
}
/** 多层喷泉：底池（多边形，sides=0 为圆）+ 中柱 + 逐层缩小的承水盘 + 顶部出水 */
export function fountain(b: B, o: FountainOptions) {
  const [cx, cz] = o.center, r = Math.max(2, o.r ?? 4), sides = o.sides ?? 8, fluid = o.fluid ?? "water";
  const g = o.y ?? b.groundY(cx, cz) ?? 0, block = o.block ?? "stone_bricks", trim = o.trim ?? block;
  const fp: Footprint = sides >= 3 ? { regular: { center: [cx, cz], r, sides } } : { circle: { center: [cx, cz], r } };
  const cs = cells(toShape(fp));
  basin(b, cs, { y: g + 1, depth: 1, lining: block, floor: block, rim: o.trim ? trim : false, fluid });
  const tiers = Math.max(0, Math.min(o.tiers ?? 2, r - 2));
  let top = g + 1; // 中柱从底池水里立起
  for (let k = 1; k <= tiers; k++) {
    const rk = r - k - 0.5, wk = g + 1 + 3 * k;
    for (let y = top; y < wk; y++) b.set([cx, y, cz], block);
    for (let dx = -Math.ceil(rk + 1); dx <= Math.ceil(rk + 1); dx++) for (let dz = -Math.ceil(rk + 1); dz <= Math.ceil(rk + 1); dz++) {
      const d = Math.hypot(dx, dz);
      if (d > rk + 0.5) continue;
      b.set([cx + dx, wk - 1, cz + dz], trim);
      if (dx === 0 && dz === 0) continue;
      b.set([cx + dx, wk, cz + dz], d > rk - 0.5 ? trim : fluid);
    }
    b.set([cx, wk, cz], block);
    top = wk + 1;
  }
  if (o.spout !== false && tiers > 0) b.set([cx, top, cz], fluid);
  return { cells: cs, top: tiers > 0 ? top : g + 1 };
}

export interface WellOptions { center: V2; size?: 1 | 2 | 3; depth?: number; y?: number; block?: BlockArg; roof?: string | false; post?: string }
/** 井：井口（size×size 水面）、高出地面一格半的井栏、可选井亭（两根柱 + 小双坡顶） */
export function well(b: B, o: WellOptions) {
  const n = o.size ?? 1, [cx, cz] = o.center, g = o.y ?? b.groundY(cx, cz) ?? 0, depth = Math.max(2, o.depth ?? 5), block = o.block ?? "cobblestone";
  const lo = -Math.floor((n - 1) / 2), hi = Math.ceil((n - 1) / 2), cs: V2[] = [];
  for (let dx = lo; dx <= hi; dx++) for (let dz = lo; dz <= hi; dz++) cs.push([cx + dx, cz + dz]);
  const r = basin(b, cs, { y: g - 1, depth: depth - 1, lining: block, floor: "gravel", rim: false, fluid: "water" });
  for (const [x, z] of cs) for (let y = g; y <= g + 3; y++) if (b.isTerrainAt([x, y, z])) b.set([x, y, z], null);
  for (const [x, z] of r.border) { b.set([x, g, z], block); b.set([x, g + 1, z], block); }
  const rect: Rect = [[cx + lo - 1, cz + lo - 1], [cx + hi + 1, cz + hi + 1]];
  if (o.roof !== false) {
    const post = o.post ?? "spruce_fence", mz = Math.round((rect[0][1] + rect[1][1]) / 2);
    for (const x of [rect[0][0], rect[1][0]]) for (let y = g + 2; y <= g + 4; y++) b.set([x, y, mz], post);
    b.line([rect[0][0], g + 4, mz], [rect[1][0], g + 4, mz], "spruce_planks");
    b.set([cx, g + 3, cz], "chain");
    b.roof({ rect, y: g + 5, type: "gable", ridge: "x", overhang: 1, pitch: 1, material: o.roof ?? "spruce" });
  }
  return { rect, surface: g - 1 };
}

export interface PierOptions {
  from: V2; to: V2; width?: number;
  /** 桥面 y；默认取 to 处水面 + 1 */
  y?: number; block?: BlockArg; pilings?: string; every?: number; railing?: string | false;
  /** 栏杆上每个桩位立一根系船桩（原木短柱），默认 true */
  bollards?: boolean;
  /** 码头尽端两角的灯柱（栅栏 + 灯笼），默认 "lantern"；false 不要 */
  lamps?: string | false;
}
/** 码头 / 栈桥：from→to（沿 x 或 z），桩柱每 every 格一对直插水底（栅栏桩自动含水），桩顶横梁，两侧栏杆 */
export function pier(b: B, o: PierOptions) {
  let [fx, fz] = o.from, [tx, tz] = o.to;
  const alongX = Math.abs(tx - fx) >= Math.abs(tz - fz);
  if (fx !== tx && fz !== tz) { b.issue("pier_axis", "pier 只能沿 x 或 z 方向，已按较长的方向取直"); if (alongX) tz = fz; else tx = fx; }
  const width = Math.max(1, o.width ?? 3), every = Math.max(2, o.every ?? 3), block = o.block ?? "spruce_planks", pil = o.pilings ?? "spruce_log";
  const y = o.y ?? (b.fluidY(tx, tz) ?? b.groundY(tx, tz) ?? 0) + 1;
  const lo = -Math.floor((width - 1) / 2), hi = lo + width - 1;
  const len = alongX ? Math.abs(tx - fx) : Math.abs(tz - fz), step = alongX ? Math.sign(tx - fx) || 1 : Math.sign(tz - fz) || 1;
  const at = (i: number, j: number): V2 => (alongX ? [fx + i * step, fz + j] : [fx + j, fz + i * step]);
  for (let i = 0; i <= len; i++) for (let j = lo; j <= hi; j++) { const [x, z] = at(i, j); clearAbove(b, x, y, z); b.set([x, y, z], block); }
  const axisProps = blockInfo(parseState(pil).name).shape === "axis" ? { axis: alongX ? "z" : "x" } : undefined;
  const stations: number[] = [];
  for (let i = 0; i <= len; i += every) stations.push(i);
  if (stations[stations.length - 1] !== len) stations.push(len);
  for (const i of stations) {
    // 岸上（地面已到桥面下一格以上）不立桩，桥面直接搭在地上
    for (const j of [lo, hi]) { const [x, z] = at(i, j), g = b.groundY(x, z, y - 1); if (g !== null && g < y - 1) b.pillar({ at: [x, z], top: y - 1, bottom: "ground", block: pil }); }
    for (let j = lo + 1; j < hi; j++) { const [x, z] = at(i, j); b.set([x, y - 1, z], pil, axisProps); }
  }
  const rail = o.railing === false ? null : o.railing ?? "spruce_fence";
  if (rail) for (let i = 0; i <= len; i++) for (const j of [lo - 1, hi + 1]) {
    const [x, z] = at(i, j);
    b.set([x, y, z], block);
    // 系船桩：桩位上的栏杆换成一截原木（比栏杆粗、略高），沿码头形成节奏
    if (o.bollards !== false && stations.includes(i) && i > 0 && i < len) { b.set([x, y + 1, z], pil, blockInfo(parseState(pil).name).shape === "axis" ? { axis: "y" } : undefined); }
    else b.set([x, y + 1, z], rail);
  }
  if (o.lamps !== false) for (const j of rail ? [lo - 1, hi + 1] : [lo, hi]) {
    const [x, z] = at(len, j), post = rail && /fence|wall/.test(rail) ? rail : "spruce_fence";
    if (!rail) b.set([x, y + 1, z], post);
    b.set([x, y + 2, z], post);
    b.set([x, y + 3, z], o.lamps ?? "lantern");
  }
  return { y, end: at(len, 0), rect: [at(0, lo), at(len, hi)] as Rect };
}

export interface BoatOptions { at: V2 | V3; wood?: string; yaw?: number; chest?: boolean }
/** 船（实体）：at 为 [x,z] 时自动停在该列水面上；yaw 0=船头朝南 */
export function boat(b: B, o: BoatOptions) {
  const [x, z] = o.at.length === 3 ? [o.at[0], o.at[2]] : o.at;
  let y: number;
  if (o.at.length === 3) y = o.at[1];
  else {
    const w = b.fluidY(x, z);
    if (w === null) { b.issue("boat_on_land", `boat at [${x},${z}] 下面没有水，放在了地面上`); y = (b.groundY(x, z) ?? 0) + 1; }
    else y = w + 0.875;
  }
  // 船体高约 0.56 格：检查它占到的格（水面船会碰到上一格的码头面）
  const hit = [Math.floor(y), Math.floor(y + 0.56)].map(cy => [x, cy, z] as V3).find(p => { const c = b.get(p); return c && !b.isTerrainAt(p) && !/water|lava|lily_pad|seagrass|kelp/.test(c); });
  const cell = hit && b.get(hit);
  if (cell) b.issue("boat_collision", `boat at [${x},${z}] 与已有构件（${cell.replace(/\[.*/, "")}）重叠：挪到旁边的水面上`);
  const wood = o.wood ?? "oak";
  const id = wood === "bamboo" ? (o.chest ? "bamboo_chest_raft" : "bamboo_raft") : `${wood}_${o.chest ? "chest_boat" : "boat"}`;
  return b.entity(id, [x + 0.5, y, z + 0.5], { yaw: o.yaw ?? 0 });
}
