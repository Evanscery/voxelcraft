// 游戏目录（mod 从正在运行的游戏导出：<gameDir>/voxelcraft/catalog.json，格式 voxelcraft-catalog@1）。
// 有它时，设计可以用这局游戏里真实存在的模组方块；物理数据（Sable 质量、悬浮材料升力）也来自游戏自己的数据包，不是估的。
// 纯数据 + 进程内的当前目录，不依赖 node（DSL 与机械分析都会 import）。读文件见 game-load.ts。

export interface GameBlock {
  /** 地图色 #rrggbb（渲染模组方块用） */
  c?: string;
  /** 模组方块的属性及取值、默认值（原版方块的属性来自原版资源） */
  p?: Record<string, string[]>;
  d?: Record<string, string>;
  /** Sable 质量（游戏数据包里有规则时才有；没有 = 默认质量） */
  m?: number;
  /** 悬浮材料（如 levitite）：lift_strength、prevent_self_lift */
  f?: { lift: number; noSelfLift?: boolean };
  /** 没有对应物品（生存模式放不了） */
  noItem?: boolean;
  /** 不遮挡（不是满格实心块） */
  open?: boolean;
}
export interface GameCatalog {
  format: "voxelcraft-catalog@1";
  mc?: string;
  mods: { id: string; version?: string }[];
  physics?: { engine: "sable" | "none"; defaultMass: number; massRules?: number; floatingMaterials?: number };
  /** 方块 id（带命名空间）→ 数据 */
  blocks: Record<string, GameBlock>;
}

let active: GameCatalog | null = null;
let modded: string[] = [];
export function useGameCatalog(c: GameCatalog | null) {
  active = c;
  modded = c ? Object.keys(c.blocks).filter(k => !k.startsWith("minecraft:")) : [];
}
export const gameCatalog = () => active;
export const fullId = (name: string) => (name.includes(":") ? name : `minecraft:${name}`);
export const gameBlock = (name: string): GameBlock | undefined => active?.blocks[fullId(name)];
/** 这局游戏装了哪个 mod（按 mod id） */
export const hasMod = (id: string) => !!active?.mods.some(m => m.id === id) || modded.some(k => k.startsWith(`${id}:`));
/** 目录里的所有模组方块 id */
export const moddedBlocks = () => modded;
/** 模组方块（带非 minecraft 命名空间）且在目录里 */
export const isGameModded = (name: string) => name.includes(":") && !name.startsWith("minecraft:") && !!active?.blocks[name];

/** Sable 质量（kpg）：数据包规则，没有规则用默认质量 */
export function sableMass(name: string): number {
  const b = gameBlock(name);
  return b?.m ?? active?.physics?.defaultMass ?? 1;
}
