// 室内：按用途划分房间（隔墙、门洞）、楼梯间，按用途布置家具，并把房间登记到 meta.rooms 供可达性检查与平面图。
import type { Dir } from "../core/state.js";
import { CW, DIR_VEC, OPPOSITE, parseState } from "../core/state.js";
import type { Rect, V2, V3 } from "./builder.js";
import type { Dsl } from "./index.js";
import { decorate, type Theme } from "./decor.js";

export type RoomUse = "worship" | "chapel" | "living" | "bedroom" | "kitchen" | "dining" | "tavern" | "storage" | "shop" | "study" | "library" | "throne" | "smithy" | "corridor"
  | "helm" | "engine" | "cabin" | "bunks" | "arcane" | "observation" | "workshop";
export const ROOM_USES: RoomUse[] = ["worship", "chapel", "living", "bedroom", "kitchen", "dining", "tavern", "storage", "shop", "study", "library", "throne", "smithy", "corridor",
  "helm", "engine", "cabin", "bunks", "arcane", "observation", "workshop"];
/** 用途别名（船、飞艇、塔楼里常见的叫法） */
export const USE_ALIASES: Record<string, RoomUse> = {
  bridge: "helm", cockpit: "helm", wheelhouse: "helm", cargo: "storage", hold: "storage", galley: "kitchen", mess: "dining",
  quarters: "bunks", crew: "bunks", barracks: "bunks", captain: "cabin", lab: "arcane", laboratory: "arcane", alchemy: "arcane",
  lounge: "observation", gallery: "observation", boiler: "engine", machinery: "engine", forge: "smithy",
};
export const resolveUse = (u: string): RoomUse | undefined => (ROOM_USES as string[]).includes(u) ? u as RoomUse : USE_ALIASES[u];
export interface RoomSpec {
  name: string; use?: RoomUse | keyof typeof USE_ALIASES;
  /** 房间轮廓（含四周墙线；相邻房间共用一条墙线） */
  rect: Rect;
  /** 房间的「里侧」（祭坛、床头、柜台背后所靠的墙），默认 north */
  back?: Dir;
  /** 在房间这一侧（或几侧）的墙线中点开门（外墙也开）：不和别的房间共墙、要直通室外/走廊的房间用 */
  door?: Dir | Dir[];
  /** 这一间的软装密度（覆盖 floorplan.decor） */
  decor?: number | false;
}
export interface FloorplanOptions {
  /** 建筑外墙轮廓（外墙由 facade/room/hall 砌；这里只砌内部隔墙）；给了 clip 时可省略 */
  rect?: Rect;
  /** 不规则的可用平面（如 hull().levels[i].cells、圆塔的内圈）：隔墙、门洞、家具只落在这些格里，之外当作外墙 */
  clip?: V2[];
  /** 室内地面 y（隔墙从这一层起） */
  y: number;
  /** 隔墙高度（到天花），默认 5 */
  height?: number;
  rooms: RoomSpec[];
  /** 隔墙方块、柱木材族（默认取风格的 plaster / wood） */
  wall?: string; wood?: string;
  /** 相邻房间共用墙上自动开门（默认 true = 1×2 门洞；"door" = 装上风格的门） */
  doors?: boolean | "door";
  /** 按用途摆家具（默认 true） */
  furnish?: boolean;
  /** 软装（decorate）密度 0–1，默认 0.5；false 不要 */
  decor?: number | false;
  /** 软装主题（默认跟随风格） */
  theme?: string | Partial<Theme>;
}
export interface RoomMeta { name: string; use: string; rect: Rect; y: number; height: number }

const norm = (r: Rect): Rect => [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];

