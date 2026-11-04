// 室内检查：
// 1. 可达性：从房间之外的可行走格出发泛洪（门、门洞可过，台阶可上下 1 格），检查 floorplan 登记的每个房间能否走进去，
//    以及走进去之后家具有没有把房间隔成走不到的几块。
// 2. 质量：照度（方块光按原版规则传播，0 级的格夜里会刷怪）、窗、陈设密度、能否看出用途（每种用途的标志性陈设）、
//    尺度（过窄、过矮）。
// 3. 分区：房间重叠、厨房与餐厅不相邻、卧室紧挨机器房等（提示，不是硬错误）。
import { blockInfo, isOpaqueCube, lightEmission } from "../core/blocks.js";
import { parseState } from "../core/state.js";
import { key, unkey } from "../core/world.js";
import type { Builder } from "../dsl/builder.js";
import { resolveUse, type RoomUse } from "../dsl/interior.js";

type R2 = [[number, number], [number, number]];
export interface RoomReport {
  name: string; use: string; y: number; height: number; rect: R2;
  /** 地面格数（rect 内脚下有方块、不被整墙占据的格） */
  area: number;
  /** 可站立的空格、其中从外面走得到的 */
  walkable: number; reached: number; reachable: boolean;
  /** 陈设：房间空间内的非墙方块数、种类（方块名去掉材质前缀） */
  items: number; kinds: number;
  /** 照度：可站立格中方块光最低值、0 级格数、<8 级格数，最暗格坐标 */
  light: { min: number; dark: number; dim: number; darkest?: [number, number, number] };
  /** 外围墙上的玻璃格数（窗） */
  windows: number;
  /** 这种用途应有但没找到的陈设 */
  missing: string[];
}
export interface InteriorReport { rooms: RoomReport[]; unreachable: string[]; zoning: string[] }

/** 各用途的标志性陈设（看不到就认不出房间用途）；windows 为至少需要的窗格数 */
const EVIDENCE: Partial<Record<RoomUse, { need: [string, RegExp][]; windows?: number; beds?: number }>> = {
  worship: { need: [["祭坛 / 供台", /gold_block|candle|lectern|bell|chiseled_|altar|enchanting_table/]] },
  chapel: { need: [["祭坛", /gold_block|candle|lectern|chiseled_/], ["长椅", /_stairs$/]] },
  living: { need: [["座席 / 桌 / 地毯", /_carpet$|_stairs$|_fence$|_trapdoor$/]] },
  bedroom: { need: [["床", /_bed$/]] },
  kitchen: { need: [["灶", /furnace|smoker|campfire/], ["储物 / 水", /barrel|chest|cauldron/]] },
  dining: { need: [["餐桌", /_fence$|_slab$|_pressure_plate$/], ["座椅", /_stairs$/]] },
  tavern: { need: [["酒桶", /barrel/], ["座椅", /_stairs$/]] },
  storage: { need: [["箱 / 桶", /chest|barrel|decorated_pot|hay_block/]] },
  shop: { need: [["柜台", /_slab$|_trapdoor$/], ["货架", /barrel|chest|bookshelf/]] },
  study: { need: [["书架 / 讲台", /bookshelf|lectern/]] },
  library: { need: [["书架", /bookshelf/]] },
  throne: { need: [["王座", /_stairs$|gold_block/]] },
  smithy: { need: [["铁砧 / 高炉", /anvil|blast_furnace|smithing_table|grindstone/]] },
  helm: { need: [["操纵台", /lever|observer|cartography_table|lectern|_trapdoor$|bell/]], windows: 3 },
  engine: { need: [["锅炉 / 机器", /furnace|piston|observer|copper|iron_block/]] },
  cabin: { need: [["床", /_bed$/]] },
  bunks: { need: [["床铺", /_bed$/]], beds: 2 },
  arcane: { need: [["魔法器物", /enchanting_table|amethyst|brewing_stand|end_rod|respawn_anchor|beacon|lodestone/]] },
  observation: { need: [["座位", /_stairs$|_slab$/]], windows: 4 },
  workshop: { need: [["工作台", /crafting_table|stonecutter|loom|smithing_table|fletching_table|cartography_table|anvil|grindstone/]] },
};
/** 去掉颜色、木材前缀后算「种类」（red_bed 与 white_bed 是同一种陈设） */
const MATERIAL_PREFIX = /^(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black|oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped|pale_oak|stripped|waxed|polished|smooth|cut)_/;
const SLEEP = new Set(["bedroom", "bunks", "cabin"]), NOISY = new Set(["engine", "smithy", "workshop"]);

