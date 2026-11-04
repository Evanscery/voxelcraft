// 西式 / 奇幻 / 通用构件：拱（门洞、拱廊）、窗型、柱式、扶壁、城垛、半木构、烟囱、老虎窗、塔、穹顶/洋葱顶、螺旋楼梯。
// 墙面类构件都用「墙线 from→to（轴对齐）+ 朝外方向 out」描述，与 facade 一致。
import { blockInfo } from "../core/blocks.js";
import { key } from "../core/world.js";
import { CW, DIR_VEC, OPPOSITE, parseState, type Dir } from "../core/state.js";
import type { BlockArg, Builder, PillarMeta, Rect, V2, V3 } from "./builder.js";
import { cells, centroid, offset, ring, toShape, type Footprint } from "./shape.js";
import { woodPart } from "./style.js";
import { roofMaterial } from "./roof.js";

type B = Builder & {
  validatorKnows(n: string): boolean;
  roof(o: any): { peakY: number } & Record<string, any>;
  walls(o: any): { ring: V2[]; cells: V2[]; top: number };
  floor(o: any): void;
  door(o: { at: V3; facing: Dir; block?: string; hinge?: "left" | "right" }): void;
  pillar(o: any): PillarMeta;
};

const isAxis = (s: string) => blockInfo(parseState(s).name).shape === "axis";
const known = (b: B, ...c: string[]) => c.find(n => b.validatorKnows(parseState(n).name)) ?? c[c.length - 1];
/** 同族的台阶 / 半砖：stone_bricks → stone_brick_stairs，oak_planks → oak_stairs，quartz_block → quartz_stairs */
export function familyOf(b: B, block: string, part: "stairs" | "slab" | "wall"): string {
  const n = parseState(block).name;
  const stem = n.replace(/_planks$/, "").replace(/_block$/, "").replace(/(brick|tile)s$/, "$1").replace(/^polished_(.*)$/, "polished_$1");
  return known(b, `${stem}_${part}`, `${n.replace(/s$/, "")}_${part}`, part === "wall" ? "cobblestone_wall" : `stone_brick_${part}`);
}

/** 墙面坐标系：t 沿墙（0..n），d 沿法线（>0 朝外） */
function plane(from: V2, to: V2, out: Dir) {
  const alongX = from[1] === to[1];
  const n = Math.abs(alongX ? to[0] - from[0] : to[1] - from[1]), sgn = Math.sign(alongX ? to[0] - from[0] : to[1] - from[1]) || 1;
  const [ox, oz] = DIR_VEC[out];
  const ok = alongX ? ox === 0 : oz === 0;
  const P = (t: number, y: number, d = 0): V3 => (alongX ? [from[0] + sgn * t, y, from[1] + oz * d] : [from[0] + ox * d, y, from[1] + sgn * t]);
  return { n, P, ok: ok && (alongX || from[0] === to[0]), along: (alongX ? "x" : "z") as "x" | "z" };
}

export type ArchKind = "round" | "pointed" | "segmental" | "flat";
/** 拱洞轮廓：宽 w（格）、起拱高度 spring（门洞直段高）→ 每一层（相对 y）开洞的 t 区间判断 */
export function archMask(w: number, spring: number, kind: ArchKind): { rows: number; open: (t: number, h: number) => boolean } {
  const c = (w - 1) / 2, half = w / 2;
  let rise = 0;
  const hw = (dy: number): number => {
    if (kind === "flat") return -1;
    if (kind === "round") return dy <= half ? Math.sqrt(Math.max(0, half * half - dy * dy)) : -1;
    if (kind === "pointed") { const R = w * 0.8; const v = Math.sqrt(Math.max(0, R * R - dy * dy)) - (R - half); return dy <= R ? v : -1; }
    const R = (half * half + (w / 4) ** 2) / (2 * (w / 4)); // segmental：拱高 w/4
    return dy <= w / 4 ? Math.sqrt(Math.max(0, R * R - (dy + R - w / 4) ** 2)) : -1;
  };
  // 偶数宽时中间两格的中心离中线 0.5：半宽至少 1 才开得出一排
  const need = w % 2 === 0 ? 1 : 0.5;
  while (hw(rise + 0.5) >= need - 1e-6) rise++;
  return { rows: spring + rise, open: (t, h) => (h < spring ? t >= 0 && t < w : Math.abs(t - c) + 0.5 <= hw(h - spring + 0.5) + 1e-6) };
}

export interface ArchOptions {
  /** 拱洞两侧边缘格（含）：洞宽 = 两点间格数；须在同一条轴对齐的墙线上 */
  from: V2; to: V2; out: Dir;
  /** 洞底 y、直段高度（起拱前） */
  y: number; height: number;
  kind?: ArchKind;
  /** 洞里放什么：null 通道（默认）、玻璃（窗）、门由 door 另放 */
  fill?: BlockArg | null;
  /** 拱圈（拱顶外沿一圈）方块 */
  trim?: string;
  /** 穿过的墙厚（从墙线向内），默认 1 */
  depth?: number;
}
/** 在已有墙上开拱洞（圆拱 / 尖拱 / 弧拱 / 平过梁），可加拱圈石 */
export function arch(b: B, o: ArchOptions) {
  const pl = plane(o.from, o.to, o.out);
  if (!pl.ok) { b.issue("bad_arch", "arch 的 from/to 必须在同一条轴对齐的墙线上，out 垂直于墙"); return { top: o.y }; }
  const w = pl.n + 1, m = archMask(w, o.height, o.kind ?? "round"), depth = Math.max(1, o.depth ?? 1);
  for (let h = 0; h < m.rows; h++) for (let t = 0; t < w; t++) {
    if (!m.open(t, h)) continue;
    for (let d = 0; d < depth; d++) b.set(pl.P(t, o.y + h, -d), d === 0 && o.fill ? o.fill : null);
  }
  if (o.trim) for (let h = o.height - 1; h <= m.rows; h++) for (let t = -1; t <= w; t++) {
    if (m.open(t, h)) continue;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]].some(([dt, dh]) => h + dh >= o.height && m.open(t + dt, h + dh));
    if (near) b.set(pl.P(t, o.y + h, 0), o.trim);
  }
  return { top: o.y + m.rows - 1 };
}

