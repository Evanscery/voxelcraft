// Node 端：把方块名解析成各面贴图（基于本机原版贴图目录），并用于校验方块名是否存在。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { blockInfo, type Layer, type Shape } from "./blocks.js";
import type { Props } from "./state.js";
import { blockNamesFile, hasVanillaTextures, textureDir } from "../textures/fetch-vanilla.js";
import { VANILLA_BLOCKS_1_21_1 } from "./vanilla-blocks.js";
import { gameBlock, isGameModded, moddedBlocks } from "./game.js";

export type Face = "up" | "down" | "north" | "south" | "east" | "west";
export const FACES: Face[] = ["up", "down", "north", "south", "east", "west"];

/** 贴图键：原版贴图文件名（不含 .png），可带 "#rrggbb" 染色、"+overlay" 合成 */
export type Faces = Record<Face, string>;

export interface RenderSpec { state: string; name: string; props: Props; shape: Shape; layer: Layer; faces: Faces }

const GRASS = "#7fb238", FOLIAGE = "#59ae30", SPRUCE = "#619961", BIRCH = "#80a755", WATER = "#3f76e4";
const TINT: Record<string, string> = {
  grass_block_top: GRASS, short_grass: GRASS, grass: GRASS, fern: GRASS, tall_grass_bottom: GRASS, vine: FOLIAGE, sugar_cane: GRASS,
  oak_leaves: FOLIAGE, jungle_leaves: FOLIAGE, acacia_leaves: FOLIAGE, dark_oak_leaves: FOLIAGE, mangrove_leaves: FOLIAGE,
  spruce_leaves: SPRUCE, birch_leaves: BIRCH, water_still: WATER, lily_pad: "#208030",
};

let cache: Set<string> | null = null;
export function textureNames(): Set<string> {
  if (cache) return cache;
  const dir = textureDir();
  cache = new Set(existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith(".png")).map(f => f.slice(0, -4)) : []);
  return cache;
}
// 结果只缓存「有」：下载完成前返回 false，之后不再每次读目录（set() 的热路径会频繁调用）
let avail = false;
export const texturesAvailable = () => avail || (avail = hasVanillaTextures());

const tinted = (t: string) => (TINT[t] ? `${t}${TINT[t]}` : t);
const all = (t: string): Faces => ({ up: t, down: t, north: t, south: t, east: t, west: t });

/** 立方体材质：处理 _top/_side/_bottom 变体 */
function cubeFaces(name: string, tex: Set<string>): Faces | null {
  const special: Record<string, Faces> = {
    grass_block: { up: tinted("grass_block_top"), down: "dirt", north: "grass_block_side+overlay", south: "grass_block_side+overlay", east: "grass_block_side+overlay", west: "grass_block_side+overlay" },
    podzol: { up: "podzol_top", down: "dirt", north: "podzol_side", south: "podzol_side", east: "podzol_side", west: "podzol_side" },
    dirt_path: { up: "dirt_path_top", down: "dirt", north: "dirt_path_side", south: "dirt_path_side", east: "dirt_path_side", west: "dirt_path_side" },
    mycelium: { up: "mycelium_top", down: "dirt", north: "mycelium_side", south: "mycelium_side", east: "mycelium_side", west: "mycelium_side" },
    water: all(tinted("water_still")),
    smooth_stone_slab: { up: "smooth_stone", down: "smooth_stone", north: "smooth_stone_slab_side", south: "smooth_stone_slab_side", east: "smooth_stone_slab_side", west: "smooth_stone_slab_side" },
    smooth_quartz: all("quartz_block_bottom"), quartz_block: { ...all("quartz_block_side"), up: "quartz_block_top", down: "quartz_block_bottom" },
    snow_block: all("snow"), bamboo_block: { ...all("bamboo_block"), up: "bamboo_block_top", down: "bamboo_block_top" },
  };
  if (special[name]) return special[name];
  const smooth = /^smooth_(sandstone|red_sandstone)$/.exec(name);
  if (smooth) return all(`${smooth[1]}_top`);
  const top = [`${name}_top`].find(t => tex.has(t));
  const side = [`${name}_side`, name].find(t => tex.has(t));
  if (side || top) {
    const s = side ?? top!, t = top ?? s, b = tex.has(`${name}_bottom`) ? `${name}_bottom` : t;
    const front = tex.has(`${name}_front`) ? `${name}_front` : s;
    return { up: tinted(t), down: tinted(b), north: tinted(front), south: tinted(s), east: tinted(s), west: tinted(s) };
  }
  return null;
}

