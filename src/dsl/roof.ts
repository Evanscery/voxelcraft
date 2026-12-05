// 屋顶：按「举折」分段曲线（profile.ts）逐格给出半格精度的高度，再按屋段选择整块/台阶/楼梯，朝向自动计算。
import type { Builder, Rect, V2 } from "./builder.js";
import { DIR_VEC, type Dir } from "../core/state.js";
import { profile, type RoofStyle, type Seg } from "./profile.js";
import { bbox, boundaryDist, cells as shapeCells, centroid, isFootprint, offset, toShape, type Footprint } from "./shape.js";

export interface RoofMaterial { stairs: string; slab: string; full: string }

export interface RoofOptions {
  /** 墙体外轮廓（屋檐在此基础上外挑 overhang） */
  rect?: Rect;
  /** 非矩形平面（八角、六角、圆、任意多边形，见 shape.ts）：只支持 pyramid / hip / cone / flat；屋檐沿轮廓外挑 overhang */
  footprint?: Footprint;
  /** 顶部宝珠/尖顶：从屋顶最高点往上依次叠放的方块（如 ["gold_block", "lightning_rod"]） */
  finial?: string | string[];
  /** 多边形屋顶的戗脊：从每个檐角到顶点一道整块脊线（勾出棱锥的棱，远看才读得出八角/六角）。≤12 边默认开，可传方块；false 不要 */
  hips?: boolean | string;
  /** 墙线处屋面方块的 y（通常 = 墙顶 y + 1）；出檐部分会按坡度低于它 */
  y: number;
  /** mansard（四面折线：下段陡、上段缓）/ gambrel（两面折线，荷兰谷仓式）；cone = 圆/多边形平面上的锥顶 */
  type?: "gable" | "hip" | "irimoya" | "shed" | "pyramid" | "flat" | "cone" | "mansard" | "gambrel";
  /** 屋脊方向，默认沿长边 */
  ridge?: "x" | "z";
  /** 平均坡度：总升高 / 水平半跨。默认按举折 style（tang 0.45 … qing 0.85）；直坡时取当前风格的 pitch */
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
  /** irimoya：山墙距墙体端部的水平距离；默认让端部四坡升到屋面总高的约 36% 再起山墙（半跨的 0.36–0.52） */
  gableInset?: number;
  /** 材料：预设 "hiwada"（桧皮葺，近黑：blackstone）/ "kawara"（本瓦，深灰：deepslate_tile）/ "kokera"（柿葺：spruce），
   *  或木材/石材族名（"dark_oak"、"stone_brick"…），或显式 {stairs,slab,full} */
  material?: string | RoofMaterial;
  /** 山墙三角面的方块；不给时 irimoya 默认做木格子山墙（狐格子：深色木板 + 竖向压条），其余用 material.full */
  gableBlock?: string;
  /** 破风板（山墙斜边的封边方块），默认与屋面同材 */
  hafu?: string;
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

const PRESETS: Record<string, string> = { hiwada: "blackstone", kawara: "deepslate_tile", kokera: "spruce" };

export function roofMaterial(b: Builder & { validatorKnows(n: string): boolean }, m: string | RoofMaterial | undefined): RoofMaterial {
  if (m && typeof m === "object") return m;
  const fam = PRESETS[m ?? ""] ?? m ?? "dark_oak";
  const full = [`${fam}_planks`, `${fam}s`, fam, `${fam}_block`].find(n => b.validatorKnows(n)) ?? `${fam}_planks`;
  // 楼梯/台阶的族名：spruce → spruce_stairs；bricks → brick_stairs；copper_block / waxed_copper_block → (waxed_)cut_copper_stairs
  const stems = [fam, fam.replace(/_(block|planks)$/, ""), fam.replace(/s$/, ""), fam.replace(/_bricks$/, "_brick"), fam.replace(/_tiles$/, "_tile"),
    fam.replace(/^((?:waxed_)?(?:exposed_|weathered_|oxidized_)?)copper(_block)?$/, "$1cut_copper")];
  const pick = (form: string) => stems.map(st => `${st}_${form}`).find(n => b.validatorKnows(n));
  const stairs = pick("stairs"), slab = pick("slab");
  if (!stairs || !slab) b.warn(`屋顶材质 "${fam}" 没有对应的${!stairs ? "楼梯" : ""}${!stairs && !slab ? "和" : ""}${!slab ? "台阶" : ""}方块，改用石砖；请换一个有楼梯/台阶变体的材质，或传 {stairs, slab, full}`);
  return { stairs: stairs ?? "stone_brick_stairs", slab: slab ?? "stone_brick_slab", full };
}

export function buildRoof(b: Builder & { validatorKnows(n: string): boolean }, o: RoofOptions) {
  const ov = o.overhang ?? 1, curve = o.curve ?? 0;
  // 非矩形平面：屋檐 = 轮廓外移 overhang，屋面高度按到檐口轮廓的距离
  const fpShape = o.footprint && isFootprint(o.footprint) && !(Array.isArray(o.footprint) || "rect" in (o.footprint as any)) ? toShape(o.footprint) : null;
  let type = o.type ?? (fpShape ? "pyramid" : b.st.roofType === "pyramid" ? "hip" : b.st.roofType);
  if (fpShape && !["pyramid", "hip", "cone", "flat"].includes(type)) { b.issue("roof_shape", `roof.footprint（非矩形平面）只支持 pyramid/hip/cone/flat，${type} 改为 pyramid`); type = "pyramid"; }
  if (type === "cone") type = "pyramid"; // 圆/多边形上的 pyramid 即圆锥/多棱锥（按欧氏距离）
  const twoPitch = type === "mansard" || type === "gambrel";
  if (type === "mansard") type = "hip";
  if (type === "gambrel") type = "gable";
  const rectIn = o.rect ?? (o.footprint && (Array.isArray(o.footprint) ? o.footprint as Rect : (o.footprint as any).rect)) ?? (fpShape ? bbox(fpShape) : null);
  if (!rectIn) throw new Error("roof 需要 rect 或 footprint");
  const eaveShape = fpShape ? offset(fpShape, ov) : null;
  const eaveCells = eaveShape ? new Set(shapeCells(eaveShape).map(c => `${c[0]},${c[1]}`)) : null;
  // 格子山墙的入母屋：破风板默认用封檐木材，勾出山墙三角的轮廓
  const hafu = o.hafu ?? (type === "irimoya" && !o.gableBlock ? o.fascia : undefined);
  const thick = Math.max(1, o.thickness ?? 1), mat = roofMaterial(b, o.material ?? b.st.roof);
  const [[ax, az], [bx, bz]] = rectIn;
  const eb = eaveShape ? bbox(eaveShape) : null;
  const X1 = eb ? eb[0][0] : Math.min(ax, bx) - ov, X2 = eb ? eb[1][0] : Math.max(ax, bx) + ov, Z1 = eb ? eb[0][1] : Math.min(az, bz) - ov, Z2 = eb ? eb[1][1] : Math.max(az, bz) + ov;
  const ridge = eaveShape ? "x" : o.ridge ?? (X2 - X1 >= Z2 - Z1 ? "x" : "z");
  // 统一到「屋脊沿 u 轴」的坐标：u 沿屋脊，v 跨越
  const U1 = ridge === "x" ? X1 : Z1, U2 = ridge === "x" ? X2 : Z2, V1 = ridge === "x" ? Z1 : X1, V2 = ridge === "x" ? Z2 : X2;
  const toXZ = (u: number, v: number): V2 => (ridge === "x" ? [u, v] : [v, u]);
  const Dv = (V2 - V1) / 2, Du = (U2 - U1) / 2;

  // 举折剖面：檐口(d=0)到屋脊的逐格高度
  const shedSpan = o.rise === "east" || o.rise === "west" ? X2 - X1 : Z2 - Z1;
  const cells = (type === "shed" ? shedSpan : Math.floor(Dv)) + 1;
  const straight = !o.style && !o.segs && curve <= 0;
  const pitch = o.pitch ?? (straight ? b.st.pitch : undefined);
  // 折线屋顶：出檐段 45°，墙线以内前 45% 近乎直立（2:1），其余缓坡（0.5）
  const lower = Math.max(1, Math.round((cells - ov) * 0.45));
  const P = twoPitch && !o.segs
    ? profile({ cells, segs: Array.from({ length: cells }, (_, i) => (i < ov ? 5 : i < ov + lower ? 6 : 3) as Seg) })
    : straight
    ? profile({ cells, segs: Array(cells).fill(nearestSeg(pitch!)) })
    : profile({
      cells, style: o.style ?? "auto", segs: o.segs,
      rise: pitch !== undefined ? pitch * (cells - 1) : undefined,
      zones: { start: o.columns?.outer ?? ov, buffer: o.columns?.inner !== undefined ? o.columns.inner - (o.columns.outer ?? ov) : undefined },
    });
  // irimoya 山墙位置（从外挑后的端部屋檐量起）：端部四坡先升到屋面总高的约 36% 再起山墙。
  // 太晚（42%、半跨 0.62）山墙小、正面读成四坡顶；太早（30%）山墙面像一截竖墙，屋面读成上陡下缓的两段（「曼萨德」）。
  // 限定在半跨的 0.36–0.52 之间
  const autoInset = (() => { const d = P.heights.findIndex(h => h >= P.total * 0.36); return Math.max(Math.round(Dv * 0.36), Math.min(Math.round(Dv * 0.52), d < 0 ? Math.round(Dv * 0.45) : d)); })();
  const inset = Math.max(2, o.gableInset !== undefined ? Math.min(o.gableInset + ov, Math.round(Dv * 0.62)) : autoInset);
  if (P.violations.length && !twoPitch) b.warn(`roof.segs 在第 ${P.violations.join(",")} 格出现跳级或下降（会形成「骨折」），建议相邻屋段只差一级`);
  // 翼角起翘：沿檐口从中段到角部按缓→较缓→较陡递进（同样遵守相邻只差一级）
  // 起翘不超过出檐的一半（出檐短而起翘高时，翼角像一个尖钩）
  // 和式最多 2 格（3 格远看是中式的尖钩）；起翘集中在离角 ov+3 格内（按 t² 缓升，相邻格高差 < 1，角部不会竖起一截封檐）：摊到大半条檐口上，1–2 格的起翘远看等于没有
  const lift = Math.min(o.cornerLift ?? 0, Math.max(1, Math.floor(ov / 2)), o.style === "japanese" ? 2 : Infinity), R = Math.max(4, Math.min(Math.round(Math.min(Du, Dv) * 0.8), ov + 3));
  // 起翘曲线：离角 R 格内按 t² 从 0 升到 lift（半格精度）。不能借用举折 profile：它的屋段下限会把 R 格累加成 3 格以上的起翘，
  // 与 cornerLift 无关（此前翼角像一对竖起的角）
  const LP = lift > 0 ? { heights: Array.from({ length: R }, (_, i) => Math.round(lift * Math.pow(i / Math.max(1, R - 1), 2) * 2) / 2) } : null;

  /** 该格到檐口的距离（格），决定取剖面的哪一格 */
  const dist = (u: number, v: number): number | null => {
    if (u < U1 || u > U2 || v < V1 || v > V2) return null;
    if (eaveShape) {
      if (!eaveCells!.has(`${u},${v}`)) return null;
      return type === "flat" ? 0 : Math.max(0, Math.floor(boundaryDist(eaveShape, u, v) + 1e-6));
    }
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
      // 多边形：m = 到最近顶点的距离，e = 到檐口轮廓的距离
      const m = eaveShape ? Math.round(Math.min(...eaveShape.poly.map(p => Math.hypot(p[0] - u, p[1] - v)))) : Math.max(eu, ev);
      const e = eaveShape ? dist(u, v)! : Math.min(eu, ev);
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
  // 与先前的屋顶相交（十字脊、主副屋顶）：某列已有更高的屋面时，这一列让给它
  const prevTops = b.meta.roofTops, covered = new Set<string>();
  for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
    const s = q(u, v);
    if (s === null) continue;
    const cellY = Number.isInteger(s) ? s - 1 : Math.floor(s);
    tops.set(K(u, v), cellY);
    const [x, z] = toXZ(u, v), w = b.toWorld(x, 0, z), pk = `${w[0]},${w[2]}`, pt = prevTops.get(pk);
    if (pt !== undefined && pt >= cellY + b.toWorld(0, 0, 0)[1]) covered.add(K(u, v));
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
    if (!tops.has(K(u, v)) || covered.has(K(u, v))) continue;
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
    else {
      // 整格面的上坡邻格更高时换成朝上坡的楼梯：半格一阶，屋面上不再出现整块的横向「台阶线」
      const up: [number, number] = Math.abs(gu) > Math.abs(gv) ? [Math.sign(gu), 0] : [0, Math.sign(gv)];
      const nq = slope >= 0.1 && (up[0] || up[1]) ? q(u + up[0], v + up[1]) : null;
      if (nq !== null && nq > s) { top = mat.stairs; props = { facing: uvDir(up[0], up[1]), half: "bottom" }; }
      else top = mat.full;
    }
    b.set([x, cellY, z], top, props);
    // 向下补到比最低邻列表面再低 1 格：保证相邻列面接触（不漏缝、不被判为悬空）、檐口能压住墙顶
    // 山墙边（破风）只补到刚好接触，并换成封边材料，否则会形成一条厚厚的瓦面竖带挡住山墙
    const barge = (type === "gable" && (u === U1 || u === U2)) || (type === "irimoya" && inGable(u) && (!inGable(u - 1) || !inGable(u + 1)));
    const bottom = Math.min(cellY - thick + 1, Math.ceil(lowestNbSurface) - (barge ? 1 : 2));
    // 檐口外圈屋面之下的补块用封檐木（檐下是木构的椽与板，不是一截截黑色瓦块；翼角抬起处尤其明显）
    // 只在最外两圈（檐口边与翼角尖）：再往里，这些补块会在上下两排屋面之间露出竖面，远看是屋面上一串木色短划
    const underEave = !!o.fascia && (eaveShape ? dist(u, v)! <= 1 : Math.min(u - U1, U2 - u, v - V1, V2 - v) <= 1);
    for (let y = cellY - 1; y >= bottom; y--) {
      if (barge && hafu) b.set([x, y, z], hafu, axisProps(hafu, "y"));
      else if (underEave) {
        // 原木顺着最近的那条檐口
        const uAx = ridge === "x" ? "x" : "z", vAx = ridge === "x" ? "z" : "x";
        b.set([x, y, z], o.fascia!, axisProps(o.fascia!, Math.min(u - U1, U2 - u) < Math.min(v - V1, V2 - v) ? vAx : uAx));
      }
      else b.set([x, y, z], mat.full);
    }
    bottoms.set(K(u, v), bottom);
    // 檐口封边：最外一圈的最底层换成封边方块
    if (o.fascia && bottom < cellY && (eaveShape ? dist(u, v) === 0 : u === U1 || u === U2 || v === V1 || v === V2)) {
      const alongU = v === V1 || v === V2, axis = (alongU ? ridge === "x" : ridge !== "x") ? "x" : "z";
      b.set([x, bottom, z], o.fascia, axisProps(o.fascia, axis));
    }
  }

  // 檐下椽子：出檐下方沿檐口隔一格一根，方向垂直于檐口（转角处不放）
  if (o.rafters && type !== "flat" && !eaveShape) {
    const rb = typeof o.rafters === "string" ? o.rafters : rafterBlock(o.fascia, mat);
    const wx1 = Math.min(ax, bx), wx2 = Math.max(ax, bx), wz1 = Math.min(az, bz), wz2 = Math.max(az, bz);
    for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
      const [x, z] = toXZ(u, v);
      const outX = x < wx1 || x > wx2, outZ = z < wz1 || z > wz2;
      if (outX === outZ) continue; // 墙内或转角
      // 关于墙体中线对称地隔一格一根（按坐标奇偶放，偶数宽时左右不对称）
      const along = outX ? z : x, c = outX ? (wz1 + wz2) / 2 : (wx1 + wx2) / 2;
      if (Math.round(Math.abs(along - c) * 2) % 4 !== (Number.isInteger(c) ? 0 : 1)) continue;
      if (!bottoms.has(K(u, v))) continue;
      const y = bottoms.get(K(u, v))! - 1;
      if (!b.isEmpty([x, y, z])) continue;
      b.set([x, y, z], rb, rafterProps(rb, outX ? "x" : "z"));
    }
  }