export function interior(b: Builder): InteriorReport | undefined {
  const rooms = b.meta.rooms;
  if (!rooms.length) return undefined;
  const w = b.world;
  // 每个调色板条目的性质只算一次（大建筑里 get/parse 是热路径）
  const pal = new Map<number, { pass: boolean; opaque: boolean; emit: number; name: string; glass: boolean; carpet: boolean }>();
  const info = (id: number | undefined) => {
    if (id === undefined) return undefined;
    let p = pal.get(id);
    if (!p) {
      const st = parseState(w.palette[id]), sh = blockInfo(st.name).shape;
      p = { pass: sh === "door" || sh === "carpet" || sh === "cross" || sh === "torch" || (sh === "trapdoor" && st.props.open === "true"),
        opaque: isOpaqueCube(st.name, st.props), emit: lightEmission(st.name, st.props), name: st.name,
        glass: /glass/.test(st.name), carpet: sh === "carpet" };
      pal.set(id, p);
    }
    return p;
  };
  const passable = (x: number, y: number, z: number) => { const p = info(w.getId(x, y, z)); return !p || p.pass; };
  const pad = 4;
  const x0 = Math.min(...rooms.map(r => r.rect[0][0])) - pad, x1 = Math.max(...rooms.map(r => r.rect[1][0])) + pad;
  const z0 = Math.min(...rooms.map(r => r.rect[0][1])) - pad, z1 = Math.max(...rooms.map(r => r.rect[1][1])) + pad;
  const y0 = Math.min(...rooms.map(r => r.y)) - 3, y1 = Math.max(...rooms.map(r => r.y + r.height)) + 1;
  // 房间按层算：楼上甲板/露台不因为正下方有房间就不算「房间之外」。预先登记房间占据的格（几百间房时逐个比较太慢）
  const roomCells = new Set<number>();
  for (const r of rooms) for (let x = r.rect[0][0]; x <= r.rect[1][0]; x++) for (let z = r.rect[0][1]; z <= r.rect[1][1]; z++)
    for (let y = r.y - 1; y < r.y + Math.max(2, r.height); y++) roomCells.add(key(x, y, z));
  const walk = (x: number, y: number, z: number) => {
    const below = info(w.getId(x, y - 1, z));
    return passable(x, y, z) && passable(x, y + 1, z) && !!below && !below.pass;
  };
  // 起点：房间范围之外的所有可行走格（回廊、平台、庭院、外面的地面）
  const seen = new Set<number>(), queue: [number, number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) if (!roomCells.has(key(x, y, z)) && walk(x, y, z)) { seen.add(key(x, y, z)); queue.push([x, y, z]); }
  }
  for (let i = 0; i < queue.length; i++) {
    const [x, y, z] = queue[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      for (const dy of [0, 1, -1]) {
        const ny = y + dy;
        if (ny < y0 || ny > y1) continue;
        // 上一格需要头顶净空，下一格需要目标格上方可过
        if (dy === 1 && !passable(x, y + 2, z)) continue;
        if (dy === -1 && !passable(nx, ny + 2, nz)) continue;
        const k = key(nx, ny, nz);
        if (seen.has(k) || !walk(nx, ny, nz)) continue;
        seen.add(k); queue.push([nx, ny, nz]);
      }
    }
  }
  const light = lightField(b, info, [x0 - 12, y0 - 4, z0 - 12], [x1 + 12, y1 + 4, z1 + 12]);
  const out: RoomReport[] = rooms.map(r => {
    let walkable = 0, reached = 0, area = 0, items = 0, windows = 0, dark = 0, dim = 0, min = 15;
    let darkest: [number, number, number] | undefined;
    const kinds = new Set<string>(), names: string[] = [];
    const [[ax, az], [bx, bz]] = r.rect, H = Math.max(2, r.height);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
      // 整墙格（隔墙、外壳：从地面到天花都是不透明整块）不算房间地面；两层高的木桶、书架不是墙
      let wall = true;
      for (let y = r.y; y < r.y + H && wall; y++) if (!info(w.getId(x, y, z))?.opaque) wall = false;
      if (wall) continue;
      if (info(w.getId(x, r.y - 1, z))) area++;
      for (let y = r.y; y < r.y + H; y++) {
        const p = info(w.getId(x, y, z));
        if (!p) continue;
        // 陈设只数人够得着的高度（地面上 3 格内）：天花梁、吊灯链不让空房间显得"满"
        if (y < r.y + 3) items++;
        names.push(p.name);
        kinds.add(p.name.replace(MATERIAL_PREFIX, ""));
      }
      for (let y = r.y - 1; y <= r.y + 1; y++) {
        if (!walk(x, y, z)) continue;
        walkable++;
        if (seen.has(key(x, y, z))) reached++;
        const l = light.at(x, y, z);
        if (l < min) { min = l; darkest = [x, y, z]; }
        if (l === 0) dark++;
        if (l < 8) dim++;
      }
    }
    // 窗：房间外扩 2 格的一圈墙里的玻璃（船壳、圆塔的墙不一定正好贴着 rect）
    for (let x = ax - 2; x <= bx + 2; x++) for (let z = az - 2; z <= bz + 2; z++) {
      if (x >= ax && x <= bx && z >= az && z <= bz) continue;
      for (let y = r.y; y < r.y + H; y++) if (info(w.getId(x, y, z))?.glass) windows++;
    }
    const use = resolveUse(r.use), ev = use ? EVIDENCE[use] : undefined, missing: string[] = [];
    if (ev) {
      for (const [label, re] of ev.need) if (!names.some(n => re.test(n))) missing.push(label);
      if (ev.beds && names.filter(n => /_bed$/.test(n)).length < ev.beds * 2) missing.push(`至少 ${ev.beds} 张床`);
      if (ev.windows && windows < ev.windows) missing.push(`窗（至少 ${ev.windows} 格玻璃，现有 ${windows}）`);
    }
    return { name: r.name, use: r.use, y: r.y, height: r.height, rect: r.rect, area, walkable, reached, reachable: reached > 0, items, kinds: kinds.size,
      light: { min: walkable ? min : 0, dark, dim, ...(darkest && dark ? { darkest } : {}) }, windows, missing };
  });
  return { rooms: out, unreachable: out.filter(r => !r.reachable).map(r => r.name), zoning: zoning(out) };
}

