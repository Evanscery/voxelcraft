// 组合构件：懸造柱网（stilts）与木构殿堂（hall）。把「一次写对」所需的构造逻辑收进默认值：
// 柱网随坡落地、贯只在空中拉结、殿堂靠山一侧自动落在石台基上、下坡一侧自动出柱网、立面按开间填充。
import type { Dir } from "../core/state.js";
import { DIR_VEC, OPPOSITE, parseState } from "../core/state.js";
import { blockInfo } from "../core/blocks.js";
import type { BlockArg, PillarMeta, Rect, V2 } from "./builder.js";
import type { Dsl } from "./index.js";
import { facade, type Infill } from "./facade.js";
import type { RoofOptions } from "./roof.js";
import type { FloorplanOptions } from "./interior.js";
import { woodPart } from "./style.js";

const norm = (r: Rect): Rect => [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];
/** a..b 之间约每 step 一格的均分点（含两端），关于中点严格对称：开间、柱网两头一样宽，立面左右对称 */
export function gridLine(a: number, b: number, step: number): number[] {
  const L = b - a, n = Math.max(1, Math.round(L / Math.max(1, step)));
  const half = Array.from({ length: Math.floor(n / 2) + 1 }, (_, i) => a + Math.round((i * L) / n));
  const out = new Set<number>([...half, ...half.map(v => a + b - v)]);
  return [...out].sort((p, q) => p - q);
}

export interface StiltsOptions {
  rect: Rect;
  /** 平台地板的 y；柱子顶到 top-1（顶部一圈大梁所在层） */
  top: number;
  /** 柱距（格），默认 6（约 3 m，柱林）；可分别给 [x 向, z 向]（显式给出时最少 2） */
  every?: number | [number, number];
  /** 显式柱位（覆盖 every） */
  xs?: number[]; zs?: number[];
  /** 与殿堂柱网对齐：传 hall() 返回的 grid，落在本平台范围内的柱列线沿用它（离边不足 4 格的线舍去） */
  align?: { xs: number[]; zs: number[] };
  /** 柱方块（默认风格的 post）与粗细：默认 2（2×2 粗柱） */
  block?: string; size?: number;
  /** 础石，默认风格的 stone；false 不要 */
  base?: string | false;
  /** 贯（横向拉结）的竖向间距（格），默认 7（各组柱网对齐），最少 3；nukiBlock 默认风格的 beam */
  nuki?: number; nukiBlock?: string;
  /** 平台：地板 + 栏杆；false 只要柱网。open 为不设栏杆的边（与殿堂相接的一侧） */
  deck?: false | { block?: BlockArg; edge?: string; railing?: string | false; open?: Dir[]; openings?: V2[]; accent?: string };
}

