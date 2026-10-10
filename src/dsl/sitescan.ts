// 选址扫描：在场地上枚举「主体（+ 正面附属体：前院、平台、门楼…）」的位置与朝向，按需求打分，给出几个定量的候选。
// 打分项都是可选的偏好：少开挖、不压大片树林、水面按 water 参数（回避 / 无所谓 / 临水），坡地/平地按 terrain，
// 只有给了 drop 才考虑附属体前沿的净空。
import { type Dir, OPPOSITE } from "../core/state.js";
import type { Rect } from "./builder.js";
import type { Dsl } from "./index.js";

export interface ScanOptions {
  /** 主体尺寸 [正面宽, 进深]（格） */
  main: [number, number];
  /** 正面附属体（前院、平台、门楼…）尺寸 [宽, 伸出深度]（格），可省略 */
  front?: [number, number];
  /** 附属体前沿离下方地面的目标净空 [min, max]（格）；不给则不考虑净空 */
  drop?: [number, number];
  /** 水面：avoid 回避（默认按格扣分）、ok 无所谓（默认）、prefer 临水（主体不压水，但附近有水加分） */
  water?: "avoid" | "ok" | "prefer";
  /** 地形偏好：slope 坐在坡上（背后有山、前方开阔加分）、flat 平整处、any（默认） */
  terrain?: "slope" | "flat" | "any";
  /** 占地上限（占场地面积的比例），默认 0.25；超过时给出提示 */
  maxCover?: number;
  /** 只考虑这些朝向（正面朝向）：单个方向或数组，默认四个方向 */
  facing?: Dir | Dir[];
  /** 扫描步长（格），默认 4；top 返回候选数，默认 5 */
  step?: number; top?: number;
  /** 离场地边缘的最小距离（格），默认 10（建筑不要贴着场地边） */
  margin?: number;
}
export interface SiteCandidate {
  facing: Dir; main: Rect; front: Rect | null;
  /** 主体 + 平台的外包矩形（清植被、布置周边用）；back = 正面的反方向（平台与主体相接的一侧） */
  bounds: Rect; back: Dir;
  /** 建议的室内地面 y（= 主体后部原地面 + 2，地板刚好压在后部地面上） */
  y: number;
  /** 附属体前沿（无附属体时为主体最低处）离地面的净空（格） */
  drop: number;
  /** 主体范围内会埋进地面的方块数（越大越需要开挖）、主体下地面高差 */
  buried: number; relief: number;
  /** 平台前沿一线的地面高差（大 = 窄沟，柱网会变成一座细高的塔） */
  gully: number;
  /** 主体下地面离地板 > 4 格（要架空）的比例：主体应大半坐在坡上，只有前部架空 */
  hover: number;
  /** 主体两侧山墙一线的平均架空高度（大 = 侧面悬在陡坡上，柱网包住侧面） */
  flank: number;
  /** 背后靠山：后墙之外 3–12 格的地面比地板高多少（负 = 坐在山顶，背后也往下落） */
  behind: number;
  /** 平台前方开阔度：前沿之外 8–24 格内地面继续下降的最少格数（负 = 前面又升起，视野被挡） */
  view: number;
  /** 主体与附属体压到的水面格数；nearWater 为周边 12 格内的水面格数 */
  water: number; nearWater: number; trees: number; score: number;
}