export interface PortalOptions {
  /** 门洞两侧边缘格（含）与朝外方向，同 arch */
  from: V2; to: V2; out: Dir;
  /** 门槛 y、门洞直段高度（起拱前） */
  y: number; height: number;
  kind?: ArchKind;
  /** 层层内收的拱券圈数（向外凸出 orders 格），默认 2 */
  orders?: number;
  /** 拱券石、隔圈交替的第二种石材 */
  block?: string; trim?: string;
  /** 门楣上方拱内的山花板（tympanum），false 留空 */
  tympanum?: string | false;
  /** 门（默认风格门，宽 2 时双开），false 不放门 */
  door?: string | false;
  /** 外圈拱顶上的三角山花（台阶），默认 true */
  gable?: boolean;
}
/** 门廊（哥特 / 罗马式大门）：墙上开拱门，外面一圈圈向外放大的拱券（archivolts）层层内收到门口，门楣以上拱内填山花板，外圈顶上加三角山花 */
export function portal(b: B, o: PortalOptions) {
  const pl = plane(o.from, o.to, o.out);
  if (!pl.ok) { b.issue("bad_portal", "portal 的 from/to 必须在同一条轴对齐的墙线上，out 垂直于墙"); return { top: o.y }; }
  const kind = o.kind ?? "pointed", w = pl.n + 1, orders = Math.max(1, Math.min(4, o.orders ?? 2));
  const block = o.block ?? b.st.masonry, trim = o.trim ?? b.st.accent ?? block;
  arch(b, { from: o.from, to: o.to, out: o.out, y: o.y, height: o.height, kind });
  const m0 = archMask(w, o.height, kind);
  // 山花板：门以上、拱内（门 2 格高）
  const doorH = 2, tym = o.tympanum === undefined ? known(b, "chiseled_stone_bricks", block) : o.tympanum;
  if (tym) for (let h = doorH; h < m0.rows; h++) for (let t = 0; t < w; t++) if (m0.open(t, h)) b.set(pl.P(t, o.y + h, 0), tym);
  // 拱券：第 k 圈开口比门洞每侧宽 k 格、高 k 格，从墙面一直砌到墙外 k 格——最大的一圈在最外面，层层内收到门口
  let top = o.y + m0.rows - 1;
  for (let k = 1; k <= orders; k++) {
    const mk = archMask(w + 2 * k, o.height + k, kind), mo = archMask(w + 2 * k + 2, o.height + k + 1, kind), blk = k % 2 ? block : trim;
    for (let h = 0; h <= mo.rows; h++) for (let t = -k - 1; t <= w + k; t++) {
      if (mk.open(t + k, h) || !mo.open(t + k + 1, h)) continue;
      for (let d = 1; d <= k; d++) b.set(pl.P(t, o.y + h, d), blk);
      top = Math.max(top, o.y + h);
    }
  }
  // 三角山花：外圈拱顶上，两侧台阶朝中线升起，内部填实
  if (o.gable !== false) {
    const stair = familyOf(b, block, "stairs"), d0 = pl.P(0, 0, 0), d1 = pl.P(1, 0, 0);
    const plus: Dir = d1[0] > d0[0] ? "east" : d1[0] < d0[0] ? "west" : d1[2] > d0[2] ? "south" : "north";
    for (let i = 0; ; i++) {
      const tL = -orders - 1 + i, tR = w + orders - i, y = top + 1 + i;
      if (tL > tR) break;
      for (let t = tL; t <= tR; t++) for (let d = 1; d <= orders; d++) {
        const edge = (t === tL || t === tR) && tR - tL > 1;
        b.set(pl.P(t, y, d), edge ? stair : block, edge ? { facing: t === tL ? plus : OPPOSITE[plus], half: "bottom" } : undefined);
      }
    }
  }
  // 门
  if (o.door !== false) {
    const door = o.door ?? b.st.door, two = w % 2 === 0, c0 = Math.floor((w - 1) / 2);
    for (let t = 0; t < w; t++) for (let h = 0; h < doorH; h++) {
      const isDoor = two ? t === c0 || t === c0 + 1 : t === c0;
      if (!isDoor && tym) b.set(pl.P(t, o.y + h, 0), tym);
    }
    if (two) { b.door({ at: pl.P(c0, o.y, 0), facing: o.out, block: door, hinge: "left" }); b.door({ at: pl.P(c0 + 1, o.y, 0), facing: o.out, block: door, hinge: "right" }); }
    else b.door({ at: pl.P(c0, o.y, 0), facing: o.out, block: door });
  }
  return { top, depth: orders };
}

export interface ArcadeOptions {
  from: V2; to: V2; out: Dir; y: number;
  /** 柱间直段高度 */
  height: number;
  /** 柱距（柱中到柱中），默认 4 */
  bay?: number; kind?: ArchKind;
  block?: string; pier?: string;
  /** 拱上墙再高几格（压顶），默认 1 */
  above?: number; depth?: number;
}
/** 拱廊：一道墙上等距开拱，墩柱可用另一种材料 */
export function arcade(b: B, o: ArcadeOptions) {
  const pl = plane(o.from, o.to, o.out);
  if (!pl.ok) { b.issue("bad_arcade", "arcade 的 from/to 必须轴对齐"); return { top: o.y }; }
  const bay = Math.max(3, o.bay ?? 4), kind = o.kind ?? "round", block = o.block ?? b.st.masonry, depth = Math.max(1, o.depth ?? 1);
  const nb = Math.max(1, Math.round(pl.n / bay)), posts = Array.from({ length: nb + 1 }, (_, i) => Math.round((i * pl.n) / nb));
  let rows = 0;
  for (let i = 0; i < nb; i++) rows = Math.max(rows, archMask(posts[i + 1] - posts[i] - 1, o.height, kind).rows);
  const top = o.y + rows + Math.max(0, o.above ?? 1);
  for (let t = 0; t <= pl.n; t++) for (let y = o.y; y <= top; y++) for (let d = 0; d < depth; d++) b.set(pl.P(t, y, -d), posts.includes(t) && o.pier ? o.pier : block, posts.includes(t) && o.pier && isAxis(o.pier) ? { axis: "y" } : undefined);
  for (let i = 0; i < nb; i++) {
    const t0 = posts[i] + 1, t1 = posts[i + 1] - 1;
    if (t1 < t0) continue;
    arch(b, { from: pl.P(t0, 0).filter((_, k) => k !== 1) as V2, to: pl.P(t1, 0).filter((_, k) => k !== 1) as V2, out: o.out, y: o.y, height: o.height, kind, depth });
  }
  return { top, posts };
}

