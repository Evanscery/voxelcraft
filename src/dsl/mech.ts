// 机械构件（可插拔模块的 DSL 侧）：动力源 engine、传动轴 shaft、整机声明 craft。
// 这些构件除了放方块，还把自己登记成部件（b.meta.parts）；b.craft() 声明这是一台飞艇 / 船 / 机器之后，
// 构建结束时 src/mech 的分析模块会算质量与重心、浮力、配平、推力与航速、动力链是否接通、尾翼够不够。
import { CW, DIR_VEC, OPPOSITE, type Dir } from "../core/state.js";
import { analyzeCraft } from "../mech/analyze.js";
import { AERO, aeroCatalog, aeroMass, airPressure, wantsAero, type AeroRole } from "../mech/aero.js";
import { gameBlock, gameCatalog } from "../core/game.js";
import { unkey } from "../core/world.js";
import { GAS_LIFT, SOURCE_KW, type CraftConfig, type LiftGas } from "../mech/parts.js";
import type { Builder, V3 } from "./builder.js";
import { pipe, type PipeOptions } from "./vehicle.js";

type B = Builder & { validatorKnows(n: string): boolean };

export type EngineKind = "steam" | "diesel" | "arcane" | "clockwork";
export interface EngineOptions {
  /** 发动机底面中心；facing 为输出轴伸出的方向（传动轴从 output 接出去） */
  at: V3; facing?: Dir;
  /** steam 蒸汽机（锅炉 + 炉膛 + 烟囱）/ diesel 内燃机（缸体 + 活塞 + 排气管）/ arcane 魔导核心（晶体 + 玻璃罩 + 光棒）/ clockwork 发条（簧盒 + 齿轮） */
  kind?: EngineKind;
  /** 尺寸档 1–3（默认 1），体积与功率随之增大（功率 ∝ size²） */
  size?: number;
  /** 覆盖功率（kW） */
  kW?: number;
  /** 主体方块（缺省：蒸汽 copper_block、内燃 iron_block、魔导 amethyst_block、发条 copper_block） */
  block?: string;
  /** 烟囱 / 排气管高度（格），0 不要 */
  stack?: number;
  name?: string;
}

