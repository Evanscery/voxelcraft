// 载具与机械构件：流线型船体（hull，带内部甲板层）、气囊（envelope，飞艇/齐柏林）、螺旋桨、齿轮、管道、缆绳。
// 船体、气囊用「站位坐标」描述：s 沿船长（朝 facing 为正）、w 向右舷、y 向上；返回的 at(s,w,y) 换算成脚本的局部坐标。
// 悬在空中的整体（飞艇、浮空岛）放在 b.aloft(() => {...}) 里建，悬空检查只要求它自成一体。
import { blockInfo } from "../core/blocks.js";
import { CW, DIR_VEC, parseState, type Dir } from "../core/state.js";
import { key3, type BlockArg, type Builder, type Rect, type V2, type V3 } from "./builder.js";
import { woodPart } from "./style.js";

type B = Builder & { validatorKnows(n: string): boolean };

const isAxis = (s: string) => blockInfo(parseState(s).name).shape === "axis";
/** 面 + 棱邻居（18 邻域）：壳层按它判定才是面相接的连续表面（只看 6 邻域的壳在斜面处只棱相接，会碎成一片片） */
const N18: V3[] = [];
for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) { const n = Math.abs(a) + Math.abs(c) + Math.abs(d); if (n === 1 || n === 2) N18.push([a, c, d]); }

/** 站位坐标系：facing 方向为 +s，右舷为 +w */
function frame(at: V2, facing: Dir) {
  const [fx, fz] = DIR_VEC[facing], [rx, rz] = DIR_VEC[CW[facing]];
  return { P: (s: number, w: number, y: number): V3 => [Math.round(at[0] + fx * s + rx * w), Math.round(y), Math.round(at[1] + fz * s + rz * w)], along: (fx ? "x" : "z") as "x" | "z", across: (fx ? "z" : "x") as "x" | "z" };
}

export interface HullOptions {
  /** 船体中心（俯视）与主甲板 y、船首朝向 */
  at: V2; deck: number; facing?: Dir;
  length: number; beam: number;
  /** 主甲板到龙骨的深度，默认约 0.7 × beam */
  depth?: number;
  /** 平面：pointed 尖首方尾（船）/ round 两端浑圆（吊舱、潜艇）/ blunt 近乎方头（驳船） */
  bow?: "pointed" | "round" | "blunt";
  /** 主甲板以下的内部楼层数，层高 levelHeight（含楼板，默认 4） */
  levels?: number; levelHeight?: number;
  /** 船壳、甲板、内部楼板 */
  block?: BlockArg; deckBlock?: BlockArg; floorBlock?: BlockArg;
  /** 龙骨与首柱（原木），false 不要 */
  keel?: string | false;
  /** 甲板下一圈的腰线（船壳上的色带），false 不要 */
  wale?: string | false;
  /** 甲板边的护栏，false 不要 */
  rail?: string | false;
  /** 舷窗：各内部楼层每 every 格一扇 */
  portholes?: { every?: number; block?: string } | false;
}