export type WindowKind = "glass" | "arched" | "pointed" | "rose" | "leaded" | "shutter" | "lattice";
export interface WindowOptions {
  /** 窗洞底边中点（在墙线上） */
  at: V3; out: Dir;
  width?: number; height?: number; kind?: WindowKind;
  glass?: string; frame?: string;
  /** 窗台（外挑倒置台阶），默认 true（rose 除外） */
  sill?: boolean;
}
/** 在墙上开窗：玻璃 / 拱窗 / 尖拱窗（哥特 lancet）/ 玫瑰窗 / 铅条窗 / 百叶窗 / 格子窗 */
export function window(b: B, o: WindowOptions) {
  const kind = o.kind ?? "glass", along: Dir = CW[o.out], [ax, az] = DIR_VEC[along], [ox, oz] = DIR_VEC[o.out];
  const w = Math.max(1, o.width ?? (kind === "rose" ? 5 : 2)), h = Math.max(1, o.height ?? (kind === "rose" ? w : 3));
  const glass = o.glass ?? (kind === "rose" ? "purple_stained_glass_pane" : b.st.glass), frame = o.frame ?? b.st.accent ?? b.st.masonry;
  const P = (t: number, dy: number, d = 0): V3 => [o.at[0] + ax * (t - Math.floor((w - 1) / 2)) + ox * d, o.at[1] + dy, o.at[2] + az * (t - Math.floor((w - 1) / 2)) + oz * d];
  if (kind === "rose") {
    // 玫瑰窗：圆形（直径 w），中心与放射状窗棂用 frame，扇区交替两种彩色玻璃
    const r = (w - 1) / 2, alt = o.glass ? glass : "blue_stained_glass_pane";
    for (let t = 0; t < w; t++) for (let dy = 0; dy < w; dy++) {
      const dx = t - r, dz = dy - r, d = Math.hypot(dx, dz);
      if (d > r + 0.35) continue;
      const spoke = Math.abs(dx) < 0.5 || Math.abs(dz) < 0.5 || Math.abs(Math.abs(dx) - Math.abs(dz)) < 0.5;
      b.set(P(t, dy), d > r - 0.65 || d < 0.6 || (spoke && w >= 7) ? frame : (Math.floor((Math.atan2(dz, Math.abs(dx)) + Math.PI) / (Math.PI / 4)) & 1 ? glass : alt));
    }
    return { top: o.at[1] + w - 1 };
  }
  // 拱窗总高 = height：直段高度 = height − 拱高
  const ak: ArchKind = kind === "arched" ? "round" : kind === "pointed" ? "pointed" : "flat";
  const m = archMask(w, Math.max(1, h - archMask(w, 0, ak).rows), ak);
  for (let dy = 0; dy < m.rows; dy++) for (let t = 0; t < w; t++) {
    if (!m.open(t, dy)) continue;
    // 铅条窗：竖向隔一格一根窗棂；格子窗：活板门格栅
    if (kind === "leaded" && w >= 3 && t % 2 === 1) b.set(P(t, dy), "iron_bars");
    else if (kind === "lattice") b.set(P(t, dy), known(b, `${b.st.wood}_trapdoor`, "oak_trapdoor"), { open: "true", facing: OPPOSITE[o.out], half: "bottom" });
    else b.set(P(t, dy), glass);
  }
  if (kind === "shutter") for (const t of [-1, w]) for (let dy = 0; dy < h; dy++) b.set(P(t, dy, 1), known(b, `${b.st.wood}_trapdoor`, "spruce_trapdoor"), { open: "true", facing: t < 0 ? OPPOSITE[along] : along, half: "bottom" });
  if (o.sill !== false) for (let t = 0; t < w; t++) b.set(P(t, -1, 1), familyOf(b, frame, "stairs"), { facing: OPPOSITE[o.out], half: "top" });
  return { top: o.at[1] + m.rows - 1 };
}

export interface ColumnOptions {
  at: V2; y: number; height: number;
  /** 柱身方块，默认 quartz_pillar（无则风格的 post） */
  block?: string;
  /** 柱础、柱头的台阶族（默认同风格 masonry 族） */
  trim?: string;
  /** plain 只有柱身；classic 台阶柱础 + 倒台阶柱头；tuscan 柱础柱头再各加一圈整块 */
  style?: "plain" | "classic" | "tuscan";
}
/** 柱式：柱身 + 四面台阶做柱础与柱头（1 格粗的柱也读得出线脚） */
export function column(b: B, o: ColumnOptions) {
  const block = o.block ?? known(b, "quartz_pillar", b.st.post), style = o.style ?? "classic", top = o.y + o.height - 1;
  const trim = o.trim ?? familyOf(b, block === "quartz_pillar" ? "quartz_block" : b.st.masonry, "stairs");
  for (let y = o.y; y <= top; y++) b.set([o.at[0], y, o.at[1]], block, isAxis(block) ? { axis: "y" } : undefined);
  if (style === "plain") return { top };
  const dirs: Dir[] = ["north", "east", "south", "west"];
  for (const d of dirs) {
    const [dx, dz] = DIR_VEC[d], inward = OPPOSITE[d];
    b.set([o.at[0] + dx, o.y, o.at[1] + dz], trim, { facing: inward, half: "bottom" });
    b.set([o.at[0] + dx, top, o.at[1] + dz], trim, { facing: inward, half: "top" });
  }
  if (style === "tuscan") { const full = parseState(trim).name.replace(/_stairs$/, ""); const fb = known(b, `${full}s`, full, b.st.masonry); b.set([o.at[0], o.y - 1, o.at[1]], fb); b.set([o.at[0], top + 1, o.at[1]], fb); }
  return { top };
}