/** 动力源：按类型放一台有辨识度的机器，并登记为 power 部件。返回 output（输出轴端点，接 shaft / propeller）、kW、占地范围 */
export function engine(b: B, o: EngineOptions) {
  const kind = o.kind ?? "steam", size = Math.max(1, Math.min(3, Math.round(o.size ?? 1))), facing = o.facing ?? "north";
  const [fx, fz] = DIR_VEC[facing], [rx, rz] = DIR_VEC[CW[facing]];
  // s 沿 facing，w 向右，y 向上（从 at 量起）
  const P = (s: number, w: number, y: number): V3 => [o.at[0] + fx * s + rx * w, o.at[1] + y, o.at[2] + fz * s + rz * w];
  const along = fx ? "x" : "z";
  const len = 2 + 2 * size, half = Math.floor(len / 2), r = size === 1 ? 1 : size;
  let axisY = r, output: V3 = P(half + 1, 0, r);
  const { cells } = b.capture(() => {
    if (kind === "steam") {
      // 卧式锅炉：圆筒 + 每两格一道箍，尾部炉膛（亮着的高炉），前上方烟囱冒烟
      const drum = o.block ?? "copper_block";
      for (let s = -half; s <= half; s++) for (let w = -r; w <= r; w++) for (let y = 0; y <= 2 * r; y++) {
        if (Math.hypot(w, y - r) > r + 0.5) continue;
        b.set(P(s, w, y), s === -half ? `blast_furnace[lit=true,facing=${OPPOSITE[facing]}]` : (s - half) % 2 === 0 && s !== half ? "cut_copper" : drum);
      }
      const h = o.stack ?? 2 + size;
      for (let y = 2 * r + 1; y <= 2 * r + h; y++) b.set(P(half - 1, 0, y), "copper_grate");
      if (h) b.set(P(half - 1, 0, 2 * r + h + 1), "campfire[lit=true]");
      b.set(P(half + 1, 0, r), "lightning_rod", { facing });
    } else if (kind === "diesel") {
      // 缸体 + 顶上一排活塞（缸）+ 排气管
      const blk = o.block ?? "iron_block", w0 = Math.max(1, size);
      for (let s = -half; s <= half; s++) for (let w = -w0; w <= w0; w++) for (let y = 0; y < 1 + size; y++) b.set(P(s, w, y), y === 0 ? "polished_deepslate" : blk);
      for (let s = -half + 1; s < half; s += 1) b.set(P(s, 0, 1 + size), "piston[facing=up]");
      const h = o.stack ?? 1 + size;
      for (let y = 1 + size; y <= size + h; y++) b.set(P(-half, w0, y), "lightning_rod", { facing: "up" });
      axisY = 1; output = P(half + 1, 0, 1);
      b.set(output, "lightning_rod", { facing });
    } else if (kind === "arcane") {
      // 晶体柱 + 玻璃罩 + 上下光棒；四角铜框
      const core = o.block ?? "amethyst_block", H = 2 * r + 1;
      for (let s = -r; s <= r; s++) for (let w = -r; w <= r; w++) for (let y = 0; y <= H; y++) {
        const edge = Math.abs(s) === r && Math.abs(w) === r;
        if (y === 0 || y === H) b.set(P(s, w, y), edge ? "oxidized_cut_copper" : "smooth_quartz_slab" + (y === H ? "[type=top]" : ""));
        else if (edge) b.set(P(s, w, y), "oxidized_copper_grate");
        else if (s === 0 && w === 0) b.set(P(s, w, y), core);
        else b.set(P(s, w, y), Math.abs(s) === r || Math.abs(w) === r ? "glass" : null);
      }
      b.set(P(0, 0, H + 1), "end_rod[facing=up]");
      b.set(P(0, 0, -1), "end_rod[facing=down]");
      output = P(r + 1, 0, r); axisY = r;
      b.set(output, "end_rod", { facing });
    } else {
      // 发条：簧盒 + 两侧齿轮
      const blk = o.block ?? "copper_block";
      for (let s = -1; s <= 1; s++) for (let w = -size; w <= size; w++) for (let y = 0; y <= 2; y++) b.set(P(s, w, y), blk);
      for (const side of [-1, 1]) for (const [ds, dy] of [[0, 0], [0, 1], [0, 2], [-1, 1], [1, 1]]) b.set(P(ds, side * (size + 1), dy), ds === 0 && dy === 1 ? "copper_block" : "cut_copper");
      output = P(2, 0, 1); axisY = 1;
      b.set(output, "lightning_rod", { facing });
    }
  });
  const kW = o.kW ?? SOURCE_KW[kind] * size * size;
  b.part("power", { at: o.at, cells, name: o.name ?? kind, data: { source: kind, kW, facing } });
  return { output, kW, axisY, kind, size };
}

export interface ShaftOptions extends Omit<PipeOptions, "carries"> {}
/** 传动轴：同 pipe 的直角折线，默认磨制玄武岩（顺轴向的整格轴，1 格 = 1 m 时锁链细得看不见）+ 铜接头，登记为传动部件，把 engine 的 output 接到螺旋桨 / 机器 */
export function shaft(b: B, o: ShaftOptions) {
  return pipe(b, { ...o, block: o.block ?? "polished_basalt", joint: o.joint ?? "copper_block", carries: "torque" });
}

/**
 * 声明整机（飞艇 / 船 / 机器）：之后的机械分析就针对它。传 fn 时 fn 里放的方块就是这台机器（飞艇自动按 aloft 处理悬空），
 * 不传 fn 则整个建筑（除地形）都算。facing 为船首方向。
 */
export function craft<T>(b: B, cfg: CraftConfig, fn?: () => T): T | undefined {
  if (b.meta.craft) b.warn("craft() 只能声明一台机器，后一次覆盖前一次");
  const c: CraftConfig = { ...cfg };
  if (c.facing) c.facing = b.worldProps({ facing: c.facing }).facing as Dir;
  b.meta.craft = c;
  if (!fn) { b.meta.craftCells = null; return undefined; }
  const run = () => b.capture(fn);
  const { cells, result } = cfg.kind === "airship" ? b.aloft(run) : run();
  b.meta.craftCells = cells;
  return result;
}

