// 方块分类：判断一个方块是地面、植被、液体还是建筑实体。整个项目只在这里判定（场地提取、地面查询、清植被、渲染都调它）。
// 兼容模组整合包：扫描数据可附带方块 tags / 液体 / 地图色（registerBlockHints），优先于名字规则；
// 没有提示时按名字后缀推断（"biomesoplenty:fir_log" 的 _log 后缀同样有效），未知模组方块按形状判 solid/nonsolid。
import { blockInfo } from "../core/blocks.js";

export type BlockClass = "air" | "fluid" | "ground" | "log" | "leaves" | "plant" | "solid" | "nonsolid";

export interface BlockHint { tags?: string[]; fluid?: string; color?: string; cls?: BlockClass }

const hints = new Map<string, BlockHint>();
const cache = new Map<string, BlockClass>();

/** 登记扫描调色板里的提示（键为 parseState 的 name：原版不带前缀，模组带命名空间） */
export function registerBlockHints(entries: Iterable<[string, BlockHint]>) {
  for (const [name, h] of entries) hints.set(name, { ...hints.get(name), ...h });
  cache.clear();
}
export function blockHint(name: string): BlockHint | undefined { return hints.get(name); }
export function clearBlockHints() { hints.clear(); cache.clear(); }

const TAG_CLASS: [RegExp, BlockClass][] = [
  [/^minecraft:(logs|logs_that_burn|crimson_stems|warped_stems)$|^c:(logs|stripped_logs)$/, "log"],
  [/^minecraft:(leaves|wart_blocks)$|^c:leaves$/, "leaves"],
  [/^minecraft:(flowers|small_flowers|tall_flowers|saplings|replaceable|replaceable_by_trees|crops|cave_vines|climbable|corals|underwater_bonemeals)$|^c:(flowers|crops|saplings)$/, "plant"],
  [/^minecraft:(dirt|sand|base_stone_overworld|base_stone_nether|terracotta|snow|ice|nylium|mineable\/shovel)$|^minecraft:\w+_ores$|^c:(stones|sands|gravels|ores|sandstone_blocks|cobblestones|end_stones|netherracks)$/, "ground"],
];

const FLUID = /^(water|lava|bubble_column)$|(^|[:_/])(fluid|molten)([_/]|$)|^[a-z0-9_.-]+:(still_|flowing_)?[a-z_]*(water|lava|oil|honey|chocolate|milk)$/;
const LOG = /(_log|_wood|_stem|_hyphae)$|^(bamboo_block|stripped_bamboo_block|mangrove_roots|muddy_mangrove_roots)$/;
const LEAVES = /(_leaves|nether_wart_block|warped_wart_block|_mushroom_block|mushroom_stem|bee_nest|azalea_leaves)$/;
const PLANT = /(vine|_petals|short_grass|tall_grass|^grass$|fern|_sapling|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily|bush|berry|sugar_cane|^bamboo$|kelp|seagrass|dead_bush|^snow$|moss_carpet|glow_lichen|cocoa|propagule|hanging_roots|pointed_dripstone|_mushroom$|_fungus$|_roots$|sprouts|spore_blossom|big_dripleaf|small_dripleaf|pitcher|torchflower|cactus|sea_pickle|lichen)/;
const GROUND = /(^|[_/])(dirt|grass_block|podzol|mycelium|mud|clay|gravel|sand|sandstone|stone|deepslate|tuff|calcite|granite|diorite|andesite|terracotta|ore|netherrack|soul_soil|soul_sand|basalt|blackstone|end_stone|snow_block|powder_snow|ice|moss_block|dripstone_block|rooted_dirt|coarse_dirt|farmland|dirt_path|obsidian|magma_block|bedrock|rock|soil|loam|silt|regolith)$/;

/** 方块名（parseState 的 name）→ 类别 */
export function classify(name: string): BlockClass {
  let c = cache.get(name);
  if (c) return c;
  c = compute(name);
  cache.set(name, c);
  return c;
}

function compute(name: string): BlockClass {
  const h = hints.get(name);
  if (h?.cls) return h.cls;
  if (h?.fluid) return "fluid";
  if (h?.tags) for (const t of h.tags) for (const [re, cls] of TAG_CLASS) if (re.test(t)) return cls;
  const path = name.includes(":") ? name.slice(name.indexOf(":") + 1) : name;
  const info = blockInfo(path);
  if (info.shape === "air" || /(^|:)(cave_|void_)?air$/.test(name)) return "air";
  if (FLUID.test(name) || info.shape === "water") return "fluid";
  if (LOG.test(path)) return "log";
  if (LEAVES.test(path) || info.shape === "leaves") return "leaves";
  if (PLANT.test(path) || info.shape === "cross" || (info.shape === "carpet" && path === "moss_carpet")) return "plant";
  if (info.shape === "lantern" || info.shape === "torch" || info.shape === "chain" || info.shape === "carpet") return "nonsolid";
  if (GROUND.test(path) && (info.shape === "cube" || info.shape === "axis")) return "ground";
  return "solid";
}

/** 天然地面（场地提取 / 原地形地面高度）：地面类或其它实心方块 */
export const isNaturalGround = (name: string) => { const c = classify(name); return c === "ground" || c === "solid"; };
/** 树木（树干、树叶） */
export const isVegetation = (name: string) => { const c = classify(name); return c === "log" || c === "leaves"; };
/** 花草等可直接清除的小植物 */
export const isPlant = (name: string) => classify(name) === "plant";
export const isFluid = (name: string) => classify(name) === "fluid";
/** 能站立/承重的方块（groundY 等用）：不含空气、液体、树叶、花草、灯链等 */
export const isStandable = (name: string) => { const c = classify(name); return c === "ground" || c === "solid" || c === "log"; };
