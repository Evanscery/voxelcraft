// 方块的「有效质量」（kg / 格，1 格 = 1 m）。一格不是一块实心材料，而是按构造折算的一段结构：
// light（飞行器的轻型构造）：蒙皮布 1、木框木板 8、玻璃 6、金属板 40、砖石 120（上天的砖石是重罚）、机器 150；
// normal（船、地面机器）：木板 60（一层 10cm 的船板）、金属 150、砖石 400、机器 500。货物与燃料、液体按真实密度。
// 数值是约定而非精确称重，目的是让「哪里重、重心在哪、石头上天有多离谱」在报告里可比。
import { blockInfo } from "../core/blocks.js";

const STONE = /stone|brick|deepslate|blackstone|basalt|andesite|diorite|granite|tuff|calcite|terracotta|concrete|quartz|prismarine|purpur|sandstone|obsidian|cobble|mud_brick|end_stone|netherrack/;
const METAL = /iron_block|gold_block|copper_block|cut_copper|copper_grate|chiseled_copper|netherite_block|anvil|^(waxed_)?(exposed_|weathered_|oxidized_)?copper$/;
const THIN_METAL = /lightning_rod|end_rod|chain|iron_bars|_bars$|copper_bulb|lantern|bell/;
const MACHINE = /furnace|smoker|piston|observer|dispenser|dropper|hopper|crafter|cauldron|brewing_stand|enchanting_table|beacon|respawn_anchor|lodestone|grindstone|stonecutter|smithing_table/;
const FABRIC = /wool|banner|_bed$/;

export type MassGrade = "light" | "normal";
const NORMAL: Record<string, number> = { 1: 3, 3: 10, 150: 500, 40: 150, 6: 30, 25: 80, 120: 400, 8: 60, 0.5: 1, 30: 100, 5: 20 };

export function blockMass(name: string, props: Record<string, string> = {}, grade: MassGrade = "light"): number {
  if (name === "water") return 1000;
  if (name === "lava") return 3100;
  if (name === "coal_block") return 800;
  const sh = blockInfo(name).shape, part = sh === "slab" ? (props.type === "double" ? 1 : 0.5) : sh === "stairs" ? 0.75 : sh === "wall" ? 0.5 : sh === "fence" || sh === "pane" ? 0.25 : sh === "carpet" ? 0.08 : sh === "trapdoor" || sh === "door" ? 0.4 : 1;
  let base: number;
  if (name === "barrel") return 170; // 当燃料 / 货物桶：200 L 装满
  if (FABRIC.test(name) || /carpet/.test(name)) base = 1;
  else if (THIN_METAL.test(name)) base = 3;
  else if (MACHINE.test(name)) base = 150;
  else if (METAL.test(name)) base = 40;
  else if (/glass/.test(name)) base = 6;
  else if (/amethyst|crystal|sea_lantern|glowstone|froglight|shroomlight/.test(name)) base = 25;
  else if (STONE.test(name)) base = 120;
  else if (/^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped|pale_oak)_/.test(name) || /planks|_log$|_wood$|_stem$|_hyphae$|bamboo|bookshelf|chest|crafting_table|lectern|cartography|fletching|loom|composter|ladder|scaffolding|_sign$|beehive/.test(name)) base = 8;
  else if (/potted_|flower_pot|candle|torch|_button|lever|pressure_plate|_head$|_skull$|leaves|vine|lichen|moss_carpet/.test(name)) base = 0.5;
  else if (/hay_block|dried_kelp/.test(name)) base = 30;
  else base = sh === "cube" || sh === "axis" ? 30 : 5;
  return (grade === "normal" ? NORMAL[base] ?? base * 4 : base) * part;
}

/** 质量分类（报告里的分项） */
export function massClass(name: string): string {
  if (name === "water" || name === "lava") return "液体";
  if (FABRIC.test(name) || /carpet/.test(name)) return "蒙皮/织物";
  if (MACHINE.test(name)) return "机器";
  if (METAL.test(name) || THIN_METAL.test(name)) return "金属";
  if (/glass/.test(name)) return "玻璃";
  if (STONE.test(name)) return "砖石";
  if (/coal_block|charcoal/.test(name)) return "燃料";
  return "木构/杂项";
}