/** 平面：内部隔墙（房间轮廓中不在外墙上的墙线）+ 房间之间的门洞 + 按用途布置 + 登记房间 */
export function floorplan(b: Dsl, o: FloorplanOptions) {
  const clip = o.clip?.length ? new Set(o.clip.map(([x, z]) => `${x},${z}`)) : null;
  const rect: Rect | undefined = o.rect ?? (o.clip?.length ? [[Math.min(...o.clip.map(c => c[0])), Math.min(...o.clip.map(c => c[1]))], [Math.max(...o.clip.map(c => c[0])), Math.max(...o.clip.map(c => c[1]))]] : undefined);
  if (!rect) { b.issue("bad_floorplan", "floorplan 需要 rect 或 clip"); return { rooms: 0, doorways: [] as V3[] }; }
  const [[X1, Z1], [X2, Z2]] = norm(rect), H = o.height ?? 5, wood = o.wood ?? b.st.wood;
  const wall = o.wall ?? b.st.plaster;
  const post = b.validatorKnows(`stripped_${wood}_log`) ? `stripped_${wood}_log` : `${wood}_log`;
  const rooms = o.rooms.map(r => ({ ...r, rect: norm(r.rect) }));
  const onOutline = (x: number, z: number) => clip ? !clip.has(`${x},${z}`) : x === X1 || x === X2 || z === Z1 || z === Z2;
  const edge = (r: Rect, x: number, z: number) => {
    const [[a, c], [bx, d]] = r;
    return x >= a && x <= bx && z >= c && z <= d && (x === a || x === bx || z === c || z === d);
  };
  for (const r of rooms) {
    const [[a, c], [bx, d]] = r.rect;
    // 不规则平面：房间外墙线可以落在外壳上（clip 只含壳内格），只要求房间与可用平面有交集
    if (clip ? !o.clip!.some(([x, z]) => x > a && x < bx && z > c && z < d) : a < X1 || bx > X2 || c < Z1 || d > Z2) b.issue("room_outside", `房间 ${r.name} 超出 floorplan.${clip ? "clip（与可用平面不相交）" : "rect"}`);
    if (bx - a < 2 || d - c < 2) b.issue("room_small", `房间 ${r.name} 太小（至少 3×3 含墙）`);
  }
  // 隔墙
  const wallCells = new Set<string>();
  for (const r of rooms) {
    const [[a, c], [bx, d]] = r.rect;
    for (let x = a; x <= bx; x++) for (let z = c; z <= d; z++) if (edge(r.rect, x, z) && !onOutline(x, z)) wallCells.add(`${x},${z}`);
  }
  for (const k of wallCells) {
    const [x, z] = k.split(",").map(Number);
    const corner = rooms.some(r => { const [[a, c], [bx, d]] = r.rect; return (x === a || x === bx) && (z === c || z === d); });
    for (let y = o.y; y < o.y + H; y++) b.set([x, y, z], corner ? post : wall, corner ? { axis: "y" } : undefined);
  }
  // 门洞：两房共用墙段中点开 1 宽 2 高的洞（推拉门打开的样子）
  const doorways: V3[] = [];
  if (o.doors !== false) for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const shared: V2[] = [];
    const [[a, c], [bx, d]] = rooms[i].rect;
    for (let x = a; x <= bx; x++) for (let z = c; z <= d; z++) {
      if (!edge(rooms[i].rect, x, z) || !edge(rooms[j].rect, x, z) || onOutline(x, z)) continue;
      const cornerI = (x === a || x === bx) && (z === c || z === d);
      const [[a2, c2], [b2, d2]] = rooms[j].rect, cornerJ = (x === a2 || x === b2) && (z === c2 || z === d2);
      if (!cornerI && !cornerJ) shared.push([x, z]);
    }
    if (!shared.length) continue;
    shared.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const [x, z] = shared[Math.floor(shared.length / 2)];
    opening(x, z);
  }
  // 指定方向的门（含外墙）：该侧墙线中点
  for (const r of rooms) for (const d of r.door === undefined ? [] : Array.isArray(r.door) ? r.door : [r.door]) {
    const [[a, c], [bx, dd]] = r.rect;
    const [x, z] = d === "north" ? [Math.floor((a + bx) / 2), c] : d === "south" ? [Math.floor((a + bx) / 2), dd] : d === "west" ? [a, Math.floor((c + dd) / 2)] : [bx, Math.floor((c + dd) / 2)];
    if (clip && !clip.has(`${x - DIR_VEC[d][0]},${z - DIR_VEC[d][1]}`)) { b.issue("bad_door", `房间 ${r.name} 的 ${d} 门落在可用平面之外`); continue; }
    opening(x, z, d);
  }
  function opening(x: number, z: number, facing?: Dir) {
    b.set([x, o.y, z], null); b.set([x, o.y + 1, z], null);
    if (o.doors === "door") {
      // 墙线沿 z 走（门洞上下两格是墙）→ 门朝东西；否则朝南北
      const f = facing ?? (wallCells.has(`${x},${z - 1}`) || wallCells.has(`${x},${z + 1}`) ? "east" : "south");
      b.door({ at: [x, o.y, z], facing: f });
    }
    doorways.push([x, o.y, z]);
  }
  // 家具与登记
  for (const r of rooms) {
    const [[a, c], [bx, d]] = r.rect, inner: Rect = [[a + 1, c + 1], [bx - 1, d - 1]];
    const use = r.use ? resolveUse(r.use) : undefined;
    if (r.use && !use) b.issue("unknown_use", `房间 ${r.name} 的用途 "${r.use}" 不认识，可选: ${ROOM_USES.join(" / ")}`);
    const decor = r.decor ?? o.decor ?? 0.5;
    if (o.furnish !== false && use) furnish(b, { rect: inner, y: o.y, use, back: r.back ?? "north", wood, height: H, mask: o.clip, decor, theme: o.theme });
    // 不规则平面：登记的范围收缩到房间里真正可用的格（clip ∩ rect），平面图标签才落在船壳里
    let reg = inner;
    if (clip) {
      const own = o.clip!.filter(([x, z]) => x >= inner[0][0] && x <= inner[1][0] && z >= inner[0][1] && z <= inner[1][1]);
      if (own.length) reg = [[Math.min(...own.map(p => p[0])), Math.min(...own.map(p => p[1]))], [Math.max(...own.map(p => p[0])), Math.max(...own.map(p => p[1]))]];
    }
    const w0 = b.toWorld(reg[0][0], o.y, reg[0][1]), w1 = b.toWorld(reg[1][0], o.y, reg[1][1]);
    (b.meta as any).rooms.push({ name: r.name, use: use ?? r.use ?? "room", rect: [[Math.min(w0[0], w1[0]), Math.min(w0[2], w1[2])], [Math.max(w0[0], w1[0]), Math.max(w0[2], w1[2])]], y: w0[1], height: H } satisfies RoomMeta);
  }
  return { rooms: rooms.length, doorways };
}