/** 流线型船体：尖首/圆首的船壳（下部收窄、两端龙骨上翘），主甲板，主甲板下 levels 层内部楼板，舷窗、腰线、龙骨。返回各层的可用平面（给 floorplan 的 clip） */
export function hull(b: B, o: HullOptions) {
  const facing = o.facing ?? "north", L = Math.max(7, Math.round(o.length)), beam = Math.max(3, Math.round(o.beam)), kind = o.bow ?? "pointed";
  const depth = Math.max(2, Math.round(o.depth ?? beam * 0.7)), half = (L - 1) / 2, deck = o.deck;
  const sMin = -Math.floor(half), sMax = Math.ceil(half);
  const { P, along } = frame(o.at, facing);
  const wood = b.st.wood, block = o.block ?? woodPart(wood, "planks"), deckBlock = o.deckBlock ?? woodPart(wood, "planks"), floorBlock = o.floorBlock ?? woodPart(wood, "planks");
  const plan = (t: number) => kind === "round" ? Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.5)), 0.45)
    : kind === "blunt" ? 1 - 0.25 * Math.pow(t, 6) : t > 0 ? 1 - Math.pow(t, 2.5) : 1 - 0.5 * Math.pow(t, 4);
  const T = (s: number) => Math.max(-1, Math.min(1, s / Math.max(0.5, half)));
  const dep = (s: number) => Math.max(1, Math.round(depth * (1 - (kind === "round" ? 0.8 : 0.55) * Math.pow(Math.abs(T(s)), 3))));
  const hw = (s: number, y: number) => {
    const f = Math.min(1, Math.max(0, (deck - y) / dep(s)));
    return ((beam - 1) / 2) * plan(T(s)) * Math.sqrt(Math.max(0, 1 - Math.pow(f, 4)));
  };
  const inVol = (s: number, w: number, y: number) => s >= sMin && s <= sMax && y <= deck && y >= deck - dep(s) && Math.abs(w) <= hw(s, y) + 0.35;
  const W = Math.ceil((beam - 1) / 2) + 1;
  const shell = (s: number, w: number, y: number) => N18.some(([ds, dy, dw]) => (y + dy <= deck || dy <= 0) && !inVol(s + ds, w + dw, y + dy));
  const levelH = Math.max(3, o.levelHeight ?? 4), nLev = Math.max(0, Math.round(o.levels ?? Math.floor((depth - 2) / levelH)));
  const floors = new Set(Array.from({ length: nLev }, (_, k) => deck - (k + 1) * levelH));
  const deckCells: V2[] = [], perim: V3[] = [], vol: V3[] = [];
  for (let s = sMin; s <= sMax; s++) for (let y = deck - dep(s); y <= deck; y++) for (let w = -W; w <= W; w++) {
    if (!inVol(s, w, y)) continue;
    const p = P(s, w, y), edge = shell(s, w, y);
    vol.push(p);
    if (y === deck) {
      const rim = !inVol(s + 1, w, y) || !inVol(s - 1, w, y) || !inVol(s, w + 1, y) || !inVol(s, w - 1, y);
      b.set(p, rim ? block : deckBlock);
      const [x, , z] = p; deckCells.push([x, z]);
      if (rim) perim.push(P(s, w, y + 1));
    } else if (edge) b.set(p, block);
    else b.set(p, floors.has(y) ? floorBlock : null);
  }
  // 腰线：甲板下一格的外壳
  const wale = o.wale === undefined ? b.st.beam : o.wale;
  if (wale) for (let s = sMin; s <= sMax; s++) for (let w = -W; w <= W; w++) {
    const y = deck - 1;
    if (inVol(s, w, y) && (!inVol(s, w + 1, y) || !inVol(s, w - 1, y))) b.set(P(s, w, y), wale, isAxis(wale) ? { axis: along } : undefined);
  }
  // 舷窗
  const levels: { y: number; floor: number; height: number; cells: V2[]; rect: Rect }[] = [];
  const ph = o.portholes === undefined ? {} : o.portholes, every = ph ? Math.max(2, ph.every ?? 3) : 0;
  for (const fy of [...floors].sort((a, c) => c - a)) {
    const cells: V2[] = [];
    for (let s = sMin; s <= sMax; s++) for (let w = -W; w <= W; w++) if (inVol(s, w, fy + 1) && !shell(s, w, fy + 1)) { const p = P(s, w, fy + 1); cells.push([p[0], p[2]]); }
    if (cells.length < 9) continue;
    const xs = cells.map(c => c[0]), zs = cells.map(c => c[1]);
    levels.push({ y: fy + 1, floor: fy, height: levelH - 1, cells, rect: [[Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)]] });
    if (ph) {
      const y = fy + Math.min(2, levelH - 2);
      for (let s = sMin + 1; s < sMax; s++) {
        if ((s - sMin) % every || Math.abs(T(s)) > 0.8) continue;
        for (const side of [1, -1]) {
          let w = side * W;
          while (Math.abs(w) > 0 && !inVol(s, w, y)) w -= side;
          if (inVol(s, w, y) && w !== 0) b.set(P(s, w, y), ph.block ?? "glass");
        }
      }
    }
  }
  // 护栏
  const rail = o.rail === undefined ? b.st.railing : o.rail;
  if (rail) for (const p of perim) b.set(p, rail);
  // 龙骨 + 首柱
  const keel = o.keel === undefined ? woodPart(wood, "log") : o.keel;
  if (keel) {
    for (let s = sMin; s <= sMax; s++) if (Math.abs(T(s)) < 0.95) b.set(P(s, 0, deck - dep(s) - 1), keel, isAxis(keel) ? { axis: along } : undefined);
    for (let y = deck - dep(sMax) - 1; y <= deck + 1; y++) b.set(P(sMax, 0, y), keel, isAxis(keel) ? { axis: "y" } : undefined);
  }
  b.part("hull", { at: P(0, 0, deck), cells: vol, data: { deck: b.toWorld(0, deck, 0)[1], facing, length: L, beam } });
  const xs = deckCells.map(c => c[0]), zs = deckCells.map(c => c[1]);
  return {
    deck, keel: deck - depth - (keel ? 1 : 0), length: L, beam, sMin, sMax,
    deckRect: [[Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)]] as Rect, deckCells, levels,
    /** 站位坐标 → 局部坐标 */
    at: (s: number, w: number, y: number) => P(s, w, y),
    /** 该站位、高度处的船体半宽（格） */
    width: (s: number, y: number) => Math.floor(hw(s, y) + 0.35),
    bow: P(sMax, 0, deck + 1), stern: P(sMin, 0, deck + 1),
  };
}