export interface Weight {
  /** 到目前为止的整机质量（t）与重心（局部坐标） */
  t: number; com: V3; blocks: number;
  /** 最重的几类材料 */
  heaviest: string[];
  /** 托起当前质量各种气体需要的囊内体积（m³） */
  need: Record<LiftGas, number>;
  /** 已有气囊时：当前浮力（t）与浮力比 */
  lift?: { volume: number; liftT: number; ratio: number };
  /** Create Aeronautics（physics: "aeronautics"）：按游戏真实质量算出的需求 */
  aero?: AeroNeed;
}
export interface AeroNeed {
  /** 到这一行为止的 Sable 质量（kpg）、重量（× 重力 11） */
  kpg: number; weight: number;
  /** 全靠 levitite 托住要多少块（每块 lift_strength 来自游戏数据） */
  levitite: { id: string | null; liftEach: number; blocks: number };
  /** 全靠热气囊：在建造高度要多少 m³ 热气、几台燃烧器（每台 500 m³） */
  hotAir: { m3: number; burners: number; pressure: number };
}
/**
 * 称重：按机械分析同样的规则（飞艇轻型构造、蒙皮按织物）算到这一行为止已放方块的质量与重心。
 * 在 craft 回调里调用就是这台机器已放的部分。先把船身、建筑、发动机放完再 weigh()，用 com 定气囊中心、用 need 定气囊大小，就不用自己估。
 */
export function weigh(b: B): Weight {
  const craft: CraftConfig = b.meta.craft ?? { kind: "airship" };
  const cells = b.capturing() ?? b.meta.craftCells;
  if (craft.kind === "airship" && wantsAero(craft)) {
    const keys = cells ?? [...b.world.blocks.keys()].filter(k => !b.meta.terrain.has(k));
    const m = aeroMass(b.world, keys);
    const com = b.toLocal(m.com[0], m.com[1], m.com[2]).map(v => Math.round(v * 10) / 10) as V3;
    let minY = Infinity;
    for (const k of keys) minY = Math.min(minY, unkey(k)[1]);
    const need = Object.fromEntries(Object.entries(GAS_LIFT).map(([g, kg]) => [g, Math.ceil((m.M * 1000) / kg)])) as Record<LiftGas, number>;
    return { t: Math.round(m.M) / 1000, com, blocks: m.blocks, heaviest: m.heaviest, need, aero: aeroNeed(m.M, craft.altitude ?? (Number.isFinite(minY) ? minY : 63)) };
  }
  const r = analyzeCraft({ world: b.world, craft, parts: b.meta.parts, cells, terrain: b.meta.terrain, rooms: b.meta.rooms }, ["mass", "lift"]);
  const m = r.report.mass ?? { t: 0, com: [0, 0, 0], blocks: 0, heaviest: [] };
  const com = b.toLocal(m.com[0], m.com[1], m.com[2]).map(v => Math.round(v * 10) / 10) as V3;
  const need = Object.fromEntries(Object.entries(GAS_LIFT).map(([g, kg]) => [g, Math.ceil((m.t * 1000) / kg)])) as Record<LiftGas, number>;
  const L = r.report.lift;
  return { t: m.t, com, blocks: m.blocks, heaviest: m.heaviest, need, ...(L && L.volume ? { lift: { volume: L.volume, liftT: L.liftT, ratio: L.ratio } } : {}) };
}

/** 托起 M（kpg）在高度 y 需要多少 levitite / 热气 */
export function aeroNeed(M: number, y: number): AeroNeed {
  const lev = (aeroCatalog().levitite ?? [])[0] ?? null, liftEach = (lev && gameBlock(lev)?.f?.lift) || 10;
  const p = Math.max(0.05, airPressure(y)), m3 = Math.ceil(M / (AERO.liftPerM3 * p) - 1e-9);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    kpg: r1(M), weight: r1(M * AERO.gravity),
    levitite: { id: lev, liftEach, blocks: Math.ceil(M / liftEach - 1e-9) },
    hotAir: { m3, burners: Math.ceil(m3 / AERO.burnerM3), pressure: Math.round(p * 100) / 100 },
  };
}

/**
 * 这局游戏里扮演某个 Aeronautics 角色的方块 id（来自游戏目录，不是猜的）。prefer 优先选含这个词的（如 "andesite"）。
 * 目录里没有 → 报错并列出有的角色，不会静默换成原版方块。
 */
export function aeroBlock(b: B, role: AeroRole, prefer?: string): string {
  if (!gameCatalog()) throw new Error("没有游戏目录：aeroBlock 只能用于从游戏里扫描来的场地（mod 会同时导出这局游戏的方块与物理数据）");
  const cat = aeroCatalog(), list = cat[role] ?? [];
  if (!list.length) throw new Error(`这局游戏里没有 ${role} 角色的方块。有的角色：${Object.entries(cat).map(([r, l]) => `${r}(${l!.length})`).join("、") || "无（没装 Create Aeronautics？）"}`);
  return (prefer && list.find(id => id.includes(prefer))) || list.slice().sort((x, y) => x.length - y.length)[0];
}