/** 门洞、外门旁边的格子不放家具（留出通道） */
export function keepClear(b: Dsl, x: number, y: number, z: number) {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const s = b.get([x + dx, y, z + dz]), above = b.get([x + dx, y + 1, z + dz]);
    if (s === null && above === null && b.get([x + dx, y - 1, z + dz]) !== null) {
      // 邻格是地面上的空洞：若它在墙线上（上方 2 格处是墙），就是门洞
      if (b.get([x + dx, y + 2, z + dz]) !== null) return true;
    }
    if (s && /_door\b|_door\[/.test(s)) return true;
    // 楼梯的上下口：最低一级前面那格（台阶朝离开这格的方向升）、最高一级之后的落脚格（下面一层是朝这格升的台阶）
    if (s && stairToward(s, dx, dz)) return true;
    const lo = b.get([x + dx, y - 1, z + dz]);
    if (lo && stairToward(lo, -dx, -dz) && b.get([x + dx, y, z + dz]) === null) return true;
  }
  return false;
}
/** 正放（下半）的台阶，且朝 (dx,dz) 方向上升（facing 即上升方向） */
function stairToward(state: string, dx: number, dz: number) {
  const st = parseState(state);
  if (!/_stairs$/.test(st.name) || st.props.half === "top") return false;
  const v = DIR_VEC[st.props.facing as Dir];
  return !!v && v[0] === dx && v[1] === dz;
}

