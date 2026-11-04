// 装饰：让房间和立面「有人住」。
// decorate：房间里的软装（地毯、墙上的画/旗/挂框/壁架灯、墙角的盆栽与杂物、桌上的蜡烛花瓶、天花梁、按网格补灯）。
// adorn：外立面的生活痕迹（窗台花箱、百叶、门灯、门楣旗帜、爬藤）。
// 材料与器物按主题（跟随当前风格，可覆盖）和房间用途挑选；全部确定性（同一脚本同一结果），只往空格里放，不覆盖已有方块。
import { lightEmission } from "../core/blocks.js";
import { PAINTINGS } from "../core/paintings.js";
import { CW, DIR_VEC, OPPOSITE, parseState, type Dir } from "../core/state.js";
import type { Rect, V2, V3 } from "./builder.js";
import type { Dsl } from "./index.js";
import { keepClear, resolveUse, type RoomUse } from "./interior.js";
import { cells as shapeCells, ring as shapeRing, toShape, type Footprint } from "./shape.js";
import { woodPart } from "./style.js";

export interface Theme {
  /** 地毯 [主色, 边框色]（颜色名），null 不铺 */
  rug: [string, string] | null;
  /** 灯：吊灯 / 壁架上的灯 */
  lamp: string;
  /** 盆栽（potted_*） */
  plants: string[];
  /** 窗台花箱里的花（potted_*） */
  flowers: string[];
  /** 墙面装饰轮换：painting 画 / banner 旗 / scroll 白色挂轴 / frame 挂框（放器物）/ shelf 壁架 + 蜡烛 / pipe 竖向铜管 / crystal 晶簇 */
  art: ("painting" | "banner" | "scroll" | "frame" | "shelf" | "pipe" | "crystal")[];
  banner: string;
  /** 蜡烛方块（candle / white_candle / purple_candle …） */
  candle: string;
  /** 墙角杂物 */
  clutter: string[];
  /** 天花梁 */
  beams: boolean;
  /** 外墙爬藤：vine / glow_lichen / null */
  ivy: string | null;
}

export const THEMES: Record<string, Theme> = {
  generic: { rug: ["red", "yellow"], lamp: "lantern", plants: ["potted_fern", "potted_azalea_bush", "potted_red_tulip", "potted_oak_sapling"], flowers: ["potted_red_tulip", "potted_poppy", "potted_dandelion", "potted_cornflower"],
    art: ["painting", "frame", "shelf"], banner: "red", candle: "candle", clutter: ["barrel", "chest", "decorated_pot"], beams: true, ivy: "vine" },
  medieval: { rug: ["brown", "red"], lamp: "lantern", plants: ["potted_fern", "potted_spruce_sapling", "potted_red_tulip"], flowers: ["potted_poppy", "potted_cornflower", "potted_oxeye_daisy", "potted_dandelion"],
    art: ["banner", "painting", "shelf", "frame"], banner: "red", candle: "candle", clutter: ["barrel", "hay_block", "chest", "decorated_pot"], beams: true, ivy: "vine" },
  japanese: { rug: null, lamp: "lantern", plants: ["potted_azalea_bush", "potted_bamboo", "potted_cherry_sapling", "potted_fern"], flowers: ["potted_azalea_bush", "potted_white_tulip", "potted_pink_tulip"],
    art: ["scroll", "frame"], banner: "white", candle: "candle", clutter: ["barrel", "decorated_pot"], beams: true, ivy: null },
  chinese: { rug: ["red", "yellow"], lamp: "lantern", plants: ["potted_bamboo", "potted_azalea_bush", "potted_flowering_azalea_bush"], flowers: ["potted_flowering_azalea_bush", "potted_red_tulip", "potted_orange_tulip"],
    art: ["scroll", "banner", "frame"], banner: "red", candle: "red_candle", clutter: ["decorated_pot", "barrel", "chest"], beams: false, ivy: null },
  gothic: { rug: ["red", "black"], lamp: "lantern", plants: ["potted_fern", "potted_wither_rose", "potted_dead_bush"], flowers: ["potted_wither_rose", "potted_allium", "potted_lily_of_the_valley"],
    art: ["banner", "shelf", "painting"], banner: "black", candle: "white_candle", clutter: ["chest", "decorated_pot", "skeleton_skull"], beams: false, ivy: "vine" },
  steampunk: { rug: ["brown", "orange"], lamp: "lantern", plants: ["potted_fern", "potted_dead_bush"], flowers: ["potted_orange_tulip", "potted_dandelion"],
    art: ["frame", "pipe", "painting", "shelf"], banner: "brown", candle: "candle", clutter: ["barrel", "chest", "cauldron"], beams: true, ivy: null },
  fantasy: { rug: ["purple", "light_blue"], lamp: "lantern", plants: ["potted_allium", "potted_blue_orchid", "potted_flowering_azalea_bush", "potted_crimson_fungus"], flowers: ["potted_allium", "potted_blue_orchid", "potted_cornflower"],
    art: ["banner", "crystal", "frame", "shelf"], banner: "purple", candle: "purple_candle", clutter: ["decorated_pot", "chest", "amethyst_cluster"], beams: false, ivy: "glow_lichen" },
};