export interface EnvelopeOptions {
  /** 气囊中心与长度、最大半径；facing 为艇首方向 */
  center: V3; length: number; radius: number; facing?: Dir;
  /** 蒙皮；alt + gores 做纵向分瓣条纹（gores 瓣数，默认 8） */
  block?: BlockArg; alt?: string; gores?: number;
  /** 竖向压扁系数（<1 扁，默认 1） */
  squash?: number;
  /** 环向肋骨（每 every 格一道）+ 顶/底纵梁 */
  ribs?: { every?: number; block?: string } | false;
  /** 尾翼：count 片（4 十字 / 3 无下翼），size 伸出格数 */
  fins?: { size?: number; count?: 3 | 4; block?: string; edge?: string } | false;
  /** 艇首、艇尾的端帽方块 */
  nose?: string; tail?: string;
}

/** 气囊（飞艇 / 齐柏林 / 热气球横置）：钝圆的艇首、渐尖的艇尾，一格厚的壳，可选分瓣条纹、环向肋骨与尾翼。返回 bottomAt(s) 供吊索连接 */
export function envelope(b: B, o: EnvelopeOptions) {
  const facing = o.facing ?? "north", L = Math.max(8, Math.round(o.length)), R = Math.max(2, o.radius), sq = o.squash ?? 1;
  const [cx, cy, cz] = o.center, { P, along } = frame([cx, cz], facing);
  const nose = L * 0.42, tail = L - nose, half = L / 2;
  // x = 从艇尾量起的距离：最大半径在 L - nose 处
  const rad = (s: number) => {
    const x = s + half;
    if (x < 0 || x > L) return -1;
    if (x >= tail) { const u = (x - tail) / nose; return R * Math.sqrt(Math.max(0, 1 - u * u)); }
    const u = (tail - x) / tail; return R * Math.pow(Math.max(0, 1 - u * u), 0.8);
  };
  const inVol = (s: number, w: number, dy: number) => { const r = rad(s); return r >= 0 && Math.hypot(w, dy / sq) <= r + 0.45; };
  const block = o.block ?? "white_wool", gores = Math.max(2, o.gores ?? 8);
  const ribs = o.ribs === false ? null : { every: Math.max(3, o.ribs?.every ?? Math.max(6, Math.round(o.length / 12))), block: o.ribs?.block ?? b.st.beam };
  const sMin = -Math.ceil(half), sMax = Math.ceil(half), Rw = Math.ceil(R) + 1, Ry = Math.ceil(R * sq) + 1;
  let top = -Infinity;
  const gas: V3[] = [], skin: V3[] = [];
  for (let s = sMin; s <= sMax; s++) for (let w = -Rw; w <= Rw; w++) for (let dy = -Ry; dy <= Ry; dy++) {
    if (!inVol(s, w, dy)) continue;
    if (!N18.some(([a, c, d]) => !inVol(s + a, w + d, dy + c))) { gas.push(P(s, w, cy + dy)); continue; }
    const x = s + half;
    let blk: BlockArg = block, props: Record<string, string> | undefined;
    if (o.alt && Math.floor(((Math.atan2(dy / sq, w) + Math.PI) / (2 * Math.PI)) * gores) % 2 === 1) blk = o.alt;
    if (ribs && ((Math.round(s) % ribs.every === 0 && Math.abs(x - L / 2) < L / 2 - 2) || (w === 0 && Math.abs(x - L / 2) < L / 2 - 1))) { blk = ribs.block; if (isAxis(ribs.block)) props = { axis: w === 0 && Math.round(s) % ribs.every !== 0 ? along : "y" }; }
    if (o.nose && x >= L - 1.5) blk = o.nose;
    if (o.tail && x <= 1.5) blk = o.tail;
    b.set(P(s, w, cy + dy), blk, props);
    skin.push(P(s, w, cy + dy));
    top = Math.max(top, cy + dy);
  }
  // 尾翼：艇尾 1/4 段，越靠尾伸出越多（三角形），外缘一道镶边
  if (o.fins !== false) {
    const f = o.fins ?? {}, size = Math.max(2, Math.round(f.size ?? R * 0.9)), finLen = Math.max(3, Math.round(L * 0.26));
    const fb = f.block ?? woodPart(b.st.wood, "planks"), edge = f.edge ?? ribs?.block ?? fb;
    const dirs: V2[] = (f.count ?? 4) === 3 ? [[0, 1], [1, 0], [-1, 0]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
    const vert: V3[] = [], horiz: V3[] = [];
    for (let i = 0; i <= finLen; i++) {
      const s = sMin + 1 + i, r = Math.max(0, rad(s)), out = Math.round(size * (1 - i / (finLen + 1)) + 0.4);
      for (const [dw, ddy] of dirs) {
        const r0 = Math.floor(ddy ? r * sq : r);
        for (let k = r0; k <= r0 + out; k++) {
          const p = P(s, dw * k, cy + ddy * k);
          if (k > r0) (ddy ? vert : horiz).push(p);
          skin.push(p);
          const rim = k === r0 + out || i === 0, ax = isAxis(edge) && rim ? { axis: k === r0 + out ? along : ddy ? "y" : dw ? (along === "x" ? "z" : "x") : "y" } : undefined;
          b.set(p, rim ? edge : fb, ax);
          // 大尾翼的外缘和前缘加厚成 3 格宽的 T 形镶边：远看不再是一张纸片
          if (rim && size >= 5 && k > r0) for (const t of [-1, 1]) {
            const q = ddy ? P(s, t, cy + ddy * k) : P(s, dw * k, cy + t);
            if (b.isEmpty(q)) { b.set(q, edge, ax); skin.push(q); }
          }
        }
        if (ddy > 0) top = Math.max(top, cy + r0 + out);
      }
    }
    if (vert.length) b.part("control_surface", { at: P(sMin + 1, 0, cy), cells: vert, name: "垂直尾翼", data: { plane: "vertical" } });
    if (horiz.length) b.part("control_surface", { at: P(sMin + 1, 0, cy), cells: horiz, name: "水平尾翼", data: { plane: "horizontal" } });
  }
  // 蒙皮与尾翼不论画成什么方块（陶瓦、混凝土只是颜色），分析时都按织物蒙皮 + 骨架算重
  const lift = b.part("lift", { at: [cx, cy, cz], cells: gas, name: "气囊", data: { facing, length: L, radius: R } });
  lift.data.skin = skin.map(p => key3(b.toWorld(p[0], p[1], p[2])));
  return {
    top, bottom: cy - Math.round(R * sq), length: L, radius: R,
    at: (s: number, w: number, dy: number) => P(s, w, cy + dy),
    /** 站位 s 处气囊底面的 y（吊索、龙骨从这里往下接） */
    bottomAt: (s: number) => { const r = rad(s); return r < 0 ? null : cy - Math.floor(r * sq + 0.45); },
    nose: P(sMax, 0, cy), tailEnd: P(sMin, 0, cy),
  };
}

type Axis = "x" | "y" | "z";
/** 与 axis 垂直的平面上的两个单位方向 */
function planeOf(axis: Axis): [V3, V3] { return axis === "x" ? [[0, 0, 1], [0, 1, 0]] : axis === "z" ? [[1, 0, 0], [0, 1, 0]] : [[1, 0, 0], [0, 0, 1]]; }
/** 平面上两点之间的 4 邻接折线（相邻格共边） */
function line4(a: [number, number], c: [number, number]): [number, number][] {
  const out: [number, number][] = [[a[0], a[1]]];
  const n = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]), 1);
  let [x, y] = a;
  for (let i = 1; i <= n; i++) {
    const tx = Math.round(a[0] + ((c[0] - a[0]) * i) / n), ty = Math.round(a[1] + ((c[1] - a[1]) * i) / n);
    if (tx !== x && ty !== y) { x = tx; out.push([x, y]); }
    if (tx !== x || ty !== y) { x = tx; y = ty; out.push([x, y]); }
  }
  return out;
}
const add = (p: V3, a: V3, k: number, c: V3, m: number): V3 => [Math.round(p[0] + a[0] * k + c[0] * m), Math.round(p[1] + a[1] * k + c[1] * m), Math.round(p[2] + a[2] * k + c[2] * m)];

