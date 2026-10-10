// 风格：一组缺省材料与构造习惯。b.style("medieval") 之后，各 op 没写的材料都从这里取。
// 不设 style 时为 generic（中性的木石房屋）。任何 op 显式传的参数总是优先。
import type { RoofStyle } from "./profile.js";

export interface Style {
  name: string;
  /** 木材族：planks / stairs / slab / fence / door / trapdoor 由它派生 */
  wood: string;
  /** 柱（原木竖放） */
  post: string;
  /** 梁、贯、半木构的木框 */
  beam: string;
  /** 础石、台基、勒脚 */
  stone: string;
  /** 砌体墙 */
  masonry: string;
  /** 抹灰墙面 */
  plaster: string;
  /** 格子窗、障子后面的衬底 */
  backing: string;
  /** 屋面材料族（roof.material） */
  roof: string;
  /** 缺省屋顶类型 */
  roofType: "gable" | "hip" | "irimoya" | "pyramid";
  /** 屋面举折（曲面），undefined = 直坡 */
  roofProfile?: RoofStyle;
  /** 屋顶坡度（直坡时） */
  pitch: number;
  railing: string;
  glass: string;
  door: string;
  /** 点缀色（长押、望柱、窗框） */
  accent?: string;
  /** 立面开间缺省填充：和式障子格子 / 西式玻璃窗 */
  window: "lattice" | "shoji" | "glass" | "arched";
  /** 家具体系：东方（坐卧、矮几）/ 西方（桌椅、床、壁炉） */
  furniture: "east" | "west";
  /** 檐下斗栱 */
  brackets: boolean;
}

export const STYLES: Record<string, Style> = {
  generic: {
    name: "generic", wood: "oak", post: "oak_log", beam: "stripped_oak_log", stone: "cobblestone", masonry: "stone_bricks", plaster: "white_terracotta",
    backing: "oak_planks", roof: "spruce", roofType: "gable", pitch: 1, railing: "oak_fence", glass: "glass_pane", door: "oak_door",
    window: "glass", furniture: "west", brackets: false,
  },
  japanese: {
    name: "japanese", wood: "spruce", post: "stripped_spruce_log", beam: "stripped_dark_oak_log", stone: "stone", masonry: "stone_bricks", plaster: "white_concrete",
    backing: "dark_oak_planks", roof: "hiwada", roofType: "irimoya", roofProfile: "japanese", pitch: 1, railing: "spruce_fence", glass: "glass_pane", door: "spruce_door",
    accent: "red_terracotta", window: "shoji", furniture: "east", brackets: true,
  },
  chinese: {
    name: "chinese", wood: "dark_oak", post: "red_terracotta", beam: "stripped_dark_oak_log", stone: "smooth_stone", masonry: "stone_bricks", plaster: "white_terracotta",
    backing: "dark_oak_planks", roof: "deepslate_tile", roofType: "hip", roofProfile: "song", pitch: 0.8, railing: "dark_oak_fence", glass: "glass_pane", door: "dark_oak_door",
    accent: "gold_block", window: "lattice", furniture: "east", brackets: true,
  },
  medieval: {
    name: "medieval", wood: "spruce", post: "dark_oak_log", beam: "stripped_dark_oak_log", stone: "cobblestone", masonry: "stone_bricks", plaster: "white_terracotta",
    backing: "spruce_planks", roof: "spruce", roofType: "gable", pitch: 1.2, railing: "spruce_fence", glass: "glass_pane", door: "spruce_door",
    window: "glass", furniture: "west", brackets: false,
  },
  gothic: {
    name: "gothic", wood: "dark_oak", post: "polished_deepslate", beam: "dark_oak_log", stone: "cobbled_deepslate", masonry: "stone_bricks", plaster: "smooth_stone",
    backing: "dark_oak_planks", roof: "deepslate_tile", roofType: "gable", pitch: 1.6, railing: "stone_brick_wall", glass: "glass_pane", door: "dark_oak_door",
    accent: "polished_andesite", window: "arched", furniture: "west", brackets: false,
  },
  steampunk: {
    name: "steampunk", wood: "dark_oak", post: "stripped_dark_oak_log", beam: "stripped_spruce_log", stone: "polished_blackstone", masonry: "bricks", plaster: "spruce_planks",
    backing: "dark_oak_planks", roof: "waxed_cut_copper", roofType: "gable", pitch: 1.2, railing: "dark_oak_fence", glass: "glass_pane", door: "waxed_copper_door",
    accent: "waxed_copper_block", window: "glass", furniture: "west", brackets: false,
  },
  fantasy: {
    name: "fantasy", wood: "warped", post: "stripped_warped_stem", beam: "stripped_dark_oak_log", stone: "calcite", masonry: "calcite", plaster: "smooth_quartz",
    backing: "warped_planks", roof: "warped", roofType: "pyramid", pitch: 1.5, railing: "warped_fence", glass: "light_blue_stained_glass_pane", door: "warped_door",
    accent: "amethyst_block", window: "arched", furniture: "west", brackets: false,
  },
};

export function resolveStyle(p: string | Partial<Style>, base: Style): Style {
  if (typeof p === "string") {
    const s = STYLES[p];
    if (!s) throw new Error(`未知风格 "${p}"，可选: ${Object.keys(STYLES).join(" / ")}（也可传对象覆盖任意字段）`);
    return s;
  }
  const from = p.name && STYLES[p.name] ? STYLES[p.name] : base;
  return { ...from, ...p };
}

/** 木材族 → 具体方块（竹子等特殊名） */
export function woodPart(wood: string, part: "planks" | "stairs" | "slab" | "fence" | "fence_gate" | "door" | "trapdoor" | "log" | "stripped_log"): string {
  const stem = wood === "warped" || wood === "crimson";
  if (part === "planks") return wood === "bamboo" ? "bamboo_planks" : `${wood}_planks`;
  if (part === "log") return wood === "bamboo" ? "bamboo_block" : stem ? `${wood}_stem` : `${wood}_log`;
  if (part === "stripped_log") return wood === "bamboo" ? "stripped_bamboo_block" : stem ? `stripped_${wood}_stem` : `stripped_${wood}_log`;
  return `${wood}_${part}`;
}