  // 山墙：irimoya 未指定 gableBlock 时做狐格子（深色木板底 + 隔一格一根竖向去皮原木压条，关于中线对称），底边一道横木
  const lattice = type === "irimoya" && !o.gableBlock;
  // 山墙面用中褐色（云杉木板 + 深色竖向压条），与近黑的屋面拉开明度，三角远看才读得出来
  const gable = o.gableBlock ?? (lattice ? "spruce_planks" : mat.full);
  const batten = b.validatorKnows("stripped_dark_oak_log") ? "stripped_dark_oak_log" : "dark_oak_log";
  const vMid = (V1 + V2) / 2;
  const gableAt = (u: number, from: (v: number) => number, vPad: number) => {
    for (let v = V1 + vPad; v <= V2 - vPad; v++) {
      if (covered.has(K(u, v))) continue;
      const [x, z] = toXZ(u, v);
      const topY = tops.get(K(u, v))!, y0 = from(v);
      for (let y = y0; y < topY; y++) {
        if (!lattice) { b.set([x, y, z], gable); continue; }
        if (y === y0) b.set([x, y, z], batten, { axis: ridge }); // 底边一道横木
        else if (Math.round(Math.abs(v - vMid) * 2) % 4 === (Number.isInteger(vMid) ? 2 : 1)) b.set([x, y, z], batten, { axis: "y" });
        else b.set([x, y, z], gable);
      }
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
          if (covered.has(K(u, v)) || ht.cellY >= tops.get(K(u, v))!) continue;
          // 山墙所在的那一列（i=0）用整块：半砖上半格是空的，会在山墙脚留下一道透光的缝
          const half = ht.half && i > 0;
          b.set([x, ht.cellY, z], half ? mat.slab : mat.full, half ? { type: "bottom" } : undefined);
          b.set([x, ht.cellY - 1, z], mat.full);
        }
      }
      // 退进 rec 格：山墙前留出一道阴影，屋面边缘像出际（破风）
      gableAt(g, v => hipTop(g, v).cellY + 1, 1);
    }
  }

  // 屋脊
  // 大屋顶的屋脊（大棟）更厚重：跨度 ≥ 24 格默认 2 层
  const rh = o.ridgeHeight ?? (type === "flat" || type === "shed" ? 0 : V2 - V1 >= 24 ? 2 : 1);
  const peaks: [number, number, number][] = [];
  if (rh > 0) {
    const rb = o.ridgeBlock ?? mat.full, maxTop = Math.max(...tops.values());
    for (let u = U1; u <= U2; u++) for (let v = V1; v <= V2; v++) {
      const cy = tops.get(K(u, v));
      if (cy === undefined || cy < maxTop || covered.has(K(u, v))) continue; // 屋脊只在最高处（平缓的檐口段也会出现局部「峰」）
      const isPeak = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([du, dv]) => {
        const n = tops.get(K(u + du, v + dv));
        return n === undefined || n <= cy;
      }) && (type === "pyramid" || !!eaveShape || Math.abs(v - (V1 + V2) / 2) <= 0.5);
      if (!isPeak) continue;
      const [x, z] = toXZ(u, v);
      // 屋面在脊处是下半砖时换成整块：否则脊压在半砖上，中间留一道贯穿全长的半格缝，远看是一条透光的线
      b.set([x, cy, z], rb);
      for (let i = 1; i <= rh; i++) b.set([x, cy + i, z], i === rh ? mat.slab : rb, i === rh ? { type: "bottom" } : undefined);
      peaks.push([u, v, cy]);
    }
  }
  // 屋脊两端收头（鬼瓦）：端部一格与屋脊齐高后再加一格朝外升起的楼梯，形成轻微上翘，不做高柱
  // 屋脊太短（小四坡顶）时不做收头，否则两端鬼瓦会叠成 U 形
  const ridgeLen = peaks.length ? Math.max(...peaks.map(p => p[0])) - Math.min(...peaks.map(p => p[0])) + 1 : 0;
  // 收头（鬼瓦）只是一级朝外翘的楼梯：再往上叠整块是一根 1×1 的竖柱，远看像烟囱或天线
  const ends = Math.min(1, o.ridgeEnds ?? (rh > 0 && type !== "pyramid" && ridgeLen >= 5 ? 1 : 0));
  if (ends > 0 && peaks.length) {
    const uMin = Math.min(...peaks.map(p => p[0])), uMax = Math.max(...peaks.map(p => p[0]));
    for (const [u, v, cy] of peaks) {
      if (u !== uMin && u !== uMax) continue;
      const [x, z] = toXZ(u, v), out = u === uMin ? -1 : 1;
      // 鬼瓦：端部屋脊最上一层（原是半砖）换成朝外的楼梯，只向外翘起半格；再叠整块远看是一根细高的尖柱
      b.set([x, cy + rh, z], mat.stairs, { facing: uvDir(-out, 0), half: "bottom" });
    }
  }
  // 多边形戗脊：檐角 → 中心，沿线每格把屋面换成脊块
  if (eaveShape && !eaveShape.circle && eaveShape.poly.length <= 12 && o.hips !== false && type !== "flat") {
    const hb = typeof o.hips === "string" ? o.hips : o.ridgeBlock ?? mat.full, c = centroid(eaveShape), done = new Set<string>();
    for (const [vx, vz] of eaveShape.poly) {
      const L = Math.hypot(c[0] - vx, c[1] - vz);
      for (let t = 0; t <= L; t += 0.5) {
        const u = Math.round(vx + ((c[0] - vx) * t) / L), v = Math.round(vz + ((c[1] - vz) * t) / L), k = K(u, v);
        if (done.has(k) || !tops.has(k) || covered.has(k)) continue;
        done.add(k);
        const [x, z] = toXZ(u, v);
        b.set([x, tops.get(k)!, z], hb);
      }
    }
  }
  const peak = Math.max(...tops.values());
  // 记录本屋顶各列的屋面高度（世界坐标），供之后相交的屋顶判断
  for (const [k, cy] of tops) {
    if (covered.has(k)) continue;
    const [u, v] = k.split(",").map(Number), [x, z] = toXZ(u, v), w = b.toWorld(x, cy, z), pk = `${w[0]},${w[2]}`;
    prevTops.set(pk, Math.max(prevTops.get(pk) ?? -Infinity, w[1]));
  }
  // 宝珠/尖顶：叠在最高点（多点时取最靠近中心的一个）上方
  let finialTop = 0;
  if (o.finial) {
    const tip = [...tops].filter(([k, cy]) => cy === peak && !covered.has(k)).map(([k]) => k.split(",").map(Number))
      .sort((p, q2) => Math.hypot(p[0] - (U1 + U2) / 2, p[1] - (V1 + V2) / 2) - Math.hypot(q2[0] - (U1 + U2) / 2, q2[1] - (V1 + V2) / 2))[0];
    if (tip) {
      const [x, z] = toXZ(tip[0], tip[1]), list = typeof o.finial === "string" ? [o.finial] : o.finial;
      b.set([x, peak, z], mat.full);
      list.forEach((blk, i) => b.set([x, peak + rhOf() + 1 + i, z], blk));
      finialTop = list.length;
    }
  }
  function rhOf() { return peaks.some(p => p[2] === peak) ? rh : 0; }
  // 收口：屋面上凡是下半砖上面又压着整块（脊下、山墙脚的破风），把半砖换成整块，不留透光的半格夹缝
  const yLo = Math.min(...bottoms.values());
  for (let x = X1; x <= X2; x++) for (let z = Z1; z <= Z2; z++) for (let y = yLo; y <= peak + rh + ends; y++) {
    const s = b.get([x, y, z]);
    if (!s || !s.includes("_slab") || s.includes("type=top")) continue;
    const up = b.get([x, y + 1, z]);
    if (up && !/_slab|_stairs/.test(up)) b.set([x, y, z], mat.full);
  }
  return { eaveRect: [[X1, Z1], [X2, Z2]] as Rect, ridge, peakY: peak + rh + finialTop };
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