export interface PropellerOptions {
  /** 桨毂位置；facing 为推进方向（桨盘垂直于它），"up" 为升力旋翼 */
  at: V3; facing?: Dir | "up" | "down";
  r?: number; blades?: number; block?: string; hub?: string;
  /** 桨毂后方的传动轴长度（格）与方块 */
  shaft?: number; shaftBlock?: string;
  /** 桨叶起始角度（度，默认 0：4 叶时为十字） */
  phase?: number;
  /** 自带动力（风车式、魔法驱动），不必接到 engine 上 */
  selfPowered?: boolean;
}
/** 螺旋桨 / 旋翼：桨毂 + blades 片桨叶（中段加宽）+ 可选传动轴 */
export function propeller(b: B, o: PropellerOptions) {
  const facing = o.facing ?? "north", axis: Axis = facing === "up" || facing === "down" ? "y" : DIR_VEC[facing][0] ? "x" : "z";
  const [u, v] = planeOf(axis), r = Math.max(2, Math.round(o.r ?? 3)), n = Math.max(2, Math.round(o.blades ?? 4));
  const block = o.block ?? woodPart(b.st.wood, "planks"), hub = o.hub ?? (b.st.accent ?? "copper_block");
  const ph = ((o.phase ?? 0) * Math.PI) / 180;
  const { cells } = b.capture(() => {
  for (let k = 0; k < n; k++) {
    const a = ph + (k * 2 * Math.PI) / n, ca = Math.cos(a), sa = Math.sin(a);
    // 桨叶按 4 邻接折线画（斜向桨叶也面相接，不会被判成悬空碎块）；中段沿旋向一侧加宽一格
    const cells = line4([0, 0], [Math.round(ca * r), Math.round(sa * r)]), wide: [number, number] = Math.abs(ca) >= Math.abs(sa) ? [0, Math.sign(ca) || 1] : [-(Math.sign(sa) || 1), 0];
    cells.forEach(([i, j], idx) => {
      if (!idx) return;
      b.set(add(o.at, u, i, v, j), block);
      const t = idx / (cells.length - 1);
      if (t >= 0.3 && t <= 0.75) b.set(add(o.at, u, i + wide[0], v, j + wide[1]), block);
    });
  }
  b.set(o.at, hub);
  const sh = Math.max(0, Math.round(o.shaft ?? 0));
  if (sh) {
    const d: V3 = axis === "y" ? [0, facing === "up" ? -1 : 1, 0] : [-DIR_VEC[facing as Dir][0], 0, -DIR_VEC[facing as Dir][1]];
    const sb = o.shaftBlock ?? "lightning_rod";
    const props: Record<string, string> | undefined = sb === "lightning_rod" || sb === "end_rod" ? { facing: facing as string } : isAxis(sb) || sb === "chain" ? { axis } : undefined;
    for (let i = 1; i <= sh; i++) b.set([o.at[0] + d[0] * i, o.at[1] + d[1] * i, o.at[2] + d[2] * i], sb, props);
  }
  });
  b.part("thruster", { at: o.at, cells, data: { r, facing, blades: n, self: !!o.selfPowered } });
  return { r, blades: n };
}

