// 屋顶：按「举折」分段曲线（profile.ts）逐格给出半格精度的高度，再按屋段选择整块/台阶/楼梯，朝向自动计算。
import type { Builder, Rect, V2 } from "./builder.js";
import { DIR_VEC, type Dir } from "../core/state.js";
import { profile, type RoofStyle, type Seg } from "./profile.js";

export interface RoofMaterial { stairs: string; slab: string; full: string }

export interface RoofOptions {
  /** 墙体外轮廓（屋檐在此基础上外挑 overhang） */
  rect: Rect;
  /** 墙线处屋面方块的 y（通常 = 墙顶 y + 1）；出檐部分会按坡度低于它 */
  y: number;
  type?: "gable" | "hip" | "irimoya" | "shed" | "pyramid" | "flat";
  /** 屋脊方向，默认沿长边 */
  ridge?: "x" | "z";
  /** 平均坡度：总升高 / 水平半跨。默认按 style（tang 0.45 … qing 0.85）；无 style 时为 1 */
  pitch?: number;
  overhang?: number;
  /**
   * 举折风格：屋面由「起步区(檐口→外柱) → 缓冲区(外柱→内柱) → 冲刺区(内柱→脊)」逐级变陡，相邻屋段只差一级。
   * tang/song：舒展平缓、出檐远；japanese：深出檐、陡收脊；ming/qing：冲刺区长、高耸峻拔。
   * 不设 style 且不设 curve 时为直坡（普通双坡/四坡）。
   */
  style?: RoofStyle;
  /** 三区边界（从外挑后的檐口量起的格数）：outer=外柱（默认 overhang），inner=内柱 */
  columns?: { outer?: number; inner?: number };
  /** 直接指定逐格屋段（1..6，从檐口到脊），高级用法 */
  segs?: Seg[];
  /** 旧参数：0..1 凹曲程度，未设 style 时映射为 auto 风格 */
  curve?: number;
  /** 翼角起翘高度（格），只作用于四角附近 */
  cornerLift?: number;
  /** irimoya：山墙距两端屋檐的水平距离，默认短跨的 1/3 */
  gableInset?: number;
  /** 材料：木材/石材族名（"dark_oak"、"stone_brick"…）或显式 {stairs,slab,full} */
  material?: string | RoofMaterial;
  /** 山墙三角面的方块，默认 material.full */
  gableBlock?: string;
  /** 屋脊加高层数（大棟），0 表示不加 */
  ridgeHeight?: number;
  ridgeBlock?: string;
  /** 屋面厚度（格） */
  thickness?: number;
  /** 屋脊两端加高的格数（鬼瓦/鸱尾式收头），默认 gable/irimoya/hip 为 1 */
  ridgeEnds?: number;
  /** 檐口封边：最外一圈屋檐的底层换成该方块，形成与屋面对比的檐口线（如 "stripped_spruce_log"、"spruce_planks"） */
  fascia?: string;
  /** 山墙三角面向内退进的格数（形成出际阴影），irimoya 默认 1，gable 默认 0 */
  gableRecess?: number;
  /**
   * 檐下椽子（垂木）：在出檐下方每隔一格排一根，从墙线伸到檐口，形成檐下的层次与阴影。
   * 传方块名（"spruce_trapdoor"、"stripped_spruce_log"、"spruce_slab"…）；true = 用 fascia 同族木材的活板门
   */
  rafters?: string | boolean;
  /** shed 单坡时升高的方向 */
  rise?: Dir;
}

export function roofMaterial(b: Builder & { validatorKnows(n: string): boolean }, m: string | RoofMaterial | undefined): RoofMaterial {
  if (m && typeof m === "object") return m;
  const fam = m ?? "dark_oak";
  const full = [`${fam}_planks`, `${fam}s`, fam, `${fam}_block`].find(n => b.validatorKnows(n)) ?? `${fam}_planks`;
  return { stairs: `${fam}_stairs`, slab: `${fam}_slab`, full };
}