export interface ButtressOptions {
  /** 扶壁贴墙处（墙线上的格）与朝外方向 */
  at: V2; out: Dir;
  /** 起点 y（地面）、贴墙处高度 */
  y: number; height: number;
  /** 伸出深度（格），默认 3；宽度默认 1 */
  depth?: number; width?: number; block?: string;
  /** 飞扶壁：在 span 格外立一根独立墩柱，用一道斜撑连到墙上 */
  flying?: { span: number; rise?: number };
  /** 墩顶小尖塔（墙柱 + 石笋尖）：高 ≥ 8 时默认有；false 不要，也可传高度 */
  pinnacle?: boolean | number;
}
/** 扶壁：从墙上伸出、逐级降低的阶梯状墩（每级顶上台阶收坡）；可选飞扶壁 */
export function buttress(b: B, o: ButtressOptions) {
  const block = o.block ?? b.st.masonry, depth = Math.max(1, o.depth ?? (o.height >= 12 ? 4 : 3)), width = Math.max(1, o.width ?? 1);
  const [ox, oz] = DIR_VEC[o.out], [ax, az] = DIR_VEC[CW[o.out]], stair = familyOf(b, block, "stairs");
  const lo = -Math.floor((width - 1) / 2);
  const cell = (d: number, j: number): V2 => [o.at[0] + ox * d + ax * j, o.at[1] + oz * d + az * j];
  const fill = (x: number, z: number, top: number) => { const g = b.groundY(x, z, top) ?? o.y - 1; for (let y = Math.min(g + 1, o.y); y <= top; y++) b.set([x, y, z], block); };
  for (let d = 1; d <= depth; d++) {
    const h = Math.round(o.height * (1 - (d - 1) / (depth + 1)));
    for (let j = lo; j < lo + width; j++) {
      const [x, z] = cell(d, j);
      fill(x, z, o.y + h - 1);
      b.set([x, o.y + h, z], stair, { facing: OPPOSITE[o.out], half: "bottom" });
    }
  }
  // 小尖塔：立在最外一级墩顶上（墙柱 + 尖），哥特扶壁的标志
  const pin = o.pinnacle === undefined ? (o.height >= 8 ? 2 : 0) : o.pinnacle === true ? 2 : o.pinnacle === false ? 0 : Math.max(1, o.pinnacle);
  if (pin && !o.flying) {
    const wallB = familyOf(b, block, "wall"), h = Math.round(o.height * (1 - (depth - 1) / (depth + 1))), [x, z] = cell(depth, lo + Math.floor((width - 1) / 2));
    b.set([x, o.y + h, z], block);
    for (let i = 1; i <= pin; i++) b.set([x, o.y + h + i, z], wallB);
    b.set([x, o.y + h + pin + 1, z], "pointed_dripstone", { vertical_direction: "up", thickness: "tip" });
  }
  if (o.flying) {
    const span = Math.max(depth + 2, o.flying.span), rise = o.flying.rise ?? Math.round(span * 0.6), ph = Math.max(2, o.height - rise - span);
    for (let j = lo; j < lo + width; j++) {
      const [px, pz] = cell(span, j);
      fill(px, pz, o.y + ph - 1);
      // 斜撑：从墩顶升到墙上（约 45°），底面倒置台阶
      for (let d = span; d >= 1; d--) {
        const y = o.y + ph + Math.round(((span - d) / span) * (o.height - ph - 1));
        const [x, z] = cell(d, j);
        b.set([x, y, z], block);
        if (b.isEmpty([x, y - 1, z])) b.set([x, y - 1, z], stair, { facing: o.out, half: "top" });
      }
    }
  }
  return { depth };
}

export interface BattlementOptions {
  /** 沿折线（轴对齐各段）或沿 footprint 一圈 */
  path?: V2[]; fp?: Footprint; closed?: boolean;
  /** 女儿墙所在 y（城垛齿在 y+1） */
  y: number; block?: string;
  /** 齿（merlon）与口（crenel）的长度，默认 1:1 */
  merlon?: number; crenel?: number;
  /** 齿顶压顶半砖 */
  cap?: string | false;
}
/** 城垛：一道矮墙 + 上面一齿一口 */
export function battlements(b: B, o: BattlementOptions) {
  const block = o.block ?? b.st.masonry, mer = Math.max(1, o.merlon ?? 1), cre = Math.max(1, o.crenel ?? 1);
  let pts: V2[] = [];
  if (o.fp) {
    // 沿边界格按轮廓顺序排（极角排序），使齿口沿一圈均匀交替
    const s = toShape(o.fp), rc = ring(s, cells(s)), c = rc.reduce((a, p) => [a[0] + p[0] / rc.length, a[1] + p[1] / rc.length], [0, 0]);
    pts = rc.sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
  } else if (o.path) {
    const path = o.closed ? [...o.path, o.path[0]] : o.path;
    for (let i = 0; i < path.length - 1; i++) {
      const [a, c] = [path[i], path[i + 1]], n = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) pts.push([a[0] + Math.sign(c[0] - a[0]) * k, a[1] + Math.sign(c[1] - a[1]) * k]);
    }
    if (o.closed) pts.pop();
  }
  pts.forEach(([x, z], i) => {
    b.set([x, o.y, z], block);
    if (i % (mer + cre) < mer) {
      b.set([x, o.y + 1, z], block);
      if (o.cap) b.set([x, o.y + 2, z], o.cap, o.cap.endsWith("_slab") ? { type: "bottom" } : undefined);
    }
  });
  return pts.length;
}