/** 懸造柱网：规整柱网沿坡落地（长短不一）→ 顶部纵横大梁 → 多层贯（只连相邻且都在空中的两柱，不穿山体）→ 平台与栏杆 */
export function stilts(b: Dsl, o: StiltsOptions) {
  const [[x1, z1], [x2, z2]] = norm(o.rect);
  const [ex, ez] = (Array.isArray(o.every) ? o.every : [o.every ?? 6, o.every ?? 6]).map(v => Math.max(2, v));
  const aligned = (lines: number[] | undefined, a: number, c: number, e: number) => {
    const inner = (lines ?? []).filter(v => v - a >= 4 && c - v >= 4);
    return inner.length ? [a, ...inner, c] : gridLine(a, c, e);
  };
  const xs = o.xs ?? (o.align ? aligned(o.align.xs, x1, x2, ex) : gridLine(x1, x2, ex));
  const zs = o.zs ?? (o.align ? aligned(o.align.zs, z1, z2, ez) : gridLine(z1, z2, ez));
  const block = o.block ?? b.st.post, base = o.base === false ? undefined : o.base ?? b.st.stone, size = Math.max(1, o.size ?? 2);
  // 场地上先清掉平台范围内的树（树冠会穿进平台和柱网）
  if (b.site) b.clearVegetation({ rect: [[x1, z1], [x2, z2]], margin: 6 });
  const pillars: PillarMeta[] = [];
  let skipped = 0;
  for (const x0 of xs) for (const z0 of zs) {
    const x = Math.min(x0, x2 - size + 1), z = Math.min(z0, z2 - size + 1); // 粗柱不出平台边
    const g = b.groundY(x, z, o.top - 2);
    if (g !== null && o.top - 1 - g < 2) { skipped++; continue; } // 地面几乎贴着平台，不需要柱
    pillars.push(b.pillar({ at: [x, z], top: o.top - 1, block, size, base }));
  }
  const ax = (s: string, a: "x" | "z") => (blockInfo(parseState(s).name).shape === "axis" ? { axis: a } : undefined);
  // 顶部大梁（大引・根太）：沿柱网纵横各一道，托住地板；平台外圈一道（有点缀色时用点缀色，远看是一条朱色的线）
  const rim = (o.deck !== false && o.deck?.accent) || block;
  for (const z of zs) for (let x = x1; x <= x2; x++) if (b.isEmpty([x, o.top - 1, z])) b.set([x, o.top - 1, z], block, ax(block, "x"));
  for (const x of xs) for (let z = z1; z <= z2; z++) if (b.isEmpty([x, o.top - 1, z])) b.set([x, o.top - 1, z], block, ax(block, "z"));
  if (o.deck !== false) {
    for (let x = x1; x <= x2; x++) for (const z of [z1, z2]) b.set([x, o.top - 1, z], rim, ax(rim, "x"));
    for (let z = z1; z <= z2; z++) for (const x of [x1, x2]) b.set([x, o.top - 1, z], rim, ax(rim, "z"));
  }
  const legs = pillars.map(p => p.top - p.bottom + 1);
  const lowest = pillars.length ? Math.min(...pillars.map(p => p.bottom)) : o.top;
  // 贯：固定层距 7 格（从平台下一格往下数）：同一 top 的殿堂柱网、翼廊柱网、舞台柱网的贯都在同一高度，连成通长的横线（按各自柱长分段会错开成一截一截）
  const step = Math.max(3, o.nuki ?? 7), levels: number[] = [];
  for (let y = o.top - 1 - step; y >= lowest + 2; y -= step) levels.push(y);
  b.tieBeams({ pillars, levels, block: o.nukiBlock ?? b.st.beam, extend: 0, thin: true }); // 贯端与柱面齐平
  if (o.deck !== false) {
    const d = o.deck ?? {};
    // 地板 + 外圈封边（与殿堂相接的 open 边不封，否则地板中间会横着一条深色木条）
    const openSet = new Set(d.open ?? []);
    if (d.block) b.floor({ rect: [[x1, z1], [x2, z2]], y: o.top, block: d.block });
    else {
      // 缺省地板：顺着伸出方向铺的去皮木（侧面木纹就是一条条细木板），与木板一条一条交替（两种相近的木色，远看是细密的木板纹理；隔几条夹一条深色板缝读成几道粗黑条纹）
      const wood = /^(?:stripped_)?([a-z_]+?)_(?:log|wood|stem)$/.exec(parseState(block).name)?.[1] ?? b.st.wood;
      const alongZ = [...openSet].some(s => s === "north" || s === "south") || (!openSet.size && z2 - z1 >= x2 - x1);
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        const i = alongZ ? Math.min(x - x1, x2 - x) : Math.min(z - z1, z2 - z); // 从两边往里数，左右对称
        if (i % 2) b.set([x, o.top, z], `${wood}_planks`);
        else b.set([x, o.top, z], `stripped_${wood}_log`, { axis: alongZ ? "z" : "x" });
      }
    }
    const edge = d.edge ?? block;
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      const side = z === z1 ? "north" : z === z2 ? "south" : x === x1 ? "west" : x === x2 ? "east" : null;
      if (side && !openSet.has(side as Dir)) b.set([x, o.top, z], edge, ax(edge, z === z1 || z === z2 ? "x" : "z"));
    }
    if (d.railing !== false) {
      const open = new Set(d.open ?? []);
      const sides: [Dir, V2, V2][] = [["north", [x1, z1], [x2, z1]], ["east", [x2, z1], [x2, z2]], ["south", [x2, z2], [x1, z2]], ["west", [x1, z2], [x1, z1]]];
      for (const [dir, f, t] of sides) if (!open.has(dir)) b.railing({ path: [f, t], y: o.top + 1, block: d.railing ?? b.st.railing, style: "balustrade", post: d.accent, gaps: d.openings });
    }
  }
  const stats = legs.length ? { count: pillars.length, min: Math.min(...legs), max: Math.max(...legs), mean: Math.round(legs.reduce((a, c) => a + c, 0) / legs.length) } : { count: 0, min: 0, max: 0, mean: 0 };
  b.log(`stilts [[${x1},${z1}],[${x2},${z2}]] top=${o.top}: ${stats.count} 柱（柱距 ${ex}×${ez}），柱长 ${stats.min}–${stats.max} 格，贯 ${levels.length} 层${skipped ? `，${skipped} 处贴地省略` : ""}`);
  return { pillars, legs: stats, levels, xs, zs };
}