export function buildRoof(b: Builder & { validatorKnows(n: string): boolean }, o: RoofOptions) {
  const type = o.type ?? "gable", ov = o.overhang ?? 1, curve = o.curve ?? 0;
  const thick = Math.max(1, o.thickness ?? 1), mat = roofMaterial(b, o.material);
  const [[ax, az], [bx, bz]] = o.rect;
  const X1 = Math.min(ax, bx) - ov, X2 = Math.max(ax, bx) + ov, Z1 = Math.min(az, bz) - ov, Z2 = Math.max(az, bz) + ov;
  const ridge = o.ridge ?? (X2 - X1 >= Z2 - Z1 ? "x" : "z");
  // 统一到「屋脊沿 u 轴」的坐标：u 沿屋脊，v 跨越
  const U1 = ridge === "x" ? X1 : Z1, U2 = ridge === "x" ? X2 : Z2, V1 = ridge === "x" ? Z1 : X1, V2 = ridge === "x" ? Z2 : X2;
  const toXZ = (u: number, v: number): V2 => (ridge === "x" ? [u, v] : [v, u]);
  const Dv = (V2 - V1) / 2, Du = (U2 - U1) / 2;
  // irimoya 山墙位置：从外挑后的端部屋檐量起。举折屋面檐侧平缓，山墙要退到半跨的 0.6 左右，
  // 端部四坡才能升到一定高度，不会变成一圈平台
  const inset = o.gableInset !== undefined ? o.gableInset + ov : Math.max(2, Math.round(Dv * 0.6));

  // 举折剖面：檐口(d=0)到屋脊的逐格高度
  const shedSpan = o.rise === "east" || o.rise === "west" ? X2 - X1 : Z2 - Z1;
  const cells = (type === "shed" ? shedSpan : Math.floor(Dv)) + 1;
  const straight = !o.style && !o.segs && curve <= 0;
  const pitch = o.pitch ?? (straight ? 1 : undefined);
  const P = straight
    ? profile({ cells, segs: Array(cells).fill(nearestSeg(pitch!)) })
    : profile({
      cells, style: o.style ?? "auto", segs: o.segs,
      rise: pitch !== undefined ? pitch * (cells - 1) : undefined,
      zones: { start: o.columns?.outer ?? ov, buffer: o.columns?.inner !== undefined ? o.columns.inner - (o.columns.outer ?? ov) : undefined },
    });
  if (P.violations.length) b.warn(`roof.segs 在第 ${P.violations.join(",")} 格出现跳级或下降（会形成「骨折」），建议相邻屋段只差一级`);
  // 翼角起翘：沿檐口从中段到角部按缓→较缓→较陡递进（同样遵守相邻只差一级）
  const lift = o.cornerLift ?? 0, R = Math.max(3, Math.round(Math.min(Du, Dv) * 0.8));
  const LP = lift > 0 ? profile({ cells: R, rise: lift, style: "tang", zones: { start: 1 } }) : null;

  /** 该格到檐口的距离（格），决定取剖面的哪一格 */
  const dist = (u: number, v: number): number | null => {
    if (u < U1 || u > U2 || v < V1 || v > V2) return null;
    const du = Math.min(u - U1, U2 - u), dv = Math.min(v - V1, V2 - v);
    switch (type) {
      case "flat": return 0;
      case "shed": {
        const [rx, rz] = DIR_VEC[o.rise ?? "north"], [x, z] = toXZ(u, v);
        return rx ? (rx > 0 ? x - X1 : X2 - x) : rz > 0 ? z - Z1 : Z2 - z;
      }
      case "hip": case "pyramid": return Math.min(du, dv);
      case "irimoya": return du < inset ? Math.min(du, dv) : dv;
      default: return dv;
    }
  };
  const segAt = (u: number, v: number) => P.segs[Math.min(P.segs.length - 1, dist(u, v) ?? 0)];
  // 高度场（相对 y，半格精度）；null 表示此处无屋顶
  const H = (u: number, v: number, withLift = true): number | null => {
    const d = dist(u, v);
    if (d === null) return null;
    let h = type === "flat" ? 0 : P.heights[Math.min(d, P.heights.length - 1)];
    if (withLift && LP) {
      // 只抬出檐部分：离檐口越远抬得越少，到墙线归零；屋面上部不受影响，避免整片角部起伏成噪点
      const eu = Math.min(u - U1, U2 - u), ev = Math.min(v - V1, V2 - v);
      const m = Math.max(eu, ev), e = Math.min(eu, ev);
      if (m < R && e < ov) h += Math.floor(LP.heights[R - 1 - m] * (1 - e / ov) * 2) / 2;
    }
    return h;
  };

  const inGable = (u: number) => Math.min(u - U1, U2 - u) >= inset;
  // y 是墙线处的屋面高度：整个曲面下移「墙线处的高度」，出檐部分自然低于墙顶、压住墙体
  const wallOff = type === "flat" ? 0 : P.heights[Math.min(ov, P.heights.length - 1)];
  const q = (u: number, v: number): number | null => {
    const h = H(u, v);
    return h === null ? null : o.y + 1 + h - wallOff;
  };

  const tops = new Map<string, number>(), bottoms = new Map<string, number>();
  const K = (u: number, v: number) => `${u},${v}`;
  for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
    const s = q(u, v)!;
    const cellY = Number.isInteger(s) ? s - 1 : Math.floor(s);
    tops.set(K(u, v), cellY);
  }

  // 连续梯度（用于选楼梯朝向与陡缓），边界处单侧差分
  // 朝向只看不含起翘的基础曲面，否则翼角附近楼梯朝向会乱跳
  const grad = (u: number, v: number): [number, number] => {
    const h0 = H(u, v, false)!;
    const hu1 = H(u + 1, v, false), hu0 = H(u - 1, v, false), hv1 = H(u, v + 1, false), hv0 = H(u, v - 1, false);
    const gu = hu1 !== null && hu0 !== null ? (hu1 - hu0) / 2 : hu1 !== null ? hu1 - h0 : hu0 !== null ? h0 - hu0 : 0;
    const gv = hv1 !== null && hv0 !== null ? (hv1 - hv0) / 2 : hv1 !== null ? hv1 - h0 : hv0 !== null ? h0 - hv0 : 0;
    return [gu, gv];
  };
  const uvDir = (du: number, dv: number): Dir => {
    const [x, z] = ridge === "x" ? [du, dv] : [dv, du];
    return Math.abs(x) >= Math.abs(z) ? (x > 0 ? "east" : "west") : z > 0 ? "south" : "north";
  };

  for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
    const s = q(u, v)!, [x, z] = toXZ(u, v);
    const half = !Number.isInteger(s), cellY = tops.get(K(u, v))!;
    // 邻列表面的最低高度：本列需向下补到该高度，否则半格高差处会漏缝
    let lowestNbSurface = s;
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      // irimoya 四坡/山墙交界处不向下补，否则会在山墙前筑起一堵墙把山墙挡住
      if (type === "irimoya" && inGable(u) !== inGable(u + du)) continue;
      const n = q(u + du, v + dv);
      if (n !== null) lowestNbSurface = Math.min(lowestNbSurface, n);
    }
    const [gu, gv] = grad(u, v), slope = Math.hypot(gu, gv);
    let top: string, props: Record<string, string> | undefined;
    if (type === "flat") top = mat.slab;
    else if (slope >= 0.25 && (segAt(u, v) >= 5 || (slope >= 0.9 && segAt(u, v) >= 4))) {
      // 陡：楼梯朝上坡方向；戗脊（两向坡度相当）时取跨向，拐角形状由 finalize 自动算
      const f = Math.abs(gu) > Math.abs(gv) * 1.05 ? uvDir(Math.sign(gu), 0) : uvDir(0, Math.sign(gv) || 1);
      top = mat.stairs; props = { facing: f, half: "bottom" };
    } else if (half) { top = mat.slab; props = { type: "bottom" }; }
    else top = mat.full;
    b.set([x, cellY, z], top, props);
    // 向下补到比最低邻列表面再低 1 格：保证相邻列面接触（不漏缝、不被判为悬空）、檐口能压住墙顶
    // 山墙边（破风）只补到刚好接触，并换成封边材料，否则会形成一条厚厚的瓦面竖带挡住山墙
    const barge = (type === "gable" && (u === U1 || u === U2)) || (type === "irimoya" && inGable(u) && (!inGable(u - 1) || !inGable(u + 1)));
    const bottom = Math.min(cellY - thick + 1, Math.ceil(lowestNbSurface) - (barge ? 1 : 2));
    for (let y = cellY - 1; y >= bottom; y--) b.set([x, y, z], barge && o.fascia ? o.fascia : mat.full, barge && o.fascia ? axisProps(o.fascia, "y") : undefined);
    bottoms.set(K(u, v), bottom);
    // 檐口封边：最外一圈的最底层换成封边方块
    if (o.fascia && bottom < cellY && (u === U1 || u === U2 || v === V1 || v === V2)) {
      const alongU = v === V1 || v === V2, axis = (alongU ? ridge === "x" : ridge !== "x") ? "x" : "z";
      b.set([x, bottom, z], o.fascia, axisProps(o.fascia, axis));
    }
  }

  // 檐下椽子：出檐下方沿檐口隔一格一根，方向垂直于檐口（转角处不放）
  if (o.rafters && type !== "flat") {
    const rb = typeof o.rafters === "string" ? o.rafters : rafterBlock(o.fascia, mat);
    const wx1 = Math.min(ax, bx), wx2 = Math.max(ax, bx), wz1 = Math.min(az, bz), wz2 = Math.max(az, bz);
    for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
      const [x, z] = toXZ(u, v);
      const outX = x < wx1 || x > wx2, outZ = z < wz1 || z > wz2;
      if (outX === outZ) continue; // 墙内或转角
      const along = outX ? z : x;
      if (((along % 2) + 2) % 2 !== 0) continue;
      const y = bottoms.get(K(u, v))! - 1;
      if (!b.isEmpty([x, y, z])) continue;
      b.set([x, y, z], rb, rafterProps(rb, outX ? "x" : "z"));
    }
  }

  // 山墙
  const gable = o.gableBlock ?? mat.full;
  const gableAt = (u: number, from: (v: number) => number, vPad: number) => {
    for (let v = V1 + vPad; v <= V2 - vPad; v++) {
      const [x, z] = toXZ(u, v);
      const topY = tops.get(K(u, v))!;
      for (let y = from(v); y < topY; y++) b.set([x, y, z], gable);
    }
  };
  const rec = Math.max(0, o.gableRecess ?? (type === "irimoya" ? 1 : 0));
  if (type === "gable") {
    // 山墙只在墙体范围内（不伸进出檐），从墙顶上一层（= y）起
    for (const u of [U1 + ov + rec, U2 - ov - rec]) gableAt(u, () => o.y, ov);
  } else if (type === "irimoya") {
    // 四坡面继续延伸到退进的山墙脚下（填满退进区的底），山墙从该四坡面之上起砌
    const hipTop = (u: number, v: number) => {
      const du = Math.min(u - U1, U2 - u), dv = Math.min(v - V1, V2 - v);
      const sq = o.y + 1 + P.heights[Math.min(Math.min(du, dv), P.heights.length - 1)] - wallOff;
      return { cellY: Number.isInteger(sq) ? sq - 1 : Math.floor(sq), half: !Number.isInteger(sq) };
    };
    for (const side of [1, -1]) {
      const g = side > 0 ? U1 + inset + rec : U2 - inset - rec;
      for (let i = 0; i <= rec; i++) {
        const u = g - side * i;
        for (let v = V1 + 1; v < V2; v++) {
          const [x, z] = toXZ(u, v), ht = hipTop(u, v);
          if (ht.cellY >= tops.get(K(u, v))!) continue;
          b.set([x, ht.cellY, z], ht.half ? mat.slab : mat.full, ht.half ? { type: "bottom" } : undefined);
          b.set([x, ht.cellY - 1, z], mat.full);
        }
      }
      // 退进 rec 格：山墙前留出一道阴影，屋面边缘像出际（破风）
      gableAt(g, v => hipTop(g, v).cellY + 1, 1);
    }
  }

  // 屋脊
  const rh = o.ridgeHeight ?? (type === "flat" || type === "shed" ? 0 : 1);
  const peaks: [number, number, number][] = [];
  if (rh > 0) {
    const rb = o.ridgeBlock ?? mat.full, maxTop = Math.max(...tops.values());
    for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
      const cy = tops.get(K(u, v))!;
      if (cy < maxTop) continue; // 屋脊只在最高处（平缓的檐口段也会出现局部「峰」）
      const isPeak = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([du, dv]) => {
        const n = tops.get(K(u + du, v + dv));
        return n === undefined || n <= cy;
      }) && (type === "pyramid" || Math.abs(v - (V1 + V2) / 2) <= 0.5);
      if (!isPeak) continue;
      const [x, z] = toXZ(u, v);
      for (let i = 1; i <= rh; i++) b.set([x, cy + i, z], i === rh ? mat.slab : rb, i === rh ? { type: "bottom" } : undefined);
      peaks.push([u, v, cy]);
    }
  }
  // 屋脊两端收头：加高并向外挑出一格倒置楼梯，形成鬼瓦式的起翘
  // 屋脊太短（小四坡顶）时不做收头，否则两端鬼瓦会叠成 U 形
  const ridgeLen = peaks.length ? Math.max(...peaks.map(p => p[0])) - Math.min(...peaks.map(p => p[0])) + 1 : 0;
  const ends = o.ridgeEnds ?? (rh > 0 && type !== "pyramid" && ridgeLen >= 5 ? 1 : 0);
  if (ends > 0 && peaks.length) {
    const uMin = Math.min(...peaks.map(p => p[0])), uMax = Math.max(...peaks.map(p => p[0]));
    const rb = o.ridgeBlock ?? mat.full;
    for (const [u, v, cy] of peaks) {
      if (u !== uMin && u !== uMax) continue;
      const [x, z] = toXZ(u, v), out = u === uMin ? -1 : 1;
      for (let i = 1; i <= rh + ends; i++) b.set([x, cy + i, z], rb);
      const [fx, fz] = toXZ(u + out, v);
      b.set([fx, cy + rh + ends, fz], mat.stairs, { facing: uvDir(-out, 0), half: "top" });
    }
  }
  const peak = Math.max(...tops.values());
  return { eaveRect: [[X1, Z1], [X2, Z2]] as Rect, ridge, peakY: peak + rh + ends };
}