export interface TimberFrameOptions {
  from: V2; to: V2; y: number; height: number; out: Dir;
  /** 木框（柱、梁、斜撑），默认风格的 beam；填充墙面默认风格的 plaster */
  beam?: string; infill?: BlockArg;
  /** 立柱间距，默认 3 */
  every?: number;
  /** 斜撑：x（每格交叉）、k（两根相对）、diagonal（单斜）、none */
  brace?: "x" | "k" | "diagonal" | "none";
  /** 中间加一道腰梁（楼层线），默认墙高 ≥ 6 时 */
  rail?: boolean;
  windows?: { every?: number; width?: number; height?: number; sill?: number };
}
/** 半木构墙（Fachwerk）：深色木框 + 白色填充 + 斜撑 */
export function timberFrame(b: B, o: TimberFrameOptions) {
  const pl = plane(o.from, o.to, o.out);
  if (!pl.ok) { b.issue("bad_timber", "timberFrame 的 from/to 必须轴对齐"); return { posts: [] as number[] }; }
  const beam = o.beam ?? b.st.beam, infill = o.infill ?? b.st.plaster, every = Math.max(2, o.every ?? 3), top = o.y + o.height - 1;
  const nb = Math.max(1, Math.round(pl.n / every)), posts = Array.from({ length: nb + 1 }, (_, i) => Math.round((i * pl.n) / nb));
  const rails = [o.y, top, ...((o.rail ?? o.height >= 6) ? [o.y + Math.floor(o.height / 2)] : [])];
  const ax = (a: "x" | "z" | "y") => (isAxis(beam) ? { axis: a } : undefined);
  for (let t = 0; t <= pl.n; t++) for (let y = o.y; y <= top; y++) b.set(pl.P(t, y), infill);
  // 斜撑：每个格板内对角线（只在相邻两道横梁之间）
  const bands = [...rails].sort((p, q) => p - q);
  const brace = o.brace ?? "k";
  for (let i = 0; i < nb; i++) for (let k = 0; k < bands.length - 1; k++) {
    const t0 = posts[i], t1 = posts[i + 1], y0 = bands[k], y1 = bands[k + 1];
    if (brace === "none" || t1 - t0 < 2 || y1 - y0 < 2) continue;
    const diag = (flip: boolean) => { const n = Math.max(t1 - t0, y1 - y0); for (let s = 0; s <= n; s++) { const t = Math.round(t0 + ((t1 - t0) * s) / n), y = Math.round(y0 + ((y1 - y0) * (flip ? n - s : s)) / n); b.set(pl.P(t, y), beam, ax("y")); } };
    if (brace === "x") { diag(false); diag(true); } else if (brace === "diagonal") diag(i % 2 === 1); else if (k === 0) diag(i % 2 === 1);
  }
  for (const t of posts) for (let y = o.y; y <= top; y++) b.set(pl.P(t, y), beam, ax("y"));
  for (const y of rails) for (let t = 0; t <= pl.n; t++) b.set(pl.P(t, y), beam, ax(pl.along));
  if (o.windows) {
    const w = o.windows, ww = w.width ?? 1, wh = w.height ?? 2, sill = w.sill ?? 1;
    for (let i = 0; i < nb; i++) {
      if (i % Math.max(1, w.every ?? 1)) continue;
      const c = Math.floor((posts[i] + posts[i + 1]) / 2) - Math.floor((ww - 1) / 2);
      for (const y0 of bands.slice(0, -1)) for (let t = c; t < c + ww; t++) for (let y = y0 + sill; y < y0 + sill + wh && y < top; y++) if (t > posts[i] && t < posts[i + 1]) b.set(pl.P(t, y), b.st.glass);
    }
  }
  return { posts, rails };
}

export interface ChimneyOptions { at: V2; y: number; top: number; block?: string; size?: 1 | 2; smoke?: boolean }
/** 烟囱：从 y 砌到 top（应高出屋脊 1–2 格），顶部一圈挑檐，可冒烟（内藏营火） */
export function chimney(b: B, o: ChimneyOptions) {
  const block = o.block ?? known(b, "bricks", b.st.masonry), n = o.size ?? 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let y = o.y; y <= o.top; y++) b.set([o.at[0] + i, y, o.at[1] + j], block);
  const slab = familyOf(b, block, "slab");
  for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) if (i < 0 || j < 0 || i >= n || j >= n) b.set([o.at[0] + i, o.top, o.at[1] + j], slab, { type: "top" });
  if (o.smoke !== false) b.set([o.at[0], o.top + 1, o.at[1]], "campfire", { lit: "true" });
  return { top: o.top + 1 };
}

export interface DormerOptions {
  /** 老虎窗正面中点（在墙线或屋面外沿上）与朝向 */
  at: V2; out: Dir;
  /** 窗台 y */
  y: number; width?: number; height?: number;
  /** 向屋内伸入深度，默认 4 */
  depth?: number; wall?: BlockArg; roof?: string;
}
/** 老虎窗：在已建好的屋面上挖出一个小盒（侧墙 + 正面窗 + 小双坡顶）。在主屋顶之后调用 */
export function dormer(b: B, o: DormerOptions) {
  const w = Math.max(3, o.width ?? 3), h = Math.max(2, o.height ?? 2), depth = Math.max(2, o.depth ?? 4);
  const [ox, oz] = DIR_VEC[o.out], [ax, az] = DIR_VEC[CW[o.out]], lo = -Math.floor((w - 1) / 2), hi = lo + w - 1;
  const wall = o.wall ?? b.st.plaster;
  const cell = (d: number, j: number): V2 => [o.at[0] - ox * d + ax * j, o.at[1] - oz * d + az * j];
  for (let d = 0; d < depth; d++) for (let j = lo; j <= hi; j++) {
    const [x, z] = cell(d, j);
    for (let y = o.y; y < o.y + h + 3; y++) b.set([x, y, z], null);
    b.set([x, o.y - 1, z], wall);
    const side = j === lo || j === hi;
    for (let y = o.y; y < o.y + h; y++) b.set([x, y, z], side || d === depth - 1 ? wall : d === 0 ? b.st.glass : null);
  }
  const xs = [cell(0, lo), cell(depth - 1, hi)];
  const rect: Rect = [[Math.min(xs[0][0], xs[1][0]), Math.min(xs[0][1], xs[1][1])], [Math.max(xs[0][0], xs[1][0]), Math.max(xs[0][1], xs[1][1])]];
  const r = b.roof({ rect, y: o.y + h, type: "gable", ridge: ox ? "x" : "z", overhang: 1, pitch: 1, material: o.roof ?? b.st.roof });
  return { rect, peakY: r.peakY };
}