/** stairs/slab/wall/fence 的材质来源方块 */
function materialOf(stem: string, tex: Set<string>): Faces | null {
  const alias: Record<string, string> = { petrified_oak: "oak_planks", smooth_stone: "smooth_stone_slab", quartz: "quartz_block", stone_brick: "stone_bricks", mossy_stone_brick: "mossy_stone_bricks" };
  const cands = [alias[stem], `${stem}_planks`, `${stem}s`, stem, `${stem}_block`].filter(Boolean) as string[];
  for (const c of cands) { const f = cubeFaces(c, tex); if (f) return f; }
  return null;
}

export function resolveFaces(name: string, props: Props): Faces | null {
  const tex = textureNames();
  const { shape } = blockInfo(name);
  const own = (t: string) => (tex.has(t) ? all(tinted(t)) : null);
  switch (shape) {
    case "air": return all("");
    case "water": return all(tinted("water_still"));
    case "stairs": return materialOf(name.slice(0, -"_stairs".length), tex);
    case "slab": return name === "smooth_stone_slab" ? cubeFaces(name, tex) : materialOf(name.slice(0, -"_slab".length), tex);
    case "fence": return materialOf(name.slice(0, -"_fence".length), tex);
    case "fence_gate": return materialOf(name.slice(0, -"_fence_gate".length), tex);
    case "wall": return materialOf(name.slice(0, -"_wall".length), tex);
    case "pane": return name === "iron_bars" ? own("iron_bars") : own(name.replace(/_pane$/, ""));
    case "trapdoor": return own(name);
    case "door": return tex.has(`${name}_bottom`) ? { ...all(`${name}_bottom`), up: `${name}_top` } : null;
    case "carpet": {
      const wool = name === "moss_carpet" ? "moss_block" : name.replace(/_carpet$/, "_wool");
      return own(wool);
    }
    case "leaves": case "cross": case "lantern": case "chain": case "torch": return own(name);
    case "axis": {
      // X_wood/X_hyphae 各面都是树皮；原木两端用 _top
      const woodM = /^(.*)_(wood|hyphae)$/.exec(name);
      if (woodM) { const logName = `${woodM[1]}_${woodM[2] === "wood" ? "log" : "stem"}`; return own(logName); }
      const side = tex.has(`${name}_side`) ? `${name}_side` : tex.has(name) ? name : null;
      if (!side) return null;
      const end = tex.has(`${name}_top`) ? `${name}_top` : side;
      const f = all(side), a = props.axis ?? "y";
      if (a === "y") { f.up = end; f.down = end; }
      else if (a === "x") { f.east = end; f.west = end; }
      else { f.north = end; f.south = end; }
      return f;
    }
    default: return cubeFaces(name, tex);
  }
}

let names: Set<string> | null = null;
/** 原版所有方块名：有贴图缓存时取缓存里的列表，否则用内置的 1.21.1 列表 */
export function vanillaBlockNames(): Set<string> {
  if (!names) names = new Set(existsSync(blockNamesFile()) ? readFileSync(blockNamesFile(), "utf8").split("\n").filter(Boolean) : VANILLA_BLOCKS_1_21_1);
  return names;
}

/** 方块名是否为原版方块（没有贴图缓存时也校验：用内置列表，不再一律放行） */
export function isKnownBlock(name: string): boolean {
  if (name.includes(":") && !name.startsWith("minecraft:")) return isGameModded(name); // 模组方块：只认这局游戏目录里有的
  return vanillaBlockNames().has(name.replace(/^minecraft:/, ""));
}

/** 模组方块的属性取值（来自游戏目录）；原版或不在目录里返回 null */
export function moddedPropDomain(name: string): Record<string, string[]> | null {
  if (!isGameModded(name)) return null;
  return gameBlock(name)?.p ?? {};
}

/** 猜测拼错的方块名：优先同后缀（_stairs 等）的候选 */
export function suggestBlocks(name: string, n = 3): string[] {
  const suffix = /_(stairs|slab|fence|fence_gate|wall|pane|trapdoor|door|carpet|log|planks|leaves)$/.exec(name)?.[0];
  const ns = name.includes(":") && !name.startsWith("minecraft:");
  if (ns) name = name.slice(name.indexOf(":") + 1);
  // 带命名空间的名字在模组方块里找（没有游戏目录时为空，退回原版）
  let pool = ns && moddedBlocks().length ? [...moddedBlocks()] : [...vanillaBlockNames()];
  const bare = (c: string) => c.slice(c.indexOf(":") + 1);
  if (suffix) { const same = pool.filter(b => b.endsWith(suffix)); if (same.length) pool = same; }
  // 包含关系优先（如 chain → iron_chain），其次按编辑距离
  const score = (c: string) => (bare(c).includes(name) ? -100 + bare(c).length - name.length : lev(name, bare(c)));
  return pool.map(c => [c, score(c)] as const).sort((a, b) => a[1] - b[1]).slice(0, n).map(s => s[0]);
}

function lev(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
