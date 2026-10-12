// 方块分类：由方块名推断几何形状、透明度、默认属性。纯函数，Node 与浏览器共用。
import type { Props } from "./state.js";

export type Shape =
  | "cube" | "axis" | "slab" | "stairs" | "fence" | "fence_gate" | "wall" | "pane" | "trapdoor" | "door"
  | "carpet" | "cross" | "lantern" | "chain" | "torch" | "leaves" | "water" | "air";

export type Layer = "opaque" | "cutout" | "translucent";

export interface BlockInfo { shape: Shape; layer: Layer }

const CROSS = new Set([
  "short_grass", "grass", "fern", "dead_bush", "dandelion", "poppy", "blue_orchid", "allium", "azure_bluet",
  "red_tulip", "orange_tulip", "white_tulip", "pink_tulip", "oxeye_daisy", "cornflower", "lily_of_the_valley",
  "sweet_berry_bush", "oak_sapling", "spruce_sapling", "birch_sapling", "cherry_sapling", "bamboo_sapling",
  "sugar_cane", "cobweb", "brown_mushroom", "red_mushroom", "wither_rose", "pink_petals", "torchflower",
]);
const AXIS = /(_log|_stem|_wood|_hyphae)$|^(quartz_pillar|purpur_pillar|hay_block|bone_block|basalt|polished_basalt|bamboo_block|stripped_bamboo_block|deepslate|muddy_mangrove_roots)$/;

export function blockInfo(name: string): BlockInfo {
  if (name === "air" || name === "cave_air" || name === "void_air") return { shape: "air", layer: "opaque" };
  if (name === "water") return { shape: "water", layer: "translucent" };
  if (name.endsWith("_stairs")) return { shape: "stairs", layer: "opaque" };
  if (name.endsWith("_slab")) return { shape: "slab", layer: "opaque" };
  if (name.endsWith("_fence_gate")) return { shape: "fence_gate", layer: "opaque" };
  if (name.endsWith("_fence")) return { shape: "fence", layer: "opaque" };
  if (name.endsWith("_wall") && !name.includes("_wall_")) return { shape: "wall", layer: "opaque" };
  if (name.endsWith("_pane") || name === "iron_bars") return { shape: "pane", layer: name.includes("stained") ? "translucent" : "cutout" };
  if (name.endsWith("_trapdoor")) return { shape: "trapdoor", layer: "cutout" };
  if (name.endsWith("_door")) return { shape: "door", layer: "cutout" };
  if (name.endsWith("_carpet") || name === "moss_carpet") return { shape: "carpet", layer: "opaque" };
  if (name.endsWith("lantern") && name !== "jack_o_lantern" && name !== "sea_lantern") return { shape: "lantern", layer: "cutout" };
  if (name === "chain" || name.endsWith("_chain")) return { shape: "chain", layer: "cutout" };
  if (name === "torch" || name === "soul_torch") return { shape: "torch", layer: "cutout" };
  if (name.endsWith("_leaves")) return { shape: "leaves", layer: "cutout" };
  if (CROSS.has(name)) return { shape: "cross", layer: "cutout" };
  if (name === "glass" || name === "ice") return { shape: "cube", layer: name === "ice" ? "translucent" : "cutout" };
  if (name.endsWith("stained_glass")) return { shape: "cube", layer: "translucent" };
  if (AXIS.test(name)) return { shape: "axis", layer: "opaque" };
  return { shape: "cube", layer: "opaque" };
}

/** 完整不透明方块：用于面剔除、AO、以及栅栏/玻璃板的连接判断 */
export function isOpaqueCube(name: string, props: Props): boolean {
  const i = blockInfo(name);
  if (i.layer !== "opaque") return false;
  return i.shape === "cube" || i.shape === "axis" || (i.shape === "slab" && props.type === "double");
}