export interface DomeOptions {
  /** 底面中心与半径；height 为竖向半轴（默认 = r，半球） */
  center: V3; r: number; height?: number; block?: BlockArg;
  /** onion 洋葱顶（中段鼓出、顶部收尖），dome 半球（默认） */
  kind?: "dome" | "onion";
  finial?: string | string[];
}
/** 穹顶 / 洋葱顶：一格厚的壳 */
export function dome(b: B, o: DomeOptions) {
  const [cx, cy, cz] = o.center, R = Math.max(1, o.r), kind = o.kind ?? "dome", H = Math.max(1, o.height ?? (kind === "onion" ? Math.round(R * 2.2) : R));
  const block = o.block ?? roofMaterial(b, b.st.roof).full;
  const ONION: [number, number][] = [[0, 0.8], [0.3, 1.12], [0.55, 0.85], [0.75, 0.45], [0.9, 0.18], [1, 0]];
  const rad = (t: number) => {
    if (kind === "dome") return R * Math.sqrt(Math.max(0, 1 - t * t));
    for (let i = 1; i < ONION.length; i++) if (t <= ONION[i][0]) { const [a, ra] = ONION[i - 1], [c, rc] = ONION[i]; return R * (ra + ((rc - ra) * (t - a)) / (c - a)); }
    return 0;
  };
  let top = cy;
  for (let dy = 0; dy <= H; dy++) {
    const r = rad(dy / H), rIn = rad(Math.min(1, (dy + 1) / H));
    for (let dx = -Math.ceil(R * 1.2); dx <= Math.ceil(R * 1.2); dx++) for (let dz = -Math.ceil(R * 1.2); dz <= Math.ceil(R * 1.2); dz++) {
      const d = Math.hypot(dx, dz);
      if (d > r + 0.35) continue;
      // 壳：本层轮廓内、上一层轮廓外（或离本层边缘不足 1.2 格）
      if (d < Math.min(r - 1.2, rIn - 0.2) && dy < H) continue;
      b.set([cx + dx, cy + dy, cz + dz], block);
      top = Math.max(top, cy + dy);
    }
  }
  const fin = typeof o.finial === "string" ? [o.finial] : o.finial ?? [];
  fin.forEach((f, i) => b.set([cx, top + 1 + i, cz], f));
  return { top: top + fin.length };
}

export interface TowerOptions {
  /** 平面：footprint，或 center + r + sides（默认 8 边；0 为圆） */
  fp?: Footprint; center?: V2; r?: number; sides?: number;
  y: number; height: number; block?: BlockArg;
  roof?: "cone" | "pyramid" | "dome" | "onion" | "flat" | "none";
  roofMaterial?: string; pitch?: number; overhang?: number; finial?: string | string[];
  /** 每层高（格），默认 5：每层铺楼板，开窗 */
  floor?: number; windows?: boolean;
  door?: { edge: number; block?: string };
  /** 城垛（flat 屋顶时默认 true） */
  battlements?: boolean;
  corners?: string;
  /** 挑台（瞭望廊）：在 y 处绕塔一圈外挑 width 格（默认 1）的楼面 + 栏杆，下面倒置台阶作托架 */
  balcony?: { y: number; width?: number; railing?: string; floor?: string; corbels?: string | false };
  /** 塔内螺旋楼梯通到最高一层楼板（有楼层且塔内够宽时默认 true） */
  stairs?: boolean;
}
/** 塔：多边形/圆形墙身 + 分层楼板与窗 + 锥顶/穹顶/洋葱顶/平顶城垛 */
export function tower(b: B, o: TowerOptions) {
  const fp: Footprint = o.fp ?? (o.sides === 0 ? { circle: { center: o.center ?? [0, 0], r: o.r ?? 4 } } : { regular: { center: o.center ?? [0, 0], r: o.r ?? 4, sides: o.sides ?? 8 } });
  const block = o.block ?? b.st.masonry, fh = Math.max(3, o.floor ?? 5), top = o.y + o.height - 1, roofType = o.roof ?? "cone";
  const s = toShape(fp), cs = cells(s), rc = new Set(ring(s, cs).map(([x, z]) => `${x},${z}`));
  let lastFloor = 0;
  for (let y = o.y + fh; y < top; y += fh) { lastFloor = y; for (const [x, z] of cs) if (!rc.has(`${x},${z}`)) b.set([x, y - 1, z], woodPart(b.st.wood, "planks")); }
  b.walls({ fp, y: o.y, height: o.height, block, corners: o.corners, door: o.door, windows: o.windows === false ? undefined : { width: 1, height: 2, sill: 2, perEdge: 1 } });
  // 每层的窗：walls 只开在第一层，其余层复制
  if (o.windows !== false) for (let base = o.y + fh; base + 3 < top; base += fh) b.walls({ fp, y: base, height: Math.min(fh, top - base + 1), block, corners: o.corners, windows: { width: 1, height: 2, sill: 2, perEdge: 1 } });
  if (o.balcony) {
    const bw = Math.max(1, o.balcony.width ?? 1), by = o.balcony.y, outer = offset(s, bw), oc = cells(outer), inner = new Set(cs.map(c => c.join(",")));
    const orc = new Set(ring(outer, oc).map(c => c.join(","))), fl = o.balcony.floor ?? woodPart(b.st.wood, "planks"), rail = o.balcony.railing ?? b.st.railing;
    const corb = o.balcony.corbels === false ? null : o.balcony.corbels ?? familyOf(b, typeof block === "string" ? block : b.st.masonry, "stairs");
    const c0 = centroid(s);
    for (const [x, z] of oc) {
      if (inner.has(`${x},${z}`)) continue;
      b.set([x, by, z], fl);
      if (orc.has(`${x},${z}`)) b.set([x, by + 1, z], rail);
      if (corb) {
        const dx = x - c0[0], dz = z - c0[1], f: Dir = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? "west" : "east") : dz > 0 ? "north" : "south";
        b.set([x, by - 1, z], corb, { facing: f, half: "top" });
      }
    }
  }
  let peak = top;
  const mat = o.roofMaterial ?? b.st.roof;
  // 尖顶默认加一个醒目的顶饰（点缀色块 + 避雷针）：没有它，远看锥顶像被削平
  const finial = o.finial ?? (roofType === "flat" || roofType === "none" ? undefined : [b.st.accent ?? "gold_block", "lightning_rod"]);
  if (roofType === "cone" || roofType === "pyramid") peak = b.roof({ footprint: fp, y: top + 1, type: roofType, overhang: o.overhang ?? 1, pitch: o.pitch ?? 1.8, material: mat, finial }).peakY;
  else if (roofType === "dome" || roofType === "onion") {
    const c = s.circle ? s.circle.center : ([s.poly.reduce((a, p) => a + p[0], 0) / s.poly.length, s.poly.reduce((a, p) => a + p[1], 0) / s.poly.length] as V2);
    const r = Math.max(...[...rc].map(k => { const [x, z] = k.split(",").map(Number); return Math.hypot(x - c[0], z - c[1]); }));
    for (const [x, z] of cs) b.set([x, top, z], block);
    peak = dome(b, { center: [Math.round(c[0]), top + 1, Math.round(c[1])], r: Math.round(r), kind: roofType, block: o.roofMaterial, finial }).top;
  } else if (roofType === "flat") {
    for (const [x, z] of cs) b.set([x, top, z], block);
    if (o.battlements !== false) battlements(b, { fp, y: top + 1, block: typeof block === "string" ? block : b.st.masonry });
    peak = top + 2;
  }
  // 楼层之间的螺旋楼梯：塔心 3×3 盘旋上升（外面再留一圈走道），每层楼板被楼梯穿过处自动开洞
  let stairs = false;
  if (lastFloor && o.stairs !== false) {
    const inner = new Set(cs.filter(c => !rc.has(c.join(","))).map(c => c.join(",")));
    const n = cs.length, mx = Math.round(cs.reduce((a, c) => a + c[0], 0) / n), mz = Math.round(cs.reduce((a, c) => a + c[1], 0) / n);
    let fits = true;
    for (let dx = -2; dx <= 2 && fits; dx++) for (let dz = -2; dz <= 2; dz++) if (!inner.has(`${mx + dx},${mz + dz}`)) { fits = false; break; }
    if (fits) { spiralStair(b, { center: [mx, mz], y: o.y, to: lastFloor }); stairs = true; }
    else if (o.stairs) b.issue("tower_stairs", `塔内太窄放不下螺旋楼梯（塔心要 5×5 的空地），上层楼板走不上去：加大 r，或在塔外接楼梯`);
  }
  return { top, peakY: peak, cells: cs, stairs };
}