/** 方块光场：从区域内所有光源按原版规则（每格 -1，不透明整块挡光）泛洪 */
function lightField(b: Builder, info: (id: number | undefined) => { opaque: boolean; emit: number } | undefined, lo: [number, number, number], hi: [number, number, number]) {
  const [X, Y, Z] = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const idx = (x: number, y: number, z: number) => ((x - lo[0]) * Y + (y - lo[1])) * Z + (z - lo[2]);
  const inside = (x: number, y: number, z: number) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2];
  const L = new Uint8Array(X * Y * Z), q: number[] = [];
  for (const [k, id] of b.world.blocks) {
    const e = info(id)?.emit ?? 0;
    if (!e) continue;
    const [x, y, z] = unkey(k);
    if (!inside(x, y, z)) continue;
    const i = idx(x, y, z);
    if (L[i] < e) { L[i] = e; q.push(x, y, z); }
  }
  for (let h = 0; h < q.length; h += 3) {
    const x = q[h], y = q[h + 1], z = q[h + 2], l = L[idx(x, y, z)] - 1;
    if (l <= 0) continue;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (!inside(nx, ny, nz)) continue;
      const i = idx(nx, ny, nz);
      if (L[i] >= l || info(b.world.getId(nx, ny, nz))?.opaque) continue;
      L[i] = l; q.push(nx, ny, nz);
    }
  }
  return { at: (x: number, y: number, z: number) => (inside(x, y, z) ? L[idx(x, y, z)] : 0) };
}

/** 分区提示：房间重叠、厨房餐厅不相邻、卧室紧挨机器房、重名 */
function zoning(rooms: RoomReport[]): string[] {
  const out: string[] = [];
  const sameLevel = (a: RoomReport, c: RoomReport) => Math.abs(a.y - c.y) <= 2;
  // 两个 rect（可用室内）之间的格距：共用一道隔墙时为 2
  const gap = (a: RoomReport, c: RoomReport) => Math.max(c.rect[0][0] - a.rect[1][0], a.rect[0][0] - c.rect[1][0], c.rect[0][1] - a.rect[1][1], a.rect[0][1] - c.rect[1][1]);
  const overlap = (a: RoomReport, c: RoomReport) => gap(a, c) < 0 && sameLevel(a, c);
  const use = (r: RoomReport) => resolveUse(r.use) ?? r.use;
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i], c = rooms[j];
    if (overlap(a, c)) out.push(`房间 ${a.name} 与 ${c.name} 重叠（同一层的 rect 有交集）：相邻房间应共用一道墙线，而不是互相覆盖`);
    if (a.name === c.name) out.push(`有两个房间都叫 ${a.name}：平面图上分不清，起不同的名字`);
    const [ua, uc] = [use(a), use(c)];
    if (sameLevel(a, c) && gap(a, c) <= 2 && ((SLEEP.has(ua) && NOISY.has(uc)) || (SLEEP.has(uc) && NOISY.has(ua))))
      out.push(`${SLEEP.has(ua) ? a.name : c.name} 紧挨 ${NOISY.has(ua) ? a.name : c.name}（卧室贴着机器 / 炉火的房间）：中间隔一间储物或走廊更合理`);
  }
  const kitchens = rooms.filter(r => use(r) === "kitchen"), dinings = rooms.filter(r => use(r) === "dining");
  if (kitchens.length && dinings.length && !kitchens.some(k => dinings.some(d => sameLevel(k, d) && gap(k, d) <= 2)))
    out.push(`厨房（${kitchens.map(r => r.name).join("、")}）和餐厅（${dinings.map(r => r.name).join("、")}）不相邻：放在同一层并共用一道墙（墙上自动开门）`);
  return out;
}
