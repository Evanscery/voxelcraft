// 机械部件登记：DSL 构件（发动机、传动轴、螺旋桨、气囊、船体、尾翼…）在建造时把自己登记成「部件」，
// 机械分析模块（src/mech/analyze.ts，可插拔）据此计算浮力、推力、动力链、操纵与配平。
// 这里只放类型与纯数据，不依赖 node（DSL 也会 import）。
import type { Dir } from "../core/state.js";

export type PartKind =
  /** 浮升气体所在的空腔（cells = 气囊内部的空格） */
  | "lift"
  /** 推进器 / 旋翼（data: r 半径格, facing 推力方向, self 自带动力） */
  | "thruster"
  /** 动力源（data: source steam/diesel/arcane/clockwork/wind/water, kW） */
  | "power"
  /** 传动：轴、管道、齿轮（连通动力源与用电/用力的部件） */
  | "transmission"
  /** 操纵面：尾翼、舵（data: plane vertical/horizontal） */
  | "control_surface"
  /** 船体排水体积（cells = 船壳包住的全部格，含内部空舱；data: deck 甲板 y, facing） */
  | "hull"
  /** 压舱 / 水柜（data: kg） */
  | "ballast"
  /** 其他耗力的机器（磨坊石磨、绞盘…） */
  | "machine";

export interface MechPart {
  kind: PartKind;
  name?: string;
  /** 部件占的格（世界坐标键，见 builder.key3） */
  cells: number[];
  /** 锚点（世界坐标） */
  at: [number, number, number];
  data: Record<string, any>;
}

export type CraftKind = "airship" | "ship" | "machine";
export type LiftGas = "hydrogen" | "helium" | "hot_air" | "arcane";
export interface CraftConfig {
  kind: CraftKind;
  name?: string;
  /** 浮升气体（飞艇）：hydrogen 氢 / helium 氦 / hot_air 热空气 / arcane 魔法浮升（奇幻，按氢气的 6 倍算，要有看得见的魔导核心） */
  gas?: LiftGas;
  /** real：浮力不够就是飞不起来；fantasy（默认）：差额由魔法浮升补足，但要有看得见的魔法动力 / 浮升核心 */
  realism?: "real" | "fantasy";
  /** 船首方向（缺省取气囊 / 船体的朝向，再缺省取包围盒长轴） */
  facing?: Dir;
  /** 额定乘员（核对床位） */
  crew?: number;
  /** 物理模型：aeronautics = 按这局游戏里 Create Aeronautics / Sable 的真实规则核算（需要游戏目录；装了 aeronautics 的飞艇默认用它）；generic = VoxelCraft 自带的气体模型 */
  physics?: "aeronautics" | "generic";
  /** aeronautics：螺旋桨转速（RPM，缺省 64） */
  rpm?: number;
  /** aeronautics：按这个世界高度核算气压与升力（缺省 = 建造位置的高度） */
  altitude?: number;
}

/** 每立方米净浮力（kg/m³，海平面 15℃）。1 格 = 1 m（原版尺度） */
export const GAS_LIFT: Record<LiftGas, number> = { hydrogen: 1.1, helium: 1.02, hot_air: 0.28, arcane: 6.6 };
/** 各种动力源每「台」的缺省功率（kW），engine 的 size 再乘 size² */
export const SOURCE_KW: Record<string, number> = { steam: 90, diesel: 140, arcane: 180, clockwork: 15, wind: 30, water: 40 };