export interface GearOptions { at: V3; axis?: Axis; r?: number; teeth?: number; block?: string; hub?: string; spokes?: boolean }
/** 齿轮（装饰）：轮缘 + 齿 + 轮辐 + 轮毂，盘面垂直于 axis */
export function gear(b: B, o: GearOptions) {
  const axis = o.axis ?? "z", [u, v] = planeOf(axis), r = Math.max(2, o.r ?? 3), block = o.block ?? "copper_block", hub = o.hub ?? block;
  const teeth = Math.max(4, Math.round(o.teeth ?? (2 * Math.PI * r) / 3)), R = Math.ceil(r + 1.5);
  const body = new Set<string>(), teethCells: [number, number, number][] = [];
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const d = Math.hypot(i, j), a = Math.atan2(j, i);
    // 0.72：像素圆 4 邻接连续（0.5 时只在对角处相接）
    const rim = Math.abs(d - r) < 0.72, tooth = d >= r + 0.4 && d < r + 1.45 && Math.floor(((a + Math.PI) / (2 * Math.PI)) * teeth * 2) % 2 === 0;
    const spoke = (o.spokes !== false || r < 3) && d < r && (Math.abs(i) < 0.5 || Math.abs(j) < 0.5);
    if (rim || spoke) body.add(`${i},${j}`); else if (tooth) teethCells.push([i, j, d]);
  }
  // 齿只保留与轮缘（或内侧的齿）共边的格：只在对角处相接的齿会成为悬空碎块
  teethCells.sort((p, q) => p[2] - q[2]);
  for (const [i, j] of teethCells) if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => body.has(`${i + di},${j + dj}`))) body.add(`${i},${j}`);
  const { cells } = b.capture(() => {
    for (const k of body) { const [i, j] = k.split(",").map(Number); b.set(add(o.at, u, i, v, j), block); }
    b.set(o.at, hub);
  });
  b.part("transmission", { at: o.at, cells, name: "齿轮", data: { carries: "torque" } });
  return { r, teeth };
}