/** 挂框里放的器物（按用途） */
const FRAME_ITEMS: Partial<Record<RoomUse, string[]>> = {
  kitchen: ["bread", "apple", "cooked_salmon", "pumpkin_pie"], dining: ["cake", "bread", "apple"], tavern: ["honey_bottle", "glass_bottle", "cooked_porkchop"],
  library: ["writable_book", "map", "feather"], study: ["writable_book", "map", "feather"], helm: ["map", "compass", "clock", "spyglass"], engine: ["clock", "compass", "iron_ingot"],
  cabin: ["map", "spyglass", "clock"], arcane: ["ender_eye", "amethyst_shard", "experience_bottle"], smithy: ["iron_sword", "iron_pickaxe", "shield"], workshop: ["shears", "iron_axe", "bow"],
  shop: ["emerald", "gold_ingot"], observation: ["spyglass", "map"], bunks: ["compass", "clock"], throne: ["golden_sword", "shield"],
};
/** 墙角放什么（potted = 主题盆栽，candle = 主题蜡烛，clutter = 主题杂物） */
const CORNER: Partial<Record<RoomUse, string[]>> = {
  kitchen: ["barrel", "composter", "cauldron"], dining: ["potted", "potted"], storage: ["barrel", "hay_block", "chest", "decorated_pot"], bedroom: ["potted", "chest"],
  bunks: ["chest", "barrel"], tavern: ["barrel", "potted"], library: ["potted", "candle"], study: ["potted", "candle"], arcane: ["amethyst_cluster", "brewing_stand", "candle"],
  engine: ["barrel", "coal_block", "cauldron"], workshop: ["barrel", "chest"], smithy: ["coal_block", "barrel"], helm: ["barrel", "potted"], observation: ["potted", "potted"],
  worship: ["candle", "potted"], chapel: ["candle", "potted"], throne: ["potted", "candle"], cabin: ["potted", "chest"], living: ["potted", "clutter"], shop: ["barrel", "chest"],
};
const RUG_USES = new Set<RoomUse>(["living", "bedroom", "dining", "library", "study", "cabin", "throne", "tavern", "observation", "shop"]);
/** 不铺装饰的用途（走廊只补灯） */
const BARE = new Set<RoomUse>(["corridor"]);

export function themeOf(b: Dsl, t?: string | Partial<Theme>): Theme {
  const base = THEMES[b.st.name] ?? (b.st.furniture === "east" ? THEMES.japanese : THEMES.generic);
  if (!t) return base;
  if (typeof t === "string") {
    if (!THEMES[t]) throw new Error(`未知装饰主题 "${t}"，可选: ${Object.keys(THEMES).join(" / ")}（也可传对象覆盖字段）`);
    return THEMES[t];
  }
  return { ...base, ...t };
}

const norm = (r: Rect): Rect => [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];
const DIRS: Dir[] = ["north", "east", "south", "west"];
/** 能挂东西的墙面（整块，不是玻璃、门、栅栏、灯这类） */
const HANG = (s: string | null) => !!s && !/glass|_pane|_door|_trapdoor|_fence|_carpet|lantern|torch|banner|chain|iron_bars|_slab|_stairs|_wall$|leaves|lightning_rod|end_rod/.test(s);
/** 原版 2D 朝向字节（画）与 3D 朝向字节（物品展示框） */
const FACING2: Record<Dir, number> = { south: 0, west: 1, north: 2, east: 3 };
const FACING3: Record<Dir, number> = { north: 2, south: 3, west: 4, east: 5 };
const YAW: Record<Dir, number> = { south: 0, west: 90, north: 180, east: 270 };