export interface FurnishOptions {
  rect: Rect; y: number; use: RoomUse | keyof typeof USE_ALIASES; back?: Dir; wood?: string;
  /** 层高（到天花板的格数）：给了就在房间中央天花板下挂灯 */
  height?: number;
  /** 只在这些格里摆（不规则平面） */
  mask?: V2[];
  /** 天花板吊灯，默认 true（"none" 不要；也可指定方块，如 "soul_lantern"） */
  light?: boolean | string;
  /** 摆完家具后接着做软装（decorate）的密度 0–1；默认 0.5，false 不要 */
  decor?: number | false;
  theme?: string | Partial<Theme>;
}
/** 按用途布置家具（只沿墙和中央摆放，门洞旁留空，保证能走进去） */
export function furnish(b: Dsl, o: FurnishOptions) {
  const [[x1, z1], [x2, z2]] = norm(o.rect), y = o.y, wood = o.wood ?? b.st.wood, back = o.back ?? "north";
  const west = b.st.furniture === "west", mask = o.mask?.length ? new Set(o.mask.map(([x, z]) => `${x},${z}`)) : null;
  const [bx, bz] = DIR_VEC[back], front = OPPOSITE[back];
  const W = x2 - x1 + 1, D = z2 - z1 + 1;
  let n = 0;
  const put = (x: number, z: number, block: string, props?: Record<string, string>, dy = 0) => {
    if (x < x1 || x > x2 || z < z1 || z > z2 || (mask && !mask.has(`${x},${z}`))) return false;
    if (!b.isEmpty([x, y + dy, z]) || keepClear(b, x, y, z)) return false;
    b.set([x, y + dy, z], block, props); n++; return true;
  };
  // 靠里侧墙的一排格子（沿墙方向 t），以及离里墙 k 格的一排。
  // 不规则平面（mask）里「墙」是弯的：每一列从里侧往外数第 k 个可用格，家具顺着船壳/圆墙摆
  // clip 常把船壳墙格也算进来：摆家具前就有方块的格当墙，不算可用格
  const walled = new Set<string>();
  if (mask) for (const k of mask) { const [x, z] = k.split(",").map(Number); if (x >= x1 && x <= x2 && z >= z1 && z <= z2 && !b.isEmpty([x, y, z])) walled.add(k); }
  const nth = (cells: V2[], k: number): V2 | null => {
    if (!mask) return cells[k] ?? null;
    let i = 0;
    for (const c of cells) { const key = `${c[0]},${c[1]}`; if (mask.has(key) && !walled.has(key)) { if (i === k) return c; i++; } }
    return null;
  };
  const line = (fixedX: boolean, along: number, fromHi: boolean): V2[] => {
    const out: V2[] = [];
    if (fixedX) { for (let z = fromHi ? z2 : z1; fromHi ? z >= z1 : z <= z2; z += fromHi ? -1 : 1) out.push([along, z]); }
    else for (let x = fromHi ? x2 : x1; fromHi ? x >= x1 : x <= x2; x += fromHi ? -1 : 1) out.push([x, along]);
    return out;
  };
  const row = (k: number): V2[] => {
    const out: V2[] = [];
    if (bz) { for (let x = x1; x <= x2; x++) { const c = nth(line(true, x, bz > 0), k); if (c) out.push(c); } }
    else for (let z = z1; z <= z2; z++) { const c = nth(line(false, z, bx > 0), k); if (c) out.push(c); }
    return out;
  };
  const side = (k: number, which: 0 | 1): V2[] => {
    const out: V2[] = [];
    if (bz) { for (let z = z1; z <= z2; z++) { const c = nth(line(false, z, !!which), k); if (c) out.push(c); } }
    else for (let x = x1; x <= x2; x++) { const c = nth(line(true, x, !!which), k); if (c) out.push(c); }
    return out;
  };
  const len = bz ? W : D, mid = (r: V2[]) => r.slice(Math.floor(r.length * 0.2), Math.ceil(r.length * 0.8));
  /** 桌子（栅栏 + 压力板桌面）与四周的椅子（台阶朝桌） */
  const table = (x: number, z: number, chairs = true) => {
    if (!put(x, z, `${wood}_fence`)) return;
    put(x, z, `${wood}_pressure_plate`, undefined, 1);
    if (chairs) for (const [d, f] of [[[1, 0], "west"], [[-1, 0], "east"], [[0, 1], "north"], [[0, -1], "south"]] as [V2, Dir][]) put(x + d[0], z + d[1], `${wood}_stairs`, { facing: OPPOSITE[f] });
  };
  const u0 = resolveUse(o.use) ?? "corridor", use = u0 === "chapel" ? "worship" : u0;
  const cx = Math.floor((x1 + x2) / 2), cz = Math.floor((z1 + z2) / 2);
  switch (use === "worship" && west ? "chapel" : use === "living" && west ? "parlor" : use) {
    case "chapel": {
      // 礼拜堂：里侧抬高一级的圣坛区（半砖铺满）、圣坛上两格宽以上的祭坛（雕纹石砖 + 白布 + 蜡烛）、其后墙上金色十字；
      // 中间红毯主通道，两侧成排长椅（台阶朝祭坛），靠墙各留一条侧廊，入口处留出前厅
      const deep = bz ? D : W, chancel = Math.max(2, Math.min(6, Math.round(deep * 0.15)));
      const aisle = Math.floor(len / 2), half = len >= 11 ? 1 : 0, sideGap = len >= 9 ? 2 : 1;
      for (let k = 0; k < chancel; k++) row(k).forEach(([x, z], i) => { if (i > 0 && i < len - 1) put(x, z, k === chancel - 1 ? "polished_andesite_stairs" : "polished_andesite_slab", k === chancel - 1 ? { facing: back } : { type: "bottom" }); });
      const aw = Math.max(3, Math.round(len * 0.2)) | 1, a0 = aisle - (aw >> 1);
      row(1).forEach(([x, z], i) => {
        if (i < a0 || i >= a0 + aw) return;
        b.set([x, y, z], "chiseled_stone_bricks"); n++;
        put(x, z, "white_carpet", undefined, 1);
        if (i === a0 || i === a0 + aw - 1) put(x, z, "candle", { candles: "3", lit: "true" }, 2);
      });
      const c0 = row(0)[aisle];
      if (c0) { for (let dy = 1; dy <= 4; dy++) put(c0[0], c0[1], "gold_block", undefined, dy); const [ax, az] = bz ? [1, 0] : [0, 1]; put(c0[0] + ax, c0[1] + az, "gold_block", undefined, 3); put(c0[0] - ax, c0[1] - az, "gold_block", undefined, 3); }
      for (let k = chancel + 1; k < deep - 2; k += 2) row(k).forEach(([x, z], i) => { if (Math.abs(i - aisle) > half && i >= sideGap && i < len - sideGap) put(x, z, `${wood}_stairs`, { facing: front }); });
      for (let k = chancel; k < deep; k++) for (let d = -half; d <= half; d++) { const p = row(k)[aisle + d]; if (p) put(p[0], p[1], "red_carpet"); }
      break;
    }
    case "parlor": {
      // 起居室：中央地毯 + 桌椅、墙边书架与灯
      for (let x = cx - 2; x <= cx + 2; x++) for (let z = cz - 2; z <= cz + 2; z++) if (Math.abs(x - cx) + Math.abs(z - cz) > 1) put(x, z, "red_carpet");
      table(cx, cz);
      row(0).forEach(([x, z], i) => i % 3 === 1 && put(x, z, "bookshelf"));
      put(x1, z1, "lantern");
      break;
    }
    case "dining": {
      // 餐厅：沿长向一张长桌（栅栏 + 地毯桌面），两侧椅子
      const alongX = W >= D, c = alongX ? Math.floor((z1 + z2) / 2) : Math.floor((x1 + x2) / 2);
      for (let t = (alongX ? x1 : z1) + 1; t <= (alongX ? x2 : z2) - 1; t++) {
        const [x, z] = alongX ? [t, c] : [c, t];
        if (!put(x, z, `${wood}_fence`)) continue;
        put(x, z, "white_carpet", undefined, 1);
        for (const s of [-1, 1]) put(alongX ? x : x + s, alongX ? z + s : z, `${wood}_stairs`, { facing: alongX ? (s < 0 ? "north" : "south") : (s < 0 ? "west" : "east") });
      }
      break;
    }
    case "tavern": {
      // 酒馆：里侧吧台（上半台阶）+ 背后酒桶墙，厅里散放桌椅
      mid(row(2)).forEach(([x, z]) => put(x, z, `${wood}_slab`, { type: "top" }));
      row(0).forEach(([x, z]) => { put(x, z, "barrel", { facing: front }); put(x, z, "barrel", { facing: front }, 1); });
      for (let k = 5; k < (bz ? D : W) - 1; k += 4) row(k).forEach(([x, z], i) => { if (i % 4 === 2 && i < len - 1) table(x, z); });
      const r2 = mid(row(2)); if (r2.length) put(r2[0][0], r2[0][1], "lantern", undefined, 1);
      break;
    }
    case "library": {
      for (const r of [row(0), side(0, 0), side(0, 1)]) r.forEach(([x, z]) => { if (put(x, z, "bookshelf")) put(x, z, "bookshelf", undefined, 1); });
      const c = mid(row(3));
      c.forEach(([x, z], i) => i % 4 === 1 && table(x, z, false));
      if (c.length) put(c[c.length - 1][0], c[c.length - 1][1], "lectern", { facing: back });
      break;
    }
    case "throne": {
      // 王座厅：里侧中央两级台 + 王座（台阶朝前 + 两侧扶手）+ 红毯直通门口 + 两侧旗帜位的柱灯
      const r0 = row(0), r1 = row(1), c = Math.floor(len / 2);
      for (const [x, z] of mid(r0).concat(mid(r1))) put(x, z, "polished_andesite");
      const t = r0[c];
      if (t) { b.set([t[0], y + 1, t[1]], "quartz_stairs", { facing: back }); for (const s of [-1, 1]) { const p = r0[c + s]; if (p) b.set([p[0], y + 1, p[1]], "gold_block"); } n += 3; }
      for (let k = 2; k < (bz ? D : W); k++) { const p = row(k)[c]; if (p) put(p[0], p[1], "red_carpet"); }
      for (const s of [0, 1] as const) side(0, s).forEach(([x, z], i) => { if (i % 4 === 2 && put(x, z, "polished_andesite")) put(x, z, "lantern", undefined, 1); });
      break;
    }
    case "smithy": {
      const items = ["anvil", "blast_furnace", "grindstone", "smithing_table", "lava_cauldron", "chest", "furnace"];
      mid(row(0)).forEach(([x, z], i) => put(x, z, items[i % items.length], /furnace|chest/.test(items[i % items.length]) ? { facing: front } : /anvil|grindstone/.test(items[i % items.length]) ? { facing: CW[front] } : undefined));
      break;
    }
    case "worship": {
      // 须弥坛：里侧中段两格深的木台 + 中央厨子（深色木龛，内供金色佛像）+ 两侧灯笼；正中铺红毯通向门
      for (const k of [0, 1]) for (const [x, z] of mid(row(k))) put(x, z, `${wood}_slab`, { type: "top" });
      const r0 = row(0), c = r0[Math.floor(r0.length / 2)];
      for (const dy of [1, 2]) b.set([c[0], y + dy, c[1]], "dark_oak_planks");
      b.set([c[0], y + 3, c[1]], "dark_oak_slab", { type: "bottom" });
      b.set([c[0] - bx, y + 1, c[1] - bz], "gold_block"); n += 4;
      const r1 = mid(row(1));
      if (r1.length >= 2) { for (const p of [r1[0], r1[r1.length - 1]]) { b.set([p[0], y + 1, p[1]], `${wood}_fence`); b.set([p[0], y + 2, p[1]], "lantern"); n += 2; } }
      for (let k = 2; k < (bz ? D : W); k++) { const p = row(k)[Math.floor(len / 2)]; if (p) put(p[0], p[1], "red_carpet"); }
      break;
    }
    case "living": {
      // 座敷：满铺榻榻米（浅黄地毯，隔行深浅）+ 中央矮桌 + 角落行灯
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) put(x, z, ((bz ? z - z1 : x - x1) >> 1) % 2 ? "yellow_carpet" : "lime_carpet");
      if (W >= 4 && D >= 4) { b.set([cx, y, cz], `${wood}_trapdoor`, { half: "top", facing: front }); b.set([cx + (bz ? 1 : 0), y, cz + (bz ? 0 : 1)], `${wood}_trapdoor`, { half: "top", facing: front }); n += 2; }
      b.set([x1, y, z1], "lantern"); n++;
      break;
    }
    case "bedroom": {
      // 床头靠里墙，隔一格一张；床尾放箱子；角落灯
      const r0 = row(0);
      for (let i = 1; i + 1 < r0.length; i += 3) {
        const [x, z] = r0[i], fx = x - bx, fz = z - bz;
        if (!b.isEmpty([x, y, z]) || !b.isEmpty([fx, y, fz]) || keepClear(b, x, y, z) || keepClear(b, fx, y, fz)) continue;
        b.set([x, y, z], "red_bed", { part: "head", facing: back }); b.set([fx, y, fz], "red_bed", { part: "foot", facing: back }); n += 2;
        put(fx - bx, fz - bz, "chest", { facing: front });
      }
      put(r0[r0.length - 1][0], r0[r0.length - 1][1], "lantern");
      break;
    }
    case "kitchen": {
      const items = ["furnace", "smoker", "crafting_table", "cauldron", "barrel", "chest", "barrel"];
      mid(row(0)).forEach(([x, z], i) => put(x, z, items[i % items.length], /furnace|smoker|chest/.test(items[i % items.length]) ? { facing: front } : undefined));
      side(0, 0).slice(1, -1).forEach(([x, z], i) => i % 2 === 0 && put(x, z, "barrel", { facing: "up" }));
      break;
    }
    case "storage": {
      for (const r of [row(0), side(0, 0), side(0, 1)]) r.forEach(([x, z], i) => { if (put(x, z, i % 3 === 2 ? "chest" : "barrel", i % 3 === 2 ? { facing: front } : { facing: "up" }) && i % 3 !== 2) put(x, z, "barrel", { facing: "up" }, 1); });
      break;
    }
    case "shop": {
      // 帐场：离里墙 2 格一道柜台（上半台阶），柜台后货架（木桶）
      mid(row(2)).forEach(([x, z]) => put(x, z, `${wood}_slab`, { type: "top" }));
      row(0).forEach(([x, z], i) => { put(x, z, "barrel", { facing: "up" }); if (i % 2 === 0) put(x, z, "barrel", { facing: "up" }, 1); });
      const r2 = mid(row(2));
      if (r2.length) put(r2[0][0], r2[0][1], "lantern", undefined, 1);
      break;
    }
    case "study": {
      row(0).forEach(([x, z]) => { if (put(x, z, "bookshelf")) put(x, z, "bookshelf", undefined, 1); });
      const c = mid(row(2));
      if (c.length) { put(c[0][0], c[0][1], "lectern", { facing: back }); put(c[c.length - 1][0], c[c.length - 1][1], "lantern"); }
      break;
    }
    case "helm": {
      // 驾驶舱 / 舰桥：前墙下一排仪表（观察者 + 拉杆 + 红石灯），中央舵轮台（栅栏柱 + 竖起的活板门做轮盘），两侧海图桌与讲台
      const c = Math.floor(len / 2), r1 = row(1);
      mid(row(0)).forEach(([x, z], i) => { if (put(x, z, i % 2 ? "observer" : "polished_blackstone", i % 2 ? { facing: front } : undefined) && i % 2 === 0) put(x, z, "lever", { face: "floor", facing: front }, 1); });
      const h = row(2)[c];
      if (h && put(h[0], h[1], `${wood}_fence`)) put(h[0], h[1], `${wood}_trapdoor`, { open: "true", facing: front, half: "bottom" }, 1);
      if (r1.length >= 5) { put(r1[1][0], r1[1][1], "cartography_table"); put(r1[r1.length - 2][0], r1[r1.length - 2][1], "lectern", { facing: front }); }
      const bell = row(Math.min(3, (bz ? D : W) - 1))[0]; if (bell) put(bell[0], bell[1], "bell", { attachment: "floor", facing: CW[front] });
      break;
    }
    case "engine": {
      // 轮机舱：里墙一排锅炉（高炉 + 上方铜块，铜管通到天花），中央 2×2 锅炉筒（铁块 + 顶部炼药锅），侧墙仪表（观察者、活塞）
      const H = o.height ?? 4;
      mid(row(0)).forEach(([x, z], i) => {
        if (!put(x, z, i % 3 === 1 ? "furnace" : "blast_furnace", { facing: front, lit: "true" })) return;
        put(x, z, "copper_block", undefined, 1);
        for (let dy = 2; dy < H; dy++) put(x, z, "lightning_rod", { facing: "up" }, dy);
      });
      if (W >= 6 && D >= 6) for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { if (put(cx + dx, cz + dz, "iron_block")) put(cx + dx, cz + dz, dx === dz ? "cauldron" : "waxed_cut_copper", undefined, 1); }
      for (const s of [0, 1] as const) side(0, s).slice(1, -1).forEach(([x, z], i) => put(x, z, i % 3 === 0 ? "piston" : i % 3 === 1 ? "observer" : "redstone_lamp", i % 3 === 0 ? { facing: "up" } : i % 3 === 1 ? { facing: "up" } : { lit: "true" }));
      break;
    }
    case "cabin": {
      // 船长室 / 主卧：床头靠里墙、床边书桌（讲台 + 海图桌）、书架、箱子、地毯
      const r0 = row(0), c = Math.floor(len / 2);
      const [hx, hz] = r0[Math.max(0, c - 1)] ?? r0[0];
      if (b.isEmpty([hx, y, hz]) && b.isEmpty([hx - bx, y, hz - bz])) { b.set([hx, y, hz], "blue_bed", { part: "head", facing: back }); b.set([hx - bx, y, hz - bz], "blue_bed", { part: "foot", facing: back }); n += 2; }
      const d = r0[c + 1]; if (d) { put(d[0], d[1], "chest", { facing: front }); }
      side(0, 0).slice(1, -1).forEach(([x, z], i) => { if (i < 3 && put(x, z, "bookshelf")) put(x, z, "bookshelf", undefined, 1); });
      const desk = side(0, 1)[Math.floor(side(0, 1).length / 2)];
      if (desk) { put(desk[0], desk[1], "cartography_table"); }
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz; z <= cz + 1; z++) put(x, z, "red_carpet");
      break;
    }
    case "bunks": {
      // 船员舱：沿里墙与两侧成排的双层铺（下铺床、上方半砖托上铺床，层高不够就单层）+ 床尾箱子
      const H = o.height ?? 4, stack = H >= 4;
      const lines: V2[][] = [row(0)];
      if ((bz ? W : D) >= 7) lines.push(row((bz ? D : W) - 1));
      for (const r0 of lines) {
        const bk = r0 !== lines[0] ? front : back, [ux, uz] = DIR_VEC[bk];
        // 放下一张隔一格再放；放不下就试下一格（窄的弯墙舱室里能放下的列不一定在偶数位）
        for (let i = 0; i < r0.length; i++) {
          const [x, z] = r0[i], fx = x - ux, fz = z - uz;
          if (!b.isEmpty([x, y, z]) || !b.isEmpty([fx, y, fz]) || keepClear(b, x, y, z) || keepClear(b, fx, y, fz) || (mask && (!mask.has(`${x},${z}`) || !mask.has(`${fx},${fz}`)))) continue;
          i++;
          b.set([x, y, z], "white_bed", { part: "head", facing: bk }); b.set([fx, y, fz], "white_bed", { part: "foot", facing: bk }); n += 2;
          if (stack && b.isEmpty([x, y + 2, z]) && b.isEmpty([fx, y + 2, fz])) {
            b.set([x, y + 1, z], `${wood}_slab`, { type: "top" }); b.set([fx, y + 1, fz], `${wood}_slab`, { type: "top" });
            b.set([x, y + 2, z], "light_gray_bed", { part: "head", facing: bk }); b.set([fx, y + 2, fz], "light_gray_bed", { part: "foot", facing: bk }); n += 4;
          }
        }
      }
      side(0, 0).slice(2, -2).forEach(([x, z], i) => i % 2 === 0 && put(x, z, "chest", { facing: bz ? "east" : "south" }));
      break;
    }
    case "arcane": {
      // 魔法室 / 秘法核心：中央附魔台（四周铺紫色地毯），里墙书架 + 酿造台 + 炼药锅，四角紫水晶簇，中轴一根晶柱（紫水晶块 + 末地烛 + 海晶灯）
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) if (x !== cx || z !== cz) put(x, z, "purple_carpet");
      put(cx, cz, "enchanting_table");
      mid(row(0)).forEach(([x, z], i) => put(x, z, i % 4 === 1 ? "brewing_stand" : i % 4 === 3 ? "water_cauldron" : "bookshelf", i % 4 === 3 ? { level: "3" } : undefined));
      for (const [x, z] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]] as V2[]) put(x, z, "amethyst_cluster", { facing: "up" });
      const H = o.height ?? 4, pc = row(Math.min(2, (bz ? D : W) - 1))[Math.floor(len / 2) + 2];
      if (pc && put(pc[0], pc[1], "amethyst_block")) { put(pc[0], pc[1], "sea_lantern", undefined, 1); for (let dy = 2; dy < H; dy++) put(pc[0], pc[1], "end_rod", { facing: "up" }, dy); }
      break;
    }
    case "observation": {
      // 观景廊：面朝前墙（窗）成排的长椅（台阶背靠里侧），角落盆栽与望远镜台（栅栏 + 避雷针）
      const deep = bz ? D : W;
      for (let k = 1; k < deep - 1; k += 3) row(deep - 1 - k).forEach(([x, z], i) => { if (i > 0 && i < len - 1 && i % 4 !== 0) put(x, z, `${wood}_stairs`, { facing: front }); });
      for (const [x, z] of [[x1, z1], [x2, z2]] as V2[]) put(x, z, "potted_fern");
      const t = row(deep - 1)[Math.floor(len / 2)];
      if (t && put(t[0], t[1], `${wood}_fence`)) put(t[0], t[1], "lightning_rod", { facing: front }, 1);
      break;
    }
    case "workshop": {
      const items = ["crafting_table", "smithing_table", "stonecutter", "grindstone", "loom", "anvil", "chest", "fletching_table"];
      mid(row(0)).forEach(([x, z], i) => { const it = items[i % items.length]; put(x, z, it, /chest|stonecutter/.test(it) ? { facing: front } : /anvil|grindstone/.test(it) ? { facing: CW[front], ...(it === "grindstone" ? { face: "floor" } : {}) } : undefined); });
      if (W >= 5 && D >= 5) table(cx, cz, false);
      break;
    }
    case "corridor": break;
  }
  // 大房间（两向净宽都 ≥ 14）：上面的布置只沿墙和中央，厅中间会空出一大片。
  // 按 6 格网格在离墙 ≥ 4 的空地上补同一用途的家具组（每组 ≤ 2×2，组间留 4 格通道），中央已有主件的位置跳过
  const CLUSTER: Partial<Record<RoomUse, (x: number, z: number, i: number) => void>> = {
    arcane: (x, z, i) => { if (i % 2) { if (put(x, z, "amethyst_block")) { put(x, z, "sea_lantern", undefined, 1); put(x, z, "end_rod", { facing: "up" }, 2); } } else { table(x, z, false); put(x + 1, z, "brewing_stand"); put(x, z + 1, "bookshelf"); } },
    engine: (x, z) => { for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (put(x + dx, z + dz, "iron_block")) put(x + dx, z + dz, dx === dz ? "waxed_copper_block" : "waxed_cut_copper", undefined, 1); },
    storage: (x, z, i) => { for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (put(x + dx, z + dz, (i + dx + dz) % 3 ? "barrel" : "chest", (i + dx + dz) % 3 ? { facing: "up" } : { facing: front }) && (dx + dz + i) % 2) put(x + dx, z + dz, "barrel", { facing: "up" }, 1); },
    workshop: (x, z, i) => { table(x, z, false); put(x + 1, z, ["crafting_table", "smithing_table", "loom", "fletching_table"][i % 4]); put(x, z + 1, "chest", { facing: front }); },
    library: (x, z) => { for (const d of [0, 1]) { const [px, pz] = bz ? [x + d, z] : [x, z + d]; if (put(px, pz, "bookshelf")) put(px, pz, "bookshelf", undefined, 1); } },
    kitchen: (x, z, i) => { table(x, z, false); put(x + 1, z, i % 2 ? "barrel" : "crafting_table", i % 2 ? { facing: "up" } : undefined); },
    dining: (x, z) => table(x, z),
    shop: (x, z, i) => { put(x, z, "barrel", { facing: "up" }); put(x + 1, z, i % 2 ? "chest" : "barrel", i % 2 ? { facing: front } : { facing: "up" }); },
    study: (x, z) => table(x, z),
    living: (x, z) => { if (west) table(x, z); },
    smithy: (x, z, i) => put(x, z, i % 2 ? "anvil" : "grindstone", i % 2 ? { facing: CW[front] } : { facing: CW[front], face: "floor" }),
  };
  const cluster = CLUSTER[use];
  if (cluster && W >= 14 && D >= 14) {
    let i = 0;
    for (let x = x1 + 4; x <= x2 - 5; x += 6) for (let z = z1 + 4; z <= z2 - 5; z += 6) {
      if (Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2) continue;
      if (mask && [[0, 0], [1, 0], [0, 1], [1, 1], [-2, 0], [3, 0], [0, -2], [0, 3]].some(([dx, dz]) => !mask.has(`${x + dx},${z + dz}`) || walled.has(`${x + dx},${z + dz}`))) continue;
      cluster(x, z, i++);
    }
  }
  // 天花板吊灯：房间中央，上方是天花板时挂一盏
  const H = o.height, light = o.light === undefined || o.light === true ? "lantern" : o.light;
  if (H && light && light !== "none" && use !== "corridor") {
    const lx = cx, lz = cz, ly = y + H - 1;
    if (b.get([lx, ly + 1, lz]) !== null && b.isEmpty([lx, ly, lz]) && b.isEmpty([lx, ly - 1, lz]) && (!mask || mask.has(`${lx},${lz}`))) {
      b.set([lx, ly, lz], light, /lantern/.test(light) ? { hanging: "true" } : undefined); n++;
    }
  }
  if (o.decor !== false && use !== "corridor") {
    const d = decorate(b, { rect: [[x1, z1], [x2, z2]], y, height: o.height, use, mask: o.mask, density: o.decor ?? 0.5, theme: o.theme, light: light === "none" ? false : o.height ? (light as string) : false });
    n += d.rug + d.wall + d.corners + d.tables + d.beams + d.lights;
  }
  return n;
}