export interface PipeOptions {
  /** 折点（各段不轴对齐时按 x → z → y 拆成直角折线） */
  path: V3[];
  /** 管身：默认 lightning_rod（细铜管，自动顺管向）；也可用整块（cut_copper）、chain、墙等 */
  block?: string;
  /** 折点、端点的接头方块；false 不要 */
  joint?: string | false;
  /** 机械分析里它算什么：steam 蒸汽/流体管（默认）、torque 传动轴；false 纯装饰（不连通动力） */
  carries?: "steam" | "torque" | false;
}
/** 管道：沿折线的直角管路，细管自动顺着管向，折点加接头 */
export function pipe(b: B, o: PipeOptions) {
  const block = o.block ?? "lightning_rod", name = parseState(block).name;
  const thin = /lightning_rod|end_rod|chain|_wall$|_fence$|iron_bars|_pane$/.test(name);
  const joint = o.joint === false ? null : o.joint ?? (thin ? "copper_block" : null);
  const pts: V3[] = [];
  for (const p of o.path) {
    const last = pts[pts.length - 1];
    if (last) {
      if (p[0] !== last[0] && (p[1] !== last[1] || p[2] !== last[2])) pts.push([p[0], last[1], last[2]]);
      const l2 = pts[pts.length - 1];
      if (p[2] !== l2[2] && p[1] !== l2[1]) pts.push([p[0], l2[1], p[2]]);
    }
    pts.push([...p] as V3);
  }
  let n = 0;
  const { cells } = b.capture(() => {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1], d: V3 = [Math.sign(c[0] - a[0]), Math.sign(c[1] - a[1]), Math.sign(c[2] - a[2])];
    const len = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]), Math.abs(c[2] - a[2]));
    const facing = d[1] > 0 ? "up" : d[1] < 0 ? "down" : d[0] > 0 ? "east" : d[0] < 0 ? "west" : d[2] > 0 ? "south" : "north";
    const axis = d[0] ? "x" : d[1] ? "y" : "z";
    const props: Record<string, string> | undefined = /lightning_rod|end_rod/.test(name) ? { facing } : isAxis(block) || name === "chain" ? { axis } : undefined;
    for (let k = 0; k <= len; k++) { b.set([a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k], block, props); n++; }
  }
  if (joint) for (const p of pts) b.set(p, joint);
  });
  if (o.carries !== false) b.part("transmission", { at: pts[0], cells, name: o.carries === "torque" ? "传动轴" : "管道", data: { carries: o.carries ?? "steam" } });
  return { cells: n, corners: pts };
}