export interface DecorateOptions {
  /** 房间可用室内（不含墙） */
  rect: Rect; y: number;
  /** 层高（到天花板的格数），默认 4 */
  height?: number;
  /** 用途（决定挂框器物、墙角杂物、要不要地毯） */
  use?: string;
  /** 主题：预设名或覆盖字段；默认跟随当前风格 */
  theme?: string | Partial<Theme>;
  /** 密度 0–1（默认 0.6）：墙饰间距、墙角与桌面点缀的概率 */
  density?: number;
  /** 只在这些格里放（不规则平面） */
  mask?: V2[];
  /** 补灯：true（默认，按网格补到没有黑格）/ false / 灯的方块名 */
  light?: boolean | string;
  rug?: boolean; beams?: boolean; wall?: boolean; corners?: boolean; tables?: boolean;
  seed?: number;
}

/** 房间软装：地毯、墙饰、墙角、桌面、天花梁、补灯。返回各类放了多少 */
export function decorate(b: Dsl, o: DecorateOptions) {
  const [[x1, z1], [x2, z2]] = norm(o.rect), y = o.y, H = Math.max(2, o.height ?? 4), dens = Math.max(0, Math.min(1, o.density ?? 0.6));
  const th = themeOf(b, o.theme), use = o.use ? resolveUse(o.use) : undefined, seed = o.seed ?? 0;
  const wood = b.st.wood, mask = o.mask?.length ? new Set(o.mask.map(([x, z]) => `${x},${z}`)) : null;
  const inRoom = (x: number, z: number) => x >= x1 && x <= x2 && z >= z1 && z <= z2 && (!mask || mask.has(`${x},${z}`));
  const rnd = (x: number, z: number, salt: number) => b.rand(x * 7 + salt, y + seed * 31, z * 13 + salt);
  const pick = <T,>(arr: T[], x: number, z: number, salt: number) => arr[Math.floor(rnd(x, z, salt) * arr.length) % arr.length];
  const out = { rug: 0, wall: 0, corners: 0, tables: 0, beams: 0, lights: 0 };
  const taken = new Set<string>(); // 实体（画、挂框）占的格：isEmpty 看不到实体
  const empty = (p: V3) => b.isEmpty(p) && !taken.has(p.join(","));
  // 楼梯井：地面以上还有台阶 / 梯子的列，天花梁和吊灯会挡住上楼人的头，不放
  const stairCol = (x: number, z: number) => { for (let yy = y + 1; yy < y + H; yy++) { const s = b.get([x, yy, z]); if (s && /_stairs$|^ladder$|scaffolding/.test(parseState(s).name)) return true; } return false; };
  const floorAt = (x: number, z: number) => b.get([x, y - 1, z]) !== null;
  const bare = use !== undefined && BARE.has(use);

  // 地毯：房间中部（离墙 1 格，大房间 2 格），外圈边框色。
  // 大厅里一整块铺满会在平面图上读成一圈边框线：每向超过 11 格就切成几块，块间留 2 格地板
  if (!bare && th.rug && (o.rug ?? (use ? RUG_USES.has(use) : false)) && Math.min(x2 - x1, z2 - z1) >= 4) {
    const m = Math.min(x2 - x1, z2 - z1) >= 8 ? 2 : 1;
    const split = (a: number, c: number): [number, number][] => {
      const total = c - a + 3, n = Math.ceil(total / 13), slot = total / n;
      return Array.from({ length: n }, (_, i) => [a + Math.round(i * slot), a + Math.round((i + 1) * slot) - 3] as [number, number]);
    };
    for (const [ax, bx] of split(x1 + m, x2 - m)) for (const [az, bz] of split(z1 + m, z2 - m)) {
      if (bx - ax < 2 || bz - az < 2) continue;
      for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
        if (!inRoom(x, z) || !floorAt(x, z) || !empty([x, y, z])) continue;
        const edge = x === ax || x === bx || z === az || z === bz;
        b.set([x, y, z], `${edge ? th.rug[1] : th.rug[0]}_carpet`); out.rug++;
      }
    }
  }
  // 墙面：每条墙线上每隔 gap 格挂一件（主题轮换），离墙角、门洞各留一格
  const hy = y + (H >= 4 ? 2 : 1), gap = dens >= 0.75 ? 3 : dens >= 0.4 ? 4 : 6;
  if (!bare && o.wall !== false) {
    const lines = new Map<string, { x: number; z: number; d: Dir }[]>();
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      if (!inRoom(x, z) || !floorAt(x, z)) continue;
      for (const d of DIRS) {
        const [dx, dz] = DIR_VEC[d], wx = x + dx, wz = z + dz;
        if (inRoom(wx, wz) && !HANG(b.get([wx, y + 1, wz]))) continue;
        if (!HANG(b.get([wx, hy, wz])) || !HANG(b.get([wx, y + 1, wz]))) continue;
        const k = `${d}:${dx ? x : z}`;
        (lines.get(k) ?? lines.set(k, []).get(k)!).push({ x, z, d });
      }
    }
    let i = 0;
    for (const line of lines.values()) {
      line.sort((p, q) => p.x - q.x || p.z - q.z);
      for (let j = 1; j < line.length - 1; j += gap) {
        const { x, z, d } = line[j];
        if (keepClear(b, x, y, z) || keepClear(b, x, hy, z)) continue;
        const kind = th.art[(i + Math.floor(rnd(x, z, 3) * 2)) % th.art.length], face = OPPOSITE[d];
        if (wallItem(kind, x, z, d, face, line[j + 1])) { out.wall++; i++; }
      }
    }
  }
  function wallItem(kind: Theme["art"][number], x: number, z: number, d: Dir, face: Dir, next?: { x: number; z: number; d: Dir }): boolean {
    const P: V3 = [x, hy, z];
    if (!empty(P)) return false;
    switch (kind) {
      case "painting": {
        // 两格宽的画需要下一格同一面墙也空着
        const wide = !!next && next.d === d && Math.abs(next.x - x) + Math.abs(next.z - z) === 1 && empty([next.x, hy, next.z]);
        const tall = H >= 5 && empty([x, hy + 1, z]) && (!wide || empty([next!.x, hy + 1, next!.z]));
        const fits = Object.entries(PAINTINGS).filter(([, [w, h]]) => w <= (wide ? 2 : 1) && h <= (tall ? 2 : 1) && w * h >= (wide && tall ? 2 : 1));
        const [variant, [w, h]] = pick(fits, x, z, 5);
        // 宽画从锚点向画面的右手边展开（朝南的画向东、朝西的向南、朝北的向西、朝东的向北）：朝北 / 朝东时锚点取下一格
        const [px, pz] = w > 1 && (face === "north" || face === "east") ? [next!.x, next!.z] : [x, z];
        const wp = b.toWorld(px, hy, pz), wf = b.worldProps({ facing: face }).facing as Dir;
        b.entity("painting", [px + 0.5, hy, pz + 0.5], { yaw: YAW[face], nbt: { type: "compound", value: {
          variant: { type: "string", value: `minecraft:${variant}` }, facing: { type: "byte", value: FACING2[wf] },
          TileX: { type: "int", value: wp[0] }, TileY: { type: "int", value: wp[1] }, TileZ: { type: "int", value: wp[2] } } } });
        for (let a = 0; a < w; a++) for (let c = 0; c < h; c++) taken.add([a && next ? next.x : x, hy + c, a && next ? next.z : z].join(","));
        return true;
      }
      case "frame": {
        const items = (use && FRAME_ITEMS[use]) ?? ["map", "clock", "compass"], item = pick(items, x, z, 7);
        const wf = b.worldProps({ facing: face }).facing as Dir;
        b.entity("item_frame", [x + 0.5, hy, z + 0.5], { yaw: YAW[face], nbt: { type: "compound", value: {
          Facing: { type: "byte", value: FACING3[wf] }, Item: { type: "compound", value: { id: { type: "string", value: `minecraft:${item}` }, count: { type: "int", value: 1 } } } } } });
        taken.add(P.join(","));
        return true;
      }
      case "banner": case "scroll": {
        if (!empty([x, hy + 1, z]) || hy + 1 >= y + H) return false;
        b.set([x, hy + 1, z], `${kind === "scroll" ? "white" : th.banner}_wall_banner`, { facing: face });
        return true;
      }
      case "shelf": {
        // 壁架：墙上一块上半台阶，上面一盏灯或几支蜡烛
        const S: V3 = [x, hy - 1, z];
        if (!empty(S) || hy - 1 <= y) return false;
        b.set(S, woodPart(wood, "slab"), { type: "top" });
        const lamp = rnd(x, z, 11) < 0.4;
        b.set(P, lamp ? th.lamp : th.candle, lamp ? { hanging: "false" } : { candles: String(1 + Math.floor(rnd(x, z, 13) * 3)), lit: "true" });
        return true;
      }
      case "pipe": {
        for (let yy = y; yy < y + H; yy++) if (!empty([x, yy, z])) return false;
        for (let yy = y; yy < y + H; yy++) b.set([x, yy, z], yy === hy ? "waxed_copper_block" : "lightning_rod", yy === hy ? undefined : { facing: "up" });
        return true;
      }
      case "crystal": {
        b.set(P, "amethyst_cluster", { facing: face });
        return true;
      }
    }
    return false;
  }
  // 墙角：两面墙夹着的空格
  if (!bare && o.corners !== false) {
    const props = (use && CORNER[use]) ?? ["potted", "clutter"];
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      if (!inRoom(x, z) || !floorAt(x, z) || !empty([x, y, z]) || !empty([x, y + 1, z]) || keepClear(b, x, y, z)) continue;
      const walls = DIRS.filter(d => { const [dx, dz] = DIR_VEC[d]; return !inRoom(x + dx, z + dz) || !b.isEmpty([x + dx, y + 1, z + dz]) && HANG(b.get([x + dx, y + 1, z + dz])); });
      const corner = walls.some(d => walls.includes(CW[d]));
      if (!corner || rnd(x, z, 17) > 0.35 + 0.55 * dens) continue;
      const it = pick(props, x, z, 19), away = OPPOSITE[walls[0]];
      const block = it === "potted" ? pick(th.plants, x, z, 23) : it === "candle" ? th.candle : it === "clutter" ? pick(th.clutter, x, z, 29) : it;
      const name = parseState(block).name;
      const props2: Record<string, string> | undefined = /candle$/.test(name) ? { candles: String(2 + Math.floor(rnd(x, z, 31) * 3)), lit: "true" }
        : name === "barrel" ? { facing: "up" } : /chest$/.test(name) ? { facing: away } : name === "amethyst_cluster" ? { facing: "up" } : name === "skeleton_skull" ? { rotation: String(Math.floor(rnd(x, z, 37) * 16)) } : undefined;
      b.set([x, y, z], block, props2); out.corners++;
      // 木桶有时叠两层，上面再放一个小物件
      if (name === "barrel" && rnd(x, z, 41) < 0.5 && empty([x, y + 2, z])) { b.set([x, y + 1, z], "barrel", { facing: "up" }); if (rnd(x, z, 43) < 0.5) b.set([x, y + 2, z], th.candle, { candles: "1", lit: "true" }); }
      else if (/hay_block|chest|barrel|decorated_pot/.test(name) && rnd(x, z, 47) < 0.4) b.set([x, y + 1, z], pick(th.plants, x, z, 53));
    }
  }
  // 桌面：栅栏桌腿上的压力板 / 地毯桌面，隔一张换成蜡烛或花瓶
  if (!bare && o.tables !== false) {
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      const leg = b.get([x, y, z]), top = b.get([x, y + 1, z]);
      if (!inRoom(x, z) || !leg || !top || !/_fence$/.test(parseState(leg).name) || !/_pressure_plate$|_carpet$/.test(parseState(top).name)) continue;
      if ((x + z) % 2 || rnd(x, z, 59) > 0.4 + 0.5 * dens) continue;
      const flower = rnd(x, z, 61) < 0.35;
      b.set([x, y + 1, z], flower ? pick(th.flowers, x, z, 67) : th.candle, flower ? undefined : { candles: String(1 + Math.floor(rnd(x, z, 71) * 3)), lit: "true" });
      out.tables++;
    }
  }
  // 天花梁：沿短向横跨，每 3 格一道（层高 ≥ 4，梁下净高仍 ≥ 3）
  if (!bare && (o.beams ?? th.beams) && H >= 4) {
    const alongX = x2 - x1 >= z2 - z1, by = y + H - 1, beam = b.st.beam, axis = alongX ? "z" : "x";
    for (let t = (alongX ? x1 : z1) + 1; t < (alongX ? x2 : z2); t += 3) {
      for (let s = alongX ? z1 : x1; s <= (alongX ? z2 : x2); s++) {
        const [x, z] = alongX ? [t, s] : [s, t];
        if (!inRoom(x, z) || !empty([x, by, z]) || b.isEmpty([x, by + 1, z]) || stairCol(x, z)) continue;
        b.set([x, by, z], beam, /_log$|_stem$|_wood$|^stripped_/.test(beam) ? { axis } : undefined); out.beams++;
      }
    }
  }
  // 补灯：网格间距 6，离已有光源（≥10 级）5 格以内的点跳过；有天花板就吊（链 + 灯），否则不放
  if (o.light !== false) {
    const lamp = typeof o.light === "string" ? o.light : th.lamp, sources: V2[] = [];
    for (let x = x1 - 1; x <= x2 + 1; x++) for (let z = z1 - 1; z <= z2 + 1; z++) for (let yy = y; yy < y + H; yy++) {
      const s = b.get([x, yy, z]);
      if (s) { const st = parseState(s); if (lightEmission(st.name, st.props) >= 10) sources.push([x, z]); }
    }
    const S = 6, ox = x1 + Math.min(2, Math.floor((x2 - x1) / 2)), oz = z1 + Math.min(2, Math.floor((z2 - z1) / 2));
    for (let gx = ox; gx <= x2; gx += S) for (let gz = oz; gz <= z2; gz += S) {
      if (sources.some(([sx, sz]) => Math.abs(sx - gx) + Math.abs(sz - gz) <= 5)) continue;
      // 在网格点附近找一列：往上找真正的天花（坡屋顶、拱顶下没有平天花时，屋面底就是天花），其下到灯的位置都空着
      const ly = y + Math.min(3, H - 1);
      const ceil = (x: number, z: number) => { for (let yy = ly; yy <= y + H + 12; yy++) if (!b.isEmpty([x, yy, z])) return yy; return null; };
      // 不规则平面里，船底 / 弧墙往里收的地方是抬高的一级「台」（不在 mask 里，但人能站上去），也要照到
      const raised = (x: number, z: number) => { if (x < x1 || x > x2 || z < z1 || z > z2) return false; for (let sy = y + 1; sy <= ly - 2; sy++) if (!b.isEmpty([x, sy - 1, z]) && b.isEmpty([x, sy, z]) && b.isEmpty([x, sy + 1, z])) return true; return false; };
      const spot = ([[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]] as V2[]).map(([dx, dz]) => [gx + dx, gz + dz] as V2).find(([x, z]) => {
        if (!(inRoom(x, z) || raised(x, z)) || H < 3 || stairCol(x, z)) return false;
        const c = ceil(x, z);
        if (c === null || c <= ly) return false;
        for (let yy = ly; yy < c; yy++) if (!empty([x, yy, z])) return false;
        return true;
      });
      if (!spot) continue;
      const [x, z] = spot, top = ceil(x, z)!;
      for (let yy = ly + 1; yy < top; yy++) b.set([x, yy, z], "chain", { axis: "y" });
      b.set([x, ly, z], lamp, /lantern/.test(lamp) ? { hanging: "true" } : undefined);
      sources.push(spot); out.lights++;
    }
  }
  return out;
}