export interface HallOptions {
  /** 墙体（柱列）外轮廓 */
  rect: Rect;
  /** 室内地面 y（墙、柱从这一层起；地板在 y-1） */
  y: number;
  /** 墙高（格），默认 7 */
  height?: number;
  /** 正面朝向，默认 south（门居中） */
  front?: Dir;
  /** 开间（柱距），默认 4 */
  bay?: number;
  /** 木材族、柱、墙面：默认取当前风格（b.style） */
  wood?: string; post?: string; plaster?: string;
  /** 点缀色（如朱漆 "red_terracotta"）：用在立面的长押（横梁）与回廊栏杆的望柱上 */
  accent?: string;
  /** 各面开间填充（见 facade）；默认 正面中间门、其余开间按风格（东方 蔀戸/格子，西方 窗），两侧墙/窗交替，背面墙 */
  infill?: { front?: InfillSpec; back?: InfillSpec; sides?: InfillSpec };
  /** 回廊（外廊）宽度，东方风格默认 2、其余 0；带 balustrade 栏杆，open 的边不设栏杆 */
  veranda?: number; open?: Dir[];
  floor?: string;
  /** 台基：auto（默认，地面离地板 ≤ podiumMax（默认 2）处砌石台基，更高处出懸造柱网）/ podium / stilts / none */
  base?: "auto" | "podium" | "stilts" | "none";
  podiumMax?: number; baseBlock?: BlockArg;
  /** 下坡一侧柱网参数（every、nuki…） */
  stilts?: Partial<StiltsOptions>;
  /** 檐下斗栱，默认按风格（东方有） */
  brackets?: boolean;
  /** 屋顶参数（覆盖按风格的默认屋顶：类型 roofType、材料 roof、举折 roofProfile）；false 不要屋顶 */
  roof?: Partial<RoofOptions> | false;
  /** 室内分隔（见 floorplan，rect 缺省为墙内） */
  rooms?: FloorplanOptions["rooms"];
  /** 翼楼：正面两端各伸出一座低矮的小殿（自带屋顶、台基/柱网）。
   *  true 用默认尺寸；width 默认面宽的 0.16（至少 6），depth 伸出深度默认 9（舞台伸出翼廊之外一大截，不像夹在两翼之间的前院），height 默认墙高的一半 */
  wings?: boolean | { width?: number; depth?: number; height?: number };
}

type InfillSpec = Infill | Infill[] | ((i: number, n: number) => Infill);
export interface HallResult {
  floorY: number; wallTop: number; veranda: Rect; podium: number; stilts?: { count: number; min: number; max: number; mean: number };
  roof?: { eaveRect: Rect; peakY: number }; grid: { xs: number[]; zs: number[] }; wings: { veranda: Rect; roof?: { eaveRect: Rect; peakY: number } }[];
}

