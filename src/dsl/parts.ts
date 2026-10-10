// 由「分段曲线」（profile.ts）推广出来的构件：拱桥、崖壁剖面。
import type { Builder, V2 } from "./builder.js";
import { type Dir } from "../core/state.js";
import { profile, SEG_RATE, type RoofStyle, type Seg } from "./profile.js";
import { roofMaterial, type RoofMaterial } from "./roof.js";

export interface BridgeOptions {
  /** 两端桥头的位置（需轴对齐）；桥面在两端的高度为 y */
  from: V2; to: V2; y: number;
  /** 桥宽（格），默认 3；以 from→to 连线为中心 */
  width?: number;
  /** 拱高：桥面中央比两端高多少格，默认跨度的 1/5；0 为平桥 */
  rise?: number;
  /** 拱的曲线风格：两端陡、中央缓（与屋面相反）；默认 song */
  style?: RoofStyle;
  segs?: Seg[];
  /** 桥面材料族（同 roof.material），默认 spruce */
  material?: string | RoofMaterial;
  /** 拱身（桥面之下）的材料，默认桥面整块 */
  body?: string;
  /** 拱身厚度（格），默认 2；拱腹同样沿曲线，桥下留出拱洞 */
  thickness?: number;
  /** 栏杆方块，false 为不设 */
  railing?: string | false;
  /** 栏杆柱（每 posts 格一根，高出栏杆一格），默认不设 */
  post?: string; posts?: number;
}

type B = Builder & { validatorKnows(n: string): boolean };

/** 拱桥：桥面按举折曲线从两端（陡）升到中央（缓），楼梯/台阶/整块自动选择，拱身随形、下方留洞 */
export function buildBridge(b: B, o: BridgeOptions) {
  const [ax, az] = o.from, [cx, cz] = o.to;
  if (ax !== cx && az !== cz) { b.issue("bad_bridge", "bridge 的 from/to 需要轴对齐"); return null; }
  const alongX = az === cz, sgn = Math.sign(alongX ? cx - ax : cz - az) || 1;
  const L = Math.abs(alongX ? cx - ax : cz - az), W = Math.max(1, o.width ?? 3), hw = Math.floor((W - 1) / 2);
  const mat = roofMaterial(b, o.material ?? b.st.wood), body = o.body ?? mat.full, thick = Math.max(1, o.thickness ?? 2);
  const rise = o.rise ?? Math.max(1, Math.round(L / 5));
  // 从桥中央（缓）向桥头（陡）量：高度 = rise − 剖面高度
  const half = Math.ceil(L / 2) + 1;
  const P = profile({ cells: half, rise, style: o.style ?? "song", segs: o.segs, zones: { start: Math.max(1, Math.round(half * 0.3)) } });
  const scale = P.total > 0 ? rise / P.total : 0;
  const hAt = (t: number) => { // t: 0..L 从 from 起
    const dc = Math.round(Math.abs(t - L / 2));
    const i = Math.min(P.heights.length - 1, dc);
    return Math.round((rise - P.heights[i] * scale) * 2) / 2;
  };
  const at = (t: number, w: number): [number, number] => (alongX ? [ax + sgn * t, az + w] : [ax + w, az + sgn * t]);
  const upDir = (t: number): Dir => {
    const toCenter = t < L / 2 ? sgn : -sgn;
    return alongX ? (toCenter > 0 ? "east" : "west") : toCenter > 0 ? "south" : "north";
  };
  const surf = (t: number) => o.y + 1 + hAt(t) - hAt(0); // 桥面表面高度（两端 = y+1）
  for (let t = 0; t <= L; t++) {
    const s = surf(t), cellY = Number.isInteger(s) ? s - 1 : Math.floor(s), halfStep = !Number.isInteger(s);
    const nb = Math.min(t > 0 ? surf(t - 1) : s, t < L ? surf(t + 1) : s);
    // 朝桥心方向下一格升高 ≥1 时用楼梯（踏步），半格用台阶
    const inward = t < L / 2 ? t + 1 : t - 1;
    const steep = !halfStep && Math.abs(t - L / 2) > 0.5 && surf(inward) - s >= 1;
    for (let w = -hw; w <= W - 1 - hw; w++) {
      const [x, z] = at(t, w);
      if (steep) b.set([x, cellY, z], mat.stairs, { facing: upDir(t), half: "bottom" });
      else if (halfStep) b.set([x, cellY, z], mat.slab, { type: "bottom" });
      else b.set([x, cellY, z], mat.full);
      // 拱身：向下补到与邻列接触，再加 thick 格厚度
      const bottom = Math.min(cellY - 1, Math.ceil(nb) - 2) - (thick - 1);
      for (let y = cellY - 1; y >= bottom; y--) b.set([x, y, z], body);
    }
    if (o.railing !== false) {
      const rail = o.railing ?? `${mat.slab.replace(/_slab$/, "")}_fence`;
      const railBlock = b.validatorKnows(rail) ? rail : "spruce_fence";
      for (const w of [-hw, W - 1 - hw]) {
        const [x, z] = at(t, w);
        const isPost = o.post && (t % (o.posts ?? 4) === 0 || t === L);
        b.set([x, cellY + 1, z], isPost ? o.post! : railBlock);
        if (isPost) b.set([x, cellY + 2, z], o.post!);
      }
    }
  }
  return { length: L, rise, topY: surf(Math.round(L / 2)) };
}

export interface CliffOptions {
  /** 总高差（格） */
  height: number;
  /** 水平宽度（格）：从坡脚到坡顶 */
  width: number;
  /** 各段占比：坡脚缓坡、崖面、坡顶圆角，默认 0.3 / 0.45 / 0.25 */
  foot?: number; crest?: number;
}

/**
 * 崖壁剖面：坡脚由缓到陡（②→⑤）、崖面近乎垂直、坡顶再由陡到缓圆角收头，相邻段只差一级。
 * 返回 d → 高度（d 为从坡脚起的水平距离，<0 为 0，>width 为 height），可直接用在 terrain 的 height 函数里。
 */
export function cliffProfile(o: CliffOptions): (d: number) => number {
  const W = Math.max(3, Math.round(o.width)), H = o.height;
  const nf = Math.max(1, Math.round(W * (o.foot ?? 0.3))), nc = Math.max(1, Math.round(W * (o.crest ?? 0.25)));
  const nm = Math.max(1, W - nf - nc);
  // 坡脚 2→5 递增、崖面为「超陡」、坡顶 5→2 递减
  const ramp = (n: number, up: boolean): number[] => Array.from({ length: n }, (_, i) => {
    const k = n === 1 ? 1 : i / (n - 1);
    const seg = Math.round(2 + 3 * (up ? k : 1 - k)) as Seg;
    return SEG_RATE[seg] / 2;
  });
  const foot = ramp(nf, true), crest = ramp(nc, false);
  const rest = H - foot.reduce((a, c) => a + c, 0) - crest.reduce((a, c) => a + c, 0);
  const face = Array(nm).fill(Math.max(2, rest / nm));
  const rates = [...foot, ...face, ...crest];
  const sum = rates.reduce((a, c) => a + c, 0);
  const cum = [0];
  for (const r of rates) cum.push(cum[cum.length - 1] + (r * H) / sum);
  return (d: number) => {
    if (d <= 0) return 0;
    if (d >= W) return H;
    const i = Math.floor(d), f = d - i;
    return cum[i] + (cum[i + 1] - cum[i]) * f;
  };
}