export interface AdornOptions {
  /** 建筑外墙轮廓（矩形或多边形 footprint，墙在轮廓那一圈格上） */
  rect?: Rect; fp?: Footprint;
  /** 外墙的竖向范围（地面层到檐下） */
  y0: number; y1: number;
  items?: ("window_boxes" | "shutters" | "lamps" | "banners" | "ivy")[];
  theme?: string | Partial<Theme>;
  density?: number; seed?: number;
}
/** 外立面点缀：窗台花箱、百叶、门灯、门楣旗帜、爬藤。返回各类数量 */
export function adorn(b: Dsl, o: AdornOptions) {
  const th = themeOf(b, o.theme), dens = Math.max(0, Math.min(1, o.density ?? 0.6)), seed = o.seed ?? 0, wood = b.st.wood;
  const items = new Set(o.items ?? ["window_boxes", "shutters", "lamps", "banners", ...(th.ivy ? ["ivy" as const] : [])]);
  if (!o.rect && !o.fp) { b.issue("bad_adorn", "adorn 需要 rect 或 fp"); return null; }
  const s = toShape(o.fp ?? norm(o.rect!)), cs = shapeCells(s), inside = new Set(cs.map(([x, z]) => `${x},${z}`)), rc = shapeRing(s, cs);
  const rnd = (x: number, yy: number, z: number, salt: number) => b.rand(x * 5 + salt, yy + seed * 17, z * 11 + salt);
  const out = { window_boxes: 0, shutters: 0, lamps: 0, banners: 0, ivy: 0 };
  const isGlass = (p: V3) => { const v = b.get(p); return !!v && /glass/.test(v); };
  const isDoorLow = (p: V3) => { const v = b.get(p); return !!v && /_door\b/.test(v) && parseState(v).props.half !== "upper"; };
  // 三遍：先门（灯、旗帜优先占位），再窗，最后爬藤
  for (const phase of ["door", "window", "ivy"] as const) for (const [x, z] of rc) for (const n of DIRS) {
    const [dx, dz] = DIR_VEC[n], ox = x + dx, oz = z + dz;
    if (inside.has(`${ox},${oz}`)) continue;
    const t = DIR_VEC[CW[n]];
    if (phase !== "ivy") for (let yy = o.y0; yy <= o.y1; yy++) {
      const W: V3 = [x, yy, z], O: V3 = [ox, yy, oz];
      // 窗：窗洞最下一格（下面是墙）
      if (phase === "window" && isGlass(W) && !isGlass([x, yy - 1, z]) && HANG(b.get([x, yy - 1, z]))) {
        if (items.has("window_boxes") && b.isEmpty([ox, yy - 1, oz]) && b.isEmpty(O) && rnd(x, yy, z, 1) < 0.5 + 0.5 * dens) {
          b.set([ox, yy - 1, oz], woodPart(wood, "slab"), { type: "top" });
          b.set(O, th.flowers[Math.floor(rnd(x, yy, z, 3) * th.flowers.length) % th.flowers.length]); out.window_boxes++;
        }
        if (items.has("shutters")) for (const sgn of [1, -1]) {
          const sx = x + t[0] * sgn, sz = z + t[1] * sgn;
          if (isGlass([sx, yy, sz]) || !HANG(b.get([sx, yy, sz]))) continue;
          // 窗两侧的墙外贴一扇打开的活板门（facing 朝外时门板贴在背后的墙上），高度随窗
          for (let k = 0; isGlass([x, yy + k, z]) && k < 4; k++) {
            const P: V3 = [sx + dx, yy + k, sz + dz];
            if (!b.isEmpty(P)) break;
            b.set(P, woodPart(wood, "trapdoor"), { open: "true", facing: n, half: "bottom" }); out.shutters++;
          }
        }
      }
      // 门：两侧挂灯（栅栏挑出 + 吊灯），门楣上方挂旗
      if (phase === "door" && isDoorLow(W) && b.isEmpty(O)) {
        if (items.has("lamps")) for (const sgn of [1, -1]) {
          const sx = x + t[0] * sgn, sz = z + t[1] * sgn, F: V3 = [sx + dx, yy + 2, sz + dz], L: V3 = [sx + dx, yy + 1, sz + dz];
          if (isDoorLow([sx, yy, sz]) || !HANG(b.get([sx, yy + 2, sz])) || !b.isEmpty(F) || !b.isEmpty(L)) continue;
          b.set(F, woodPart(wood, "fence")); b.set(L, th.lamp, { hanging: "true" }); out.lamps++;
        }
        const B: V3 = [ox, yy + 3, oz];
        if (items.has("banners") && HANG(b.get([x, yy + 2, z])) && HANG(b.get([x, yy + 3, z])) && b.isEmpty(B) && b.isEmpty([ox, yy + 2, oz])) {
          b.set(B, `${th.banner}_wall_banner`, { facing: n }); out.banners++;
        }
      }
    }
    // 爬藤：成簇（噪声）从墙脚往上爬，遇到窗、门或挑出物停
    if (phase === "ivy" && items.has("ivy") && th.ivy && b.noise(x, z, 6, 91 + seed) > 1 - 0.45 * dens) {
      const face = OPPOSITE[n], top = o.y0 + Math.floor((o.y1 - o.y0 + 1) * (0.35 + 0.6 * rnd(x, 0, z, 7)));
      for (let yy = o.y0; yy <= top; yy++) {
        const O: V3 = [ox, yy, oz];
        if (!b.isEmpty(O) || !HANG(b.get([x, yy, z]))) break;
        b.set(O, th.ivy, { [face]: "true" }); out.ivy++;
      }
    }
  }
  return out;
}