/** 木构殿堂：地板 + 自动台基/柱网 + 回廊栏杆 + 柱与开间立面 + 斗栱 + 入母屋屋顶（+ 室内分隔） */
export function hall(b: Dsl, o: HallOptions): HallResult {
  const [[x1, z1], [x2, z2]] = norm(o.rect);
  const st = b.st, east = st.furniture === "east";
  const H = o.height ?? 7, bay = o.bay ?? 4, wood = o.wood ?? st.wood, ver = Math.max(0, o.veranda ?? (east ? 2 : 0));
  const front = o.front ?? "south", y = o.y, top = y + H - 1;
  const known = (s: string) => b.validatorKnows(s);
  const post = o.post ?? (o.wood ? [woodPart(wood, "stripped_log"), woodPart(wood, "log")].find(known) ?? st.post : st.post);
  const planks = known(`${wood}_planks`) ? `${wood}_planks` : "spruce_planks";
  const V: Rect = [[x1 - ver, z1 - ver], [x2 + ver, z2 + ver]];
  // 缺省出檐：东方屋顶盖过回廊后再挑出 ≥ 5 格（约短跨的 0.18，深出檐是远看的主要特征）；西式 1–2 格
  const eave = east ? ver + Math.max(5, Math.round(Math.min(x2 - x1, z2 - z1) * 0.18)) : ver + (H >= 8 ? 2 : 1);
  const [[vx1, vz1], [vx2, vz2]] = V;

  // ---- 台基：逐列量地板下的空隙，靠山的浅处砌石台基（外圈随高度收分），深处留给懸造柱网
  const mode = o.base ?? "auto", pmax = o.podiumMax ?? 2; // 石台基只垫浅处；再深就出柱网（懸造），殿前不是一堵灰色石墙
  const baseBlock = o.baseBlock ?? (st.stone === "stone" || st.stone === "cobblestone" ? b.mix({ stone_bricks: 5, cobblestone: 2, mossy_stone_bricks: 1 }) : st.stone);
  const deep: V2[] = [];
  let podium = 0, buried = 0;
  for (let x = vx1; x <= vx2; x++) for (let z = vz1; z <= vz2; z++) {
    // 原地面（只认地形方块），没有地形时退回 groundY
    const g = b.terrainY(x, z) ?? b.groundY(x, z, y - 2);
    const gap = g === null ? Infinity : y - 2 - g; // 地面与地板之间的空格数
    if (g !== null && g >= y - 1) buried++;
    if (gap <= 0 || mode === "none") continue;
    if (mode === "podium" || (mode === "auto" && gap <= pmax)) {
      for (let yy = g! + 1; yy <= y - 2; yy++) b.set([x, yy, z], baseBlock);
      podium++;
    } else deep.push([x, z]);
  }
  if (buried > (vx2 - vx1 + 1) * (vz2 - vz1 + 1) * 0.25) b.issue("hall_buried", `hall 地板 y=${y - 1} 低于约 ${buried} 列原地面：殿堂埋进山里了，抬高 y 或挪到更低处（不要大挖）`);
  // 石台基外圈收分（石垣）：每高 3 格向外多出 1 圈，边沿用台阶收口
  if (podium && mode !== "none") {
    const stairsOf = typeof baseBlock === "string" && known(`${parseState(baseBlock).name.replace(/s$/, "")}_stairs`) ? `${parseState(baseBlock).name.replace(/s$/, "")}_stairs` : "stone_brick_stairs";
    for (let d = 1; d <= 4; d++) {
      const ring: [number, number, Dir][] = [];
      for (let x = vx1 - d; x <= vx2 + d; x++) { ring.push([x, vz1 - d, "south"]); ring.push([x, vz2 + d, "north"]); }
      for (let z = vz1 - d + 1; z <= vz2 + d - 1; z++) { ring.push([vx1 - d, z, "east"]); ring.push([vx2 + d, z, "west"]); }
      for (const [x, z, inward] of ring) {
        const cx = Math.max(vx1, Math.min(vx2, x)), cz = Math.max(vz1, Math.min(vz2, z));
        const g0 = b.groundY(cx, cz, y - 2);
        if (g0 === null || y - 2 - g0 <= 0 || y - 2 - g0 > pmax) continue; // 只在石台基的边上收分
        const topY = y - 2 - 3 * d, g = b.groundY(x, z, topY);
        if (g === null || topY <= g || topY - g > 3) continue; // 陡坡上不往下砌高墙（否则像一个贴上去的石箱）
        for (let yy = g + 1; yy < topY; yy++) b.set([x, yy, z], baseBlock);
        b.set([x, topY, z], stairsOf, { facing: inward, half: "bottom" });
      }
    }
  }
  // 石台基脚下加青苔（与草坡过渡，不是一刀切的灰色石墙）
  if (podium && (typeof baseBlock !== "string" || /^(stone_bricks|cobblestone|stone)$/.test(parseState(baseBlock).name))) b.weather({ from: [vx1 - 5, y - 2 - pmax - 12, vz1 - 5], to: [vx2 + 5, y - 2, vz2 + 5], replace: { stone_bricks: { mossy_stone_bricks: 0.25 }, cobblestone: { mossy_cobblestone: 0.3 }, stone_brick_stairs: { mossy_stone_brick_stairs: 0.3 } }, low: 4, scale: 3 });
  // 深处：懸造柱网（柱位与殿堂柱列对齐）
  let stiltInfo: ReturnType<typeof stilts> | undefined;
  if (deep.length && (mode === "auto" || mode === "stilts")) {
    const dx1 = Math.min(...deep.map(p => p[0])), dx2 = Math.max(...deep.map(p => p[0])), dz1 = Math.min(...deep.map(p => p[1])), dz2 = Math.max(...deep.map(p => p[1]));
    // 柱网比殿堂柱列疏一倍（柱距约 6–8 格），否则格构密成一堵墙；柱位仍落在殿堂柱列上
    const st = o.stilts ?? {};
    const sp = typeof st.every === "number" ? st.every : bay < 5 ? 6 : bay;
    const xs = gridLine(x1, x2, sp).filter(x => x >= dx1 && x <= dx2);
    const zs = gridLine(z1, z2, sp).filter(z => z >= dz1 && z <= dz2);
    // 落在石台基上的柱位由 stilts 自动省略（地面已贴着地板）
    stiltInfo = stilts(b, { ...st, rect: [[dx1, dz1], [dx2, dz2]], top: y - 1, xs: st.xs ?? xs, zs: st.zs ?? zs, deck: false, every: sp });
  }
  // ---- 场地上清掉屋檐范围内的树（树冠会穿进屋檐）
  if (b.site && o.roof !== false) {
    const ov = (o.roof && o.roof.overhang) ?? eave;
    b.clearVegetation({ rect: [[x1 - ov, z1 - ov], [x2 + ov, z2 + ov]], margin: 7 });
  }
  // ---- 地板与回廊
  b.floor({ rect: V, y: y - 1, block: o.floor ?? planks });
  // 地板外圈封边（接舞台的 open 边不封）
  const openV = new Set(o.open ?? []);
  for (let x = vx1; x <= vx2; x++) for (let z = vz1; z <= vz2; z++) {
    const side = z === vz1 ? "north" : z === vz2 ? "south" : x === vx1 ? "west" : x === vx2 ? "east" : null;
    if (side && !openV.has(side as Dir)) b.set([x, y - 1, z], post, blockInfo(parseState(post).name).shape === "axis" ? { axis: z === vz1 || z === vz2 ? "x" : "z" } : undefined);
  }
  if (ver > 0) {
    const open = new Set(o.open ?? []);
    const [fx, fz] = DIR_VEC[front];
    // 正面中间留口（接舞台或台阶）：奇数宽 3 格、偶数宽 4 格，关于中线对称
    const mid = (a: number, c: number) => { const m = (a + c) / 2; return Number.isInteger(m) ? [m - 1, m, m + 1] : [Math.floor(m) - 1, Math.floor(m), Math.ceil(m), Math.ceil(m) + 1]; };
    const gaps: V2[] = fz ? mid(x1, x2).map(x => [x, fz > 0 ? vz2 : vz1] as V2) : mid(z1, z2).map(z => [fx > 0 ? vx2 : vx1, z] as V2);
    const sides: [Dir, V2, V2][] = [["north", [vx1, vz1], [vx2, vz1]], ["east", [vx2, vz1], [vx2, vz2]], ["south", [vx2, vz2], [vx1, vz2]], ["west", [vx1, vz2], [vx1, vz1]]];
    // 回廊栏杆用半砖扶手（1.5 格高）：2 格高的原木扶手会挡住墙身下部，殿身读成一条被压扁的窄带
    for (const [dir, f, t] of sides) if (!open.has(dir)) b.railing({ path: [f, t], y, block: `${wood}_fence`, style: "balustrade", post: o.accent, gaps, cap: `${wood}_slab` });
  }
  // ---- 柱与立面（四面，按开间）
  const center = (n: number) => (n % 2 ? [Math.floor(n / 2)] : [n / 2 - 1, n / 2]);
  const frontFill = o.infill?.front ?? ((i: number, n: number): Infill => (center(n).includes(i) ? "door" : st.window === "shoji" ? "shitomi" : st.window === "lattice" ? "lattice" : "window"));
  const sideFill = o.infill?.sides ?? ((i: number, n: number): Infill => (i === 0 || i === n - 1 ? "plaster" : i % 2 ? "window" : "plaster"));
  const backFill = o.infill?.back ?? ((i: number, n: number): Infill => (center(n).includes(i) ? "window" : "plaster"));
  const sides: [Dir, V2, V2][] = [["north", [x1, z1], [x2, z1]], ["south", [x1, z2], [x2, z2]], ["west", [x1, z1], [x1, z2]], ["east", [x2, z1], [x2, z2]]];
  for (const [dir, f, t] of sides) {
    const fill = dir === front ? frontFill : dir === OPPOSITE[front] ? backFill : sideFill;
    // 点缀色：正面的柱与长押，其余三面只有长押
    // 填充退进一格：柱与长押凸出在前，立面有一道道竖向和横向的阴影，不是一整片平的格子
    facade(b, { from: f, to: t, y, height: H, out: dir, bay, infill: fill as any, post: dir === front && o.accent ? o.accent : post, beam: o.accent, wood, plaster: o.plaster, recess: 1 });
  }
  // ---- 斗栱（柱头上一朵朵的托架）
  // 高大殿堂三跳（出挑 3 层），一般两跳
  const tiers = H >= 9 ? 3 : 2; // 四跳的外端会顶穿缓起步的檐口屋面，露成屋面上一串木色短划
  if (o.brackets ?? st.brackets) b.corbels({ rect: [[x1, z1], [x2, z2]], y: top - tiers + 1, block: `${wood}_stairs`, depth: tiers, every: bay, style: "bracket" });
  // ---- 室内分隔
  if (o.rooms?.length) b.floorplan({ rect: [[x1 + 1, z1 + 1], [x2 - 1, z2 - 1]], y, height: H - 1, rooms: o.rooms, wood });
  // ---- 翼廊：先建（主屋顶后建，重叠处由主屋顶覆盖）。紧贴回廊外沿、从正面两端伸出，内侧（朝舞台）与背面不设栏杆；
  // 墙高只有主殿的一半，屋脊顺伸出方向，山墙朝前，屋脊收在主殿檐口之下
  const wings: HallResult[] = [];
  if (o.wings) {
    const wo = o.wings === true ? {} : o.wings;
    const [fx, fz] = DIR_VEC[front];
    const ww = Math.max(4, wo.width ?? Math.max(6, Math.round(((fz ? x2 - x1 : z2 - z1) + 1) * 0.16)));
    const wd = Math.max(4, wo.depth ?? 9), wh = Math.max(5, wo.height ?? Math.round(H * 0.5));
    const rects: [Rect, Dir][] = [];
    if (fz) {
      const zw = fz < 0 ? vz1 - 1 : vz2 + 1, [za, zb] = fz < 0 ? [zw - wd + 1, zw] : [zw, zw + wd - 1];
      rects.push([[[x1, za], [x1 + ww - 1, zb]], "east"], [[[x2 - ww + 1, za], [x2, zb]], "west"]);
    } else {
      const xw = fx < 0 ? vx1 - 1 : vx2 + 1, [xa, xb] = fx < 0 ? [xw - wd + 1, xw] : [xw, xw + wd - 1];
      rects.push([[[xa, z1], [xb, z1 + ww - 1]], "south"], [[[xa, z2 - ww + 1], [xb, z2]], "north"]);
    }
    for (const [r, inner] of rects) wings.push(hall(b, {
      rect: r, y, height: wh, front, bay, veranda: 1, open: [inner, OPPOSITE[front]], wood, post: o.post, plaster: o.plaster, accent: o.accent,
      base: o.base, podiumMax: o.podiumMax, baseBlock: o.baseBlock, stilts: o.stilts,
      infill: { front: (i: number, n: number) => (n > 1 && (i === 0 || i === n - 1) ? "plaster" : "lattice"), sides: "plaster", back: "open" },
      roof: { overhang: east ? 3 : 1, ...(east ? { cornerLift: 1.5 } : {}), ...(o.roof && typeof o.roof === "object" ? { material: o.roof.material, fascia: o.roof.fascia } : {}) },
    }));
  }
  // ---- 屋顶：按风格（东方：曲面、翼角、椽子、封檐板；西方：直坡），檐口盖过回廊
  let roof: ReturnType<Dsl["roof"]> | undefined;
  if (o.roof !== false) {
    const curved = st.roofProfile ? { style: st.roofProfile, cornerLift: 2, fascia: [woodPart(wood, "stripped_log"), post].find(known) ?? post, rafters: true } : { pitch: st.pitch };
    roof = b.roof({ rect: [[x1, z1], [x2, z2]], y: top + 1, type: st.roofType === "pyramid" ? "hip" : st.roofType, overhang: eave, material: st.roof, ...curved, ...(o.roof ?? {}) });
  }
  // 登记正面朝向（世界坐标）：voxel_finish 按它取景，成品图对准正面
  const [fx0, fz0] = DIR_VEC[front], w0 = b.toWorld(0, 0, 0), w1 = b.toWorld(fx0, 0, fz0);
  b.meta.notes.push(`front:${w1[0] - w0[0]},${w1[2] - w0[2]}`);
  b.log(`hall [[${x1},${z1}],[${x2},${z2}]] y=${y}：石台基 ${podium} 列${stiltInfo ? `，懸造 ${stiltInfo.legs.count} 柱（柱长 ${stiltInfo.legs.min}–${stiltInfo.legs.max}）` : ""}${roof ? `，屋脊 y=${roof.peakY}` : ""}`);
  // 殿堂柱网（每两开间一条线，外扩到回廊边）：前方平台 stilts({align: h.grid}) 与它对齐
  const grid = { xs: gridLine(x1, x2, bay < 5 ? 6 : bay), zs: gridLine(z1, z2, bay < 5 ? 6 : bay) };
  return { floorY: y, wallTop: top, veranda: V, podium, stilts: stiltInfo?.legs, roof, grid, wings: wings.map((w: HallResult) => ({ veranda: w.veranda, roof: w.roof })) };
}