export function scanSite(b: Dsl, o: ScanOptions): SiteCandidate[] {
  const s = b.site;
  if (!s) throw new Error("scanSite() 需要场地：本任务没有加载场地（voxel_start 的 site 参数）");
  const { W, D } = s, G = (x: number, z: number) => s.data.ground[z * W + x];
  const wet = (x: number, z: number) => s.data.water[z * W + x] > -999, tree = (x: number, z: number) => s.data.trees[z * W + x] === 1;
  const step = Math.max(2, o.step ?? 4), m = o.margin ?? 10, wmode = o.water ?? "ok", tmode = o.terrain ?? "any";
  const out: SiteCandidate[] = [];
  const facings: Dir[] = o.facing === undefined ? ["north", "east", "south", "west"] : Array.isArray(o.facing) ? o.facing : [o.facing];
  const bad = facings.filter(f => !(f in OPPOSITE));
  if (bad.length) throw new Error(`scanSite facing 只能是 north/east/south/west（或它们的数组），收到 ${JSON.stringify(o.facing)}`);
  for (const f of facings) {
    const ns = f === "north" || f === "south";
    const [mw, md] = ns ? [o.main[0], o.main[1]] : [o.main[1], o.main[0]];
    const fr = o.front, [fw, fd] = fr ? (ns ? [fr[0], fr[1]] : [fr[1], fr[0]]) : [0, 0];
    for (let x1 = m; x1 + mw - 1 < W - m; x1 += step) for (let z1 = m; z1 + md - 1 < D - m; z1 += step) {
      const x2 = x1 + mw - 1, z2 = z1 + md - 1;
      // 前方平台：贴着正面、居中
      let front: Rect | null = null;
      if (fr) {
        const cx = Math.round((x1 + x2) / 2), cz = Math.round((z1 + z2) / 2);
        front = f === "south" ? [[cx - Math.floor(fw / 2), z2 + 1], [cx - Math.floor(fw / 2) + fw - 1, z2 + fd]]
          : f === "north" ? [[cx - Math.floor(fw / 2), z1 - fd], [cx - Math.floor(fw / 2) + fw - 1, z1 - 1]]
            : f === "east" ? [[x2 + 1, cz - Math.floor(fd / 2)], [x2 + fw, cz - Math.floor(fd / 2) + fd - 1]]
              : [[x1 - fw, cz - Math.floor(fd / 2)], [x1 - 1, cz - Math.floor(fd / 2) + fd - 1]];
        const [[a, c], [bb, d]] = front;
        if (a < 1 || c < 1 || bb > W - 2 || d > D - 2) continue;
      }
      // 主体后部三分之一的地面：地板压在它上面（取 75 分位，避免埋进后部的高点）
      const backRows: number[] = [];
      const depth = ns ? md : mw, band = Math.max(1, Math.round(depth / 3));
      let gMin = Infinity, gMax = -Infinity, water = 0, trees = 0;
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        const g = G(x, z); gMin = Math.min(gMin, g); gMax = Math.max(gMax, g);
        if (wet(x, z)) water++;
        if (tree(x, z)) trees++;
        const fromBack = f === "south" ? z - z1 : f === "north" ? z2 - z : f === "east" ? x - x1 : x2 - x;
        if (fromBack < band) backRows.push(g);
      }
      backRows.sort((p, q) => p - q);
      const gBack = backRows[Math.floor(backRows.length * 0.75)];
      const y = gBack + 2;
      let buried = 0, hoverN = 0;
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) { buried += Math.max(0, G(x, z) - (y - 2)); if (y - 2 - G(x, z) > 4) hoverN++; }
      const hover = Math.round((hoverN / (mw * md)) * 100) / 100;
      // 两侧山墙一线（与正面垂直的两条边）的平均架空
      const flankCells: number[] = [];
      if (ns) for (let z = z1; z <= z2; z++) flankCells.push(y - 2 - G(x1, z), y - 2 - G(x2, z));
      else for (let x = x1; x <= x2; x++) flankCells.push(y - 2 - G(x, z1), y - 2 - G(x, z2));
      const flank = Math.round(flankCells.reduce((a, c) => a + Math.max(0, c), 0) / flankCells.length);
      // 背后靠山：后墙之外 3–12 格的地面比地板高多少（负 = 殿堂坐在山顶，背后也往下落）
      const [bx, bz] = f === "south" ? [0, -1] : f === "north" ? [0, 1] : f === "east" ? [-1, 0] : [1, 0];
      const behindCells: number[] = [];
      for (let k = 3; k <= 12; k += 3) {
        if (ns) for (let x = x1; x <= x2; x += 4) { const z = (f === "north" ? z2 : z1) + bz * k; if (z >= 0 && z < D) behindCells.push(G(x, z)); }
        else for (let z = z1; z <= z2; z += 4) { const x = (f === "west" ? x2 : x1) + bx * k; if (x >= 0 && x < W) behindCells.push(G(x, z)); }
      }
      behindCells.sort((p, q) => p - q);
      const behind = behindCells.length ? behindCells[Math.floor(behindCells.length / 2)] - (y - 2) : 0;
      // 平台前沿净空与沟谷度
      let drop = 0, gully = 0, view = 0;
      if (front) {
        const [[a, c], [bb, d]] = front, edge: number[] = [];
        if (f === "south" || f === "north") { const z = f === "south" ? d : c; for (let x = a; x <= bb; x++) edge.push(G(x, z)); }
        else { const x = f === "east" ? bb : a; for (let z = c; z <= d; z++) edge.push(G(x, z)); }
        for (let x = a; x <= bb; x++) for (let z = c; z <= d; z++) { if (wet(x, z)) water++; if (tree(x, z)) trees++; }
        edge.sort((p, q) => p - q);
        const edgeMed = edge[Math.floor(edge.length / 2)];
        drop = y - 1 - edgeMed;
        gully = edge[edge.length - 1] - edge[0];
        // 前方开阔：沿朝向再走 8–24 格，看地面比前沿低多少（前面是崖、谷、水面时视野最开阔）
        const [fx, fz] = f === "south" ? [0, 1] : f === "north" ? [0, -1] : f === "east" ? [1, 0] : [-1, 0];
        const cx = Math.round((a + bb) / 2), cz = Math.round((c + d) / 2);
        const ex0 = f === "east" ? bb : f === "west" ? a : cx, ez0 = f === "south" ? d : f === "north" ? c : cz;
        const far = [] as number[];
        for (let k = 8; k <= 24; k += 4) { const px = Math.max(0, Math.min(W - 1, ex0 + fx * k)), pz = Math.max(0, Math.min(D - 1, ez0 + fz * k)); far.push(G(px, pz)); }
        view = edgeMed - Math.max(...far);
      } else drop = y - 1 - gMin;
      // 周边 12 格内的水面（临水偏好用）
      let nearWater = 0;
      for (let x = Math.max(0, x1 - 12); x <= Math.min(W - 1, x2 + 12); x += 2) for (let z = Math.max(0, z1 - 12); z <= Math.min(D - 1, z2 + 12); z += 2) if (wet(x, z) && (x < x1 || x > x2 || z < z1 || z > z2)) nearWater += 4;
      const miss = o.drop ? (drop < o.drop[0] ? o.drop[0] - drop : drop > o.drop[1] ? drop - o.drop[1] : 0) : 0;
      const waterCost = wmode === "ok" ? water * 0.3 : water * 1.5, waterBonus = wmode === "prefer" ? Math.min(15, nearWater * 0.05) : 0;
      const slopeTerms = tmode === "flat" ? -(gMax - gMin) * 1.5 : -Math.max(0, gMax - gMin - 30) * 0.5 - Math.max(0, hover - 0.45) * 60 - Math.max(0, flank - 4) * 2;
      const viewTerms = tmode === "slope" ? -Math.max(0, -view) * 2 + Math.min(20, Math.max(0, view)) * 0.8 - Math.max(0, -behind - 1) * 1.5 : 0;
      const score = Math.round(100 - miss * 5 - buried * 0.15 - (front ? Math.max(0, gully - 6) * 2.5 : 0) - waterCost + waterBonus - trees * 0.03 + slopeTerms + viewTerms);
      const bounds: Rect = front ? [[Math.min(x1, front[0][0]), Math.min(z1, front[0][1])], [Math.max(x2, front[1][0]), Math.max(z2, front[1][1])]] : [[x1, z1], [x2, z2]];
      out.push({ facing: f, main: [[x1, z1], [x2, z2]], front, bounds, back: OPPOSITE[f], y, drop, buried, relief: gMax - gMin, gully, hover, flank, behind, view, water, nearWater, trees, score });
    }
  }
  out.sort((p, q) => q.score - p.score);
  // 去重：与已选候选重叠过半的跳过
  const pick: SiteCandidate[] = [];
  const overlap = (p: Rect, q: Rect) => {
    const w = Math.min(p[1][0], q[1][0]) - Math.max(p[0][0], q[0][0]) + 1, d = Math.min(p[1][1], q[1][1]) - Math.max(p[0][1], q[0][1]) + 1;
    return w > 0 && d > 0 ? (w * d) / ((p[1][0] - p[0][0] + 1) * (p[1][1] - p[0][1] + 1)) : 0;
  };
  for (const c of out) { if (pick.length >= (o.top ?? 5)) break; if (pick.every(p => overlap(p.main, c.main) < 0.5)) pick.push(c); }
  for (const c of pick) b.log(`scanSite ${c.facing} main=${JSON.stringify(c.main)} front=${JSON.stringify(c.front)} y=${c.y} drop=${c.drop} hover=${c.hover} flank=${c.flank} behind=${c.behind} view=${c.view} buried=${c.buried} gully=${c.gully} water=${c.water} near=${c.nearWater} score=${c.score}`);
  const area = o.main[0] * o.main[1] + (o.front ? o.front[0] * o.front[1] : 0), cover = o.maxCover ?? 0.25;
  if (area > W * D * cover) b.issue("too_big", `主体 + 附属体占地 ${area} 格，超过场地的 ${Math.round(cover * 100)}%（场地 ${W}×${D}）；若是有意为之可调大 maxCover`);
  return pick;
}