export interface SpiralOptions { center: V2; y: number; to: number; r?: number; block?: string; core?: string; clockwise?: boolean }
/** 螺旋楼梯：中心柱 + 绕柱一圈圈上升的台阶（每级升 1），台阶上方自动清出净空（穿过楼板即开洞） */
export function spiralStair(b: B, o: SpiralOptions) {
  const r = Math.max(1, o.r ?? 1), stair = o.block ?? woodPart(b.st.wood, "stairs"), core = o.core ?? b.st.post, [cx, cz] = o.center;
  // 外圈格（方环）按顺/逆时针排序
  const loop: V2[] = [];
  for (let i = -r; i < r; i++) loop.push([cx + i, cz - r]);
  for (let i = -r; i < r; i++) loop.push([cx + r, cz + i]);
  for (let i = r; i > -r; i--) loop.push([cx + i, cz + r]);
  for (let i = r; i > -r; i--) loop.push([cx - r, cz + i]);
  if (o.clockwise === false) loop.reverse();
  const steps = o.to - o.y;
  for (let y = o.y; y <= o.to + 2; y++) for (let dx = -r + 1; dx <= r - 1; dx++) for (let dz = -r + 1; dz <= r - 1; dz++) b.set([cx + dx, y, cz + dz], core, isAxis(core) ? { axis: "y" } : undefined);
  for (let i = 0; i < steps; i++) {
    const [x, z] = loop[i % loop.length], [nx, nz] = loop[(i + 1) % loop.length], y = o.y + i;
    for (let h = 1; h <= 3; h++) b.set([x, y + h, z], null);
    const dx = Math.sign(nx - x), dz = Math.sign(nz - z);
    const facing: Dir = dx > 0 ? "east" : dx < 0 ? "west" : dz > 0 ? "south" : "north";
    b.set([x, y, z], stair, { facing, half: "bottom" });
    // 方环四角的台阶与中心柱、前后台阶都只是斜着挨：下面垫一块倒置台阶当梯梁，和前一级面相接
    if (Math.abs(x - cx) === r && Math.abs(z - cz) === r && b.isEmpty([x, y - 1, z])) b.set([x, y - 1, z], stair, { facing: OPPOSITE[facing], half: "top" });
  }
  const last = loop[steps % loop.length];
  return { top: o.to, exit: last };
}

export interface StoneBridgeOptions {
  from: V2; to: V2;
  /** 桥面 y（两端与中间同高） */
  y: number; width?: number;
  /** 拱数，默认约每 9 格一拱 */
  spans?: number; block?: string;
  /** 两侧护墙（矮墙 + 压顶），false 不要 */
  parapet?: string | false;
}
/** 石拱桥：平桥面 + 桥墩 + 半圆/弧形拱洞（拱腹到桥面之间为拱肩实砌），桥墩一直砌到地面/水底 */
export function stoneBridge(b: B, o: StoneBridgeOptions) {
  const [ax, az] = o.from, [cx, cz] = o.to;
  if (ax !== cx && az !== cz) { b.issue("bad_bridge", "bridge 的 from/to 需要轴对齐"); return null; }
  const alongX = az === cz, sgn = Math.sign(alongX ? cx - ax : cz - az) || 1, L = Math.abs(alongX ? cx - ax : cz - az);
  const W = Math.max(1, o.width ?? 3), hw = Math.floor((W - 1) / 2), block = o.block ?? b.st.masonry;
  const n = Math.max(1, o.spans ?? Math.round(L / 9)), piers = Array.from({ length: n + 1 }, (_, i) => Math.round((i * L) / n));
  const at = (t: number, w: number): V2 => (alongX ? [ax + sgn * t, az + w] : [ax + w, az + sgn * t]);
  for (let t = 0; t <= L; t++) {
    const k = Math.min(n - 1, piers.findIndex((p, i) => i < n && t >= p && t <= piers[i + 1]));
    const p0 = piers[Math.max(0, k)], p1 = piers[Math.max(0, k) + 1], r = (p1 - p0) / 2, u = t - p0;
    const isPier = piers.includes(t);
    // 拱腹高度：半圆，顶点在桥面下 2 格
    const intrados = isPier ? Infinity : o.y - 2 - (r - Math.sqrt(Math.max(0, r * r - (u - r) * (u - r))));
    for (let w = -hw; w <= W - 1 - hw; w++) {
      const [x, z] = at(t, w), g = b.groundY(x, z, o.y - 1) ?? o.y - 12;
      b.set([x, o.y, z], block);
      for (let y = o.y - 1; y > g; y--) { if (!isPier && y < intrados - 0.01) break; b.set([x, y, z], block); }
      if (isPier) for (let y = g; y > g - 2; y--) b.set([x, y, z], block); // 桥墩埋入一点
    }
    if (o.parapet !== false) for (const w of [-hw - 1, W - hw]) {
      const [x, z] = at(t, w);
      b.set([x, o.y, z], block); b.set([x, o.y + 1, z], o.parapet ?? familyOf(b, block, "wall"));
    }
  }
  return { length: L, piers, topY: o.y };
}

