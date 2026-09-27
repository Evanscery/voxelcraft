// 屋顶：先算连续高度场 h(x,z)，再量化为「半格」并选择楼梯/台阶/整块，朝向自动计算。
import type { Builder, Rect, V2 } from "./builder.js";
import { DIR_VEC, type Dir } from "../core/state.js";

export interface RoofMaterial { stairs: string; slab: string; full: string }

export interface RoofOptions {
  /** 墙体外轮廓（屋檐在此基础上外挑 overhang） */
  rect: Rect;
  /** 最低一排屋檐方块所在的 y（通常 = 墙顶 y + 1） */
  y: number;
  type?: "gable" | "hip" | "irimoya" | "shed" | "pyramid" | "flat";
  /** 屋脊方向，默认沿长边 */
  ridge?: "x" | "z";
  /** 坡度：每水平 1 格升高多少格，0.5≈27°，1=45° */
  pitch?: number;
  overhang?: number;
  /** 0..1 反翘（日式凹曲面：檐口平缓、屋脊陡） */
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
  const type = o.type ?? "gable", pitch = o.pitch ?? 1, ov = o.overhang ?? 1, curve = o.curve ?? 0;
  const thick = Math.max(1, o.thickness ?? 1), mat = roofMaterial(b, o.material);
  const [[ax, az], [bx, bz]] = o.rect;
  const X1 = Math.min(ax, bx) - ov, X2 = Math.max(ax, bx) + ov, Z1 = Math.min(az, bz) - ov, Z2 = Math.max(az, bz) + ov;
  const ridge = o.ridge ?? (X2 - X1 >= Z2 - Z1 ? "x" : "z");
  // 统一到「屋脊沿 u 轴」的坐标：u 沿屋脊，v 跨越
  const U1 = ridge === "x" ? X1 : Z1, U2 = ridge === "x" ? X2 : Z2, V1 = ridge === "x" ? Z1 : X1, V2 = ridge === "x" ? Z2 : X2;
  const toXZ = (u: number, v: number): V2 => (ridge === "x" ? [u, v] : [v, u]);
  const Dv = (V2 - V1) / 2, Du = (U2 - U1) / 2;
  // irimoya 山墙位置：从外挑后的端部屋檐量起，默认半跨的一半（下半部四坡、上半部山墙）
  const inset = o.gableInset !== undefined ? o.gableInset + ov : Math.max(2, Math.round(Dv * 0.5));
  const lift = o.cornerLift ?? 0, R = Math.max(3, Math.min(Du, Dv) * 0.8);

  // 连续高度场（相对 y）；null 表示此处无屋顶
  const H = (u: number, v: number, withLift = true): number | null => {
    if (u < U1 || u > U2 || v < V1 || v > V2) return null;
    const du = Math.min(u - U1, U2 - u), dv = Math.min(v - V1, V2 - v);
    let d: number, D: number;
    switch (type) {
      case "flat": return 0;
      case "shed": {
        const r = o.rise ?? "north";
        const [rx, rz] = DIR_VEC[r];
        const [x, z] = toXZ(u, v);
        d = rx ? (rx > 0 ? x - X1 : X2 - x) : rz > 0 ? z - Z1 : Z2 - z; D = rx ? X2 - X1 : Z2 - Z1; break;
      }
      case "hip": case "pyramid": d = Math.min(du, dv); D = Dv; break;
      case "irimoya": d = du < inset ? Math.min(du, dv) : dv; D = Dv; break;
      default: d = dv; D = Dv;
    }
    const t = D > 0 ? d / D : 0;
    let h = pitch * D * Math.pow(t, 1 + curve);
    // 翼角起翘：以角点为中心的方形衰减（沿屋檐和戗脊都平滑上翘）
    if (withLift && lift > 0) { const m = Math.max(du, dv); if (m < R) h += lift * (1 - m / R) ** 2; }
    return h;
  };

  const q = (u: number, v: number): number | null => {
    const h = H(u, v);
    return h === null ? null : o.y + 1 + Math.round(h * 2) / 2;
  };

  const tops = new Map<string, number>();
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
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = q(u + du, v + dv); if (n !== null) lowestNbSurface = Math.min(lowestNbSurface, n); }
    const [gu, gv] = grad(u, v), slope = Math.hypot(gu, gv);
    let top: string, props: Record<string, string> | undefined;
    if (type === "flat") top = mat.slab;
    else if (slope >= 0.7) {
      // 陡：楼梯朝上坡方向；戗脊（两向坡度相当）时取跨向，拐角形状由 finalize 自动算
      const f = Math.abs(gu) > Math.abs(gv) * 1.05 ? uvDir(Math.sign(gu), 0) : uvDir(0, Math.sign(gv) || 1);
      top = mat.stairs; props = { facing: f, half: "bottom" };
    } else if (half) { top = mat.slab; props = { type: "bottom" }; }
    else top = mat.full;
    b.set([x, cellY, z], top, props);
    // 向下补到比最低邻列表面再低 1 格：保证相邻列面接触（不漏缝、不被判为悬空）、檐口能压住墙顶
    const bottom = Math.min(cellY - thick + 1, Math.ceil(lowestNbSurface) - 2);
    for (let y = cellY - 1; y >= bottom; y--) b.set([x, y, z], mat.full);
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
  if (type === "gable") {
    // 山墙只在墙体范围内（不伸进出檐），从墙顶上一层（= y）起
    for (const u of [U1 + ov, U2 - ov]) gableAt(u, () => o.y, ov);
  } else if (type === "irimoya") {
    for (const [u, un] of [[U1 + inset, U1 + inset - 1], [U2 - inset, U2 - inset + 1]] as const)
      gableAt(u, v => tops.get(K(un, v))! + 1, 1);
  }

  // 屋脊
  const rh = o.ridgeHeight ?? (type === "flat" || type === "shed" ? 0 : 1);
  if (rh > 0) {
    const rb = o.ridgeBlock ?? mat.full;
    for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
      const cy = tops.get(K(u, v))!;
      const isPeak = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([du, dv]) => {
        const n = tops.get(K(u + du, v + dv));
        return n === undefined || n <= cy;
      }) && (type === "pyramid" || Math.abs(v - (V1 + V2) / 2) <= 0.5);
      if (!isPeak) continue;
      const [x, z] = toXZ(u, v);
      for (let i = 1; i <= rh; i++) b.set([x, cy + i, z], i === rh ? mat.slab : rb, i === rh ? { type: "bottom" } : undefined);
    }
  }
  const peak = Math.max(...tops.values());
  return { eaveRect: [[X1, Z1], [X2, Z2]] as Rect, ridge, peakY: peak + rh };
}