export interface StairwellOptions { from: V3; dir: Dir; to: number; width?: number; block?: string }
/** 楼梯间：从 from 朝 dir 升到 to 层（上层地面 y），并在上层楼板上开洞留出净空（3 格），洞边加栏杆 */
export function stairwell(b: Dsl, o: StairwellOptions) {
  const steps = o.to - o.from[1], W = o.width ?? 2, block = o.block ?? `${b.st.wood}_stairs`;
  if (steps <= 0) { b.issue("bad_stairwell", "stairwell.to 必须高于 from 的 y"); return null; }
  const [dx, dz] = DIR_VEC[o.dir], [rx, rz] = DIR_VEC[CW[o.dir]]; // 右手方向（与 stairs 的 width 扩展一致）
  // 清出楼梯上方的净空：每级上方 3 格（穿过上层楼板即开洞）
  for (let i = 0; i < steps; i++) for (let w = 0; w < W; w++) {
    const x = o.from[0] + dx * i + rx * w, z = o.from[2] + dz * i + rz * w, y = o.from[1] + i;
    for (let h = 1; h <= 3; h++) b.set([x, y + h, z], null);
  }
  b.stairs({ from: o.from, dir: o.dir, steps, width: W, block, railing: true });
  return { steps, top: [o.from[0] + dx * steps, o.to, o.from[2] + dz * steps] as V3 };
}