/** 各形状的默认属性（Claude 没写时补上），保证导出为合法 blockstate */
export function defaultProps(name: string): Props {
  switch (blockInfo(name).shape) {
    case "stairs": return { facing: "north", half: "bottom" };
    case "slab": return { type: "bottom" };
    case "axis": case "chain": return { axis: "y" };
    case "trapdoor": return { facing: "north", half: "bottom", open: "false" };
    case "door": return { facing: "north", half: "lower", hinge: "left", open: "false" };
    case "fence_gate": return { facing: "north", open: "false" };
    case "lantern": return { hanging: "false" };
    default: return {};
  }
}

/** 各形状允许的属性取值，用于校验 Claude 传入的属性 */
export const PROP_DOMAIN: Partial<Record<Shape, Record<string, string[]>>> = {
  stairs: { facing: ["north", "east", "south", "west"], half: ["top", "bottom"], shape: ["straight", "inner_left", "inner_right", "outer_left", "outer_right"] },
  slab: { type: ["top", "bottom", "double"] },
  axis: { axis: ["x", "y", "z"] },
  trapdoor: { facing: ["north", "east", "south", "west"], half: ["top", "bottom"], open: ["true", "false"] },
  door: { facing: ["north", "east", "south", "west"], half: ["upper", "lower"], hinge: ["left", "right"], open: ["true", "false"] },
  fence_gate: { facing: ["north", "east", "south", "west"], open: ["true", "false"] },
  lantern: { hanging: ["true", "false"] },
};

/** 方块的光照等级（MC 方块光 0–15，原版数值）；不发光为 0。室内照度检查用 */
export function lightEmission(name: string, props: Props): number {
  const n = name.includes(":") ? name.slice(name.indexOf(":") + 1) : name, lit = props.lit === "true";
  if (/^(glowstone|sea_lantern|shroomlight|beacon|lava|jack_o_lantern|conduit|end_gateway|lantern|lava_cauldron|light|fire|end_portal)$/.test(n) || /_froglight$/.test(n)) return 15;
  if (/^(torch|wall_torch|end_rod)$/.test(n)) return 14;
  if (n === "campfire") return props.lit === "false" ? 0 : 15;
  if (n === "soul_campfire") return props.lit === "false" ? 0 : 10;
  if (/^(soul_lantern|soul_torch|soul_wall_torch|soul_fire|crying_obsidian)$/.test(n)) return 10;
  if (n === "redstone_lamp") return lit ? 15 : 0;
  if (/copper_bulb$/.test(n)) return lit ? (/oxidized/.test(n) ? 4 : /weathered/.test(n) ? 8 : /exposed/.test(n) ? 12 : 15) : 0;
  if (/^(furnace|blast_furnace|smoker)$/.test(n)) return lit ? 13 : 0;
  if (/^cave_vines(_plant)?$/.test(n)) return props.berries === "true" ? 14 : 0;
  if (n === "nether_portal") return 11;
  if (/^(glow_lichen|enchanting_table|ender_chest|redstone_torch|redstone_wall_torch)$/.test(n)) return n.startsWith("redstone") && props.lit === "false" ? 0 : 7;
  if (n === "sculk_catalyst") return 6;
  if (n === "amethyst_cluster") return 5;
  if (n === "large_amethyst_bud") return 4;
  if (n === "medium_amethyst_bud") return 2;
  if (n === "magma_block") return 3;
  if (n === "sea_pickle") return props.waterlogged === "false" ? 0 : 3 + 3 * Number(props.pickles ?? 1);
  if (n === "respawn_anchor") return [0, 3, 7, 11, 15][Number(props.charges ?? 0)] ?? 0;
  if (/candle$/.test(n) && n !== "candle_cake") return lit ? 3 * Number(props.candles ?? 1) : 0;
  if (/candle_cake$/.test(n)) return lit ? 3 : 0;
  if (/^(small_amethyst_bud|brewing_stand|dragon_egg|end_portal_frame|sculk_sensor|calibrated_sculk_sensor)$/.test(n)) return 1;
  return 0;
}