export interface ShipOptions {
  /** 船中心（水面上）与船头朝向 */
  at: V2; facing?: Dir;
  /** 水线 y（默认取该处水面） */
  y?: number; length?: number; beam?: number; masts?: number;
  wood?: string; sail?: string;
}
/** 方块船：尖船首、圆船尾的船壳（水线下也封闭），甲板、桅杆、帆、船首斜桅 */
export function ship(b: B, o: ShipOptions) {
  const L = Math.max(9, o.length ?? 21), beam = Math.max(5, o.beam ?? 7), facing = o.facing ?? "north", wood = o.wood ?? b.st.wood;
  const y0 = o.y ?? (b as any).fluidY(o.at[0], o.at[1]) ?? b.groundY(o.at[0], o.at[1]) ?? 0;
  const [fx, fz] = DIR_VEC[facing], [rx, rz] = DIR_VEC[CW[facing]];
  const P = (s: number, w: number, y: number): V3 => [o.at[0] + fx * s + rx * w, y, o.at[1] + fz * s + rz * w];
  const half = (L - 1) / 2, planks = woodPart(wood, "planks"), log = woodPart(wood, "log"), keel = y0 - 2, deck = y0 + 1;
  const before = new Set(b.world.blocks.keys());
  return b.aloft(() => {
  // 与船开工前就有的构件（码头、岸边建筑、别的船）重叠的格：船照建，但报 ship_collision，便于下一轮挪开
  const hits: V3[] = [];
  const set = (p: V3, blk: string | null, props?: Record<string, string>) => {
    const w = b.toWorld(...p), cur = b.get(p);
    if (cur && before.has(key(...w)) && !b.isTerrainAt(p) && !/water|lava|seagrass|kelp|lily_pad/.test(cur)) hits.push(p);
    b.set(p, blk, props);
  };
  // 每个站位（沿船长 s）的半宽：船首收尖，船尾略收
  const hwAt = (s: number, y: number) => {
    const t = s / half; // -1 船尾 … 1 船首
    const plan = t > 0 ? 1 - t * t * t : 1 - 0.55 * t * t;
    const sec = 1 - 0.35 * Math.max(0, (deck - y) / (deck - keel)); // 越往下越窄
    return Math.max(0, ((beam - 1) / 2) * plan * sec);
  };
  const vol: V3[] = [];
  for (let s = -Math.floor(half); s <= Math.ceil(half); s++) for (let y = keel; y <= deck + 1; y++) {
    const hw = Math.round(hwAt(s, Math.min(y, deck)));
    for (let w = -hw; w <= hw; w++) {
      if (y <= deck) vol.push(P(s, w, y));
      // 船壳：两舷、船底、首尾两端（相邻站位更窄处也要封口）
      const shell = Math.abs(w) === hw || y === keel || Math.abs(w) > Math.round(hwAt(s + 1, Math.min(y, deck))) || Math.abs(w) > Math.round(hwAt(s - 1, Math.min(y, deck))) || Math.abs(s) === Math.ceil(half) || Math.abs(s) === Math.floor(half);
      if (y === deck) set(P(s, w, y), Math.abs(w) === hw ? log : planks, Math.abs(w) === hw ? { axis: fx ? "x" : "z" } : undefined);
      else if (y === deck + 1) { if (Math.abs(w) === hw) set(P(s, w, y), woodPart(wood, "fence")); }
      else set(P(s, w, y), shell ? planks : null);
    }
  }
  const masts = Math.max(1, Math.min(3, o.masts ?? 2)), H = Math.round(L * 0.8), sail = o.sail ?? "white_wool";
  for (let i = 0; i < masts; i++) {
    const s = Math.round(-half * 0.5 + ((i + 0.5) / masts) * half * 1.2 - half * 0.1);
    for (let y = deck + 1; y <= deck + H - i * 3; y++) set(P(s, 0, y), log, { axis: "y" });
    const sw = Math.max(1, Math.round(((beam - 1) / 2) * 0.9 + 1) - i), top = deck + H - i * 3 - 1, bottom = deck + Math.round(H * 0.35);
    // 帆挂在横桁前一格，顶行与横桁面相接
    const sailCells: V3[] = [];
    for (let y = bottom; y <= top; y++) for (let w = -sw; w <= sw; w++) if (w !== 0) { set(P(s + 1, w, y), sail); sailCells.push(P(s + 1, w, y)); }
    b.part("thruster", { at: P(s, 0, deck + 1), cells: sailCells, name: "帆", data: { facing, sail: sailCells.length, self: true } });
    for (let w = -sw - 1; w <= sw + 1; w++) if (w !== 0) set(P(s, w, top), log, { axis: fx ? "z" : "x" });
  }
  // 船首斜桅：阶梯上扬，每级补一格保证面相接
  for (let k = 1; k <= Math.round(L / 6); k++) for (let y = deck + 1 + Math.floor((k - 1) / 2); y <= deck + 1 + Math.floor(k / 2); y++) set(P(Math.ceil(half) + k, 0, y), woodPart(wood, "fence"));
  b.part("hull", { at: P(0, 0, deck), cells: vol, data: { deck: b.toWorld(0, deck, 0)[1], facing, length: L, beam } });
  if (hits.length) b.issue("ship_collision", `ship 与已有构件重叠 ${hits.length} 格（如 [${hits[0].join(",")}]）：把船挪开（船宽 ${beam}、长 ${L}，帆比船宽两侧各多约 1 格）`);
  return { deck, length: L };
  });
}