export interface RopeOptions { from: V3; to: V3; block?: string; sag?: number }
/** 缆绳 / 吊索 / 锁链：两点之间面相接的阶梯折线（悬空检查认得它连着两端），锁链自动顺向；sag 为中点下垂格数 */
export function rope(b: B, o: RopeOptions) {
  const block = o.block ?? "chain", name = parseState(block).name, sag = o.sag ?? 0;
  const [a, c] = [o.from, o.to], steps = Math.max(1, Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) + Math.abs(c[2] - a[2])) * 2;
  const path: V3[] = [];
  const push = (p: V3) => {
    let last = path[path.length - 1];
    if (!last) { path.push(p); return; }
    // 逐轴补齐，保证相邻两格面相接
    while (last[0] !== p[0] || last[1] !== p[1] || last[2] !== p[2]) {
      const d = [p[0] - last[0], p[1] - last[1], p[2] - last[2]], k = [0, 1, 2].sort((i, j) => Math.abs(d[j]) - Math.abs(d[i]))[0];
      const nx = [...last] as V3; nx[k] += Math.sign(d[k]); path.push(nx); last = nx;
    }
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    push([Math.round(a[0] + (c[0] - a[0]) * t), Math.round(a[1] + (c[1] - a[1]) * t - sag * 4 * t * (1 - t)), Math.round(a[2] + (c[2] - a[2]) * t)]);
  }
  path.forEach((p, i) => {
    const q = path[i + 1] ?? path[i - 1] ?? p, axis = q[0] !== p[0] ? "x" : q[2] !== p[2] ? "z" : "y";
    b.set(p, block, name === "chain" || isAxis(block) ? { axis } : undefined);
  });
  return { cells: path.length };
}