/** 原木类封边沿屋檐方向放倒 */
function axisProps(block: string, axis: "x" | "y" | "z"): Record<string, string> | undefined {
  return /(_log|_wood|_stem|_hyphae)$/.test(block.replace(/\[.*$/, "")) ? { axis } : undefined;
}

/** 直坡：把坡度映射到最接近的屋段 */
function nearestSeg(pitch: number): Seg {
  const rates: [Seg, number][] = [[1, 0], [2, 0.25], [3, 0.5], [4, 0.75], [5, 1], [6, 2]];
  return rates.reduce((best, r) => (Math.abs(r[1] - pitch) < Math.abs(best[1] - pitch) ? r : best))[0];
}

/** 椽子默认用封边同族木材的上半台阶（实心、半格厚，侧看是一排椽头） */
function rafterBlock(fascia: string | undefined, mat: RoofMaterial): string {
  const m = fascia?.match(/^(?:minecraft:)?(?:stripped_)?(\w+?)_(?:log|wood|planks|stem|hyphae)$/);
  return m ? `${m[1]}_slab` : mat.slab;
}
function rafterProps(block: string, axis: "x" | "z"): Record<string, string> | undefined {
  const n = block.replace(/\[.*$/, "");
  if (n.endsWith("_slab")) return { type: "top" };
  if (n.endsWith("_trapdoor")) return { half: "top" };
  return axisProps(block, axis);
}
