// 材质目录：由原版资源生成每个方块的类别、材质族（有哪些 stairs/slab/wall… 变体）、平均色、明度与色相。
// 供 voxel_materials 检索、voxel_palette 色板和参考文档的压缩目录使用。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { assetsRoot, textureDir } from "../textures/fetch-vanilla.js";
import { vanillaBlockNames } from "./textures.js";
import { bakeState } from "../render/models.js";
import { entityShape } from "../render/shapes.js";

export type Category = "wood" | "stone" | "brick" | "soil" | "color" | "metal" | "glass" | "plant" | "light" | "decor" | "utility" | "nature" | "misc";
export interface MaterialEntry {
  name: string;
  category: Category;
  /** 材质族的基础方块（如 spruce_stairs → spruce_planks），自身为基础时等于 name */
  base: string;
  /** 平均色 #rrggbb（主要可见面） */
  color: string;
  /** 明度 0-100（CIE L*） */
  L: number;
  /** 色相桶 */
  hue: string;
  /** 形状/用途后缀：stairs、slab、wall、fence… 基础方块为 "block" */
  form: string;
}
export interface Catalog { version: string; entries: MaterialEntry[]; families: Record<string, string[]> }

const FORMS = ["stairs", "slab", "wall", "fence_gate", "fence", "door", "trapdoor", "pressure_plate", "button", "pane", "carpet", "wall_hanging_sign", "hanging_sign", "wall_sign", "sign", "leaves", "sapling", "log", "wood", "planks", "candle", "banner", "wall_banner", "bed", "shulker_box", "concrete_powder", "concrete", "glazed_terracotta", "terracotta", "wool", "stained_glass_pane", "stained_glass"];
const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "bamboo", "crimson", "warped", "pale_oak"];
const COLORS = ["white", "light_gray", "gray", "black", "brown", "red", "orange", "yellow", "lime", "green", "cyan", "light_blue", "blue", "purple", "magenta", "pink"];

function formOf(name: string): string {
  for (const f of ["stairs", "slab", "wall", "fence_gate", "fence", "door", "trapdoor", "pressure_plate", "button", "pane", "carpet", "wall_hanging_sign", "hanging_sign", "wall_sign", "sign"]) if (name.endsWith(`_${f}`)) return f;
  return "block";
}

/** 材质族基础方块：去掉形状后缀后，按 planks / 复数 / 原名 / _block 的顺序找存在的方块 */
function baseOf(name: string, names: Set<string>): string {
  const form = formOf(name);
  if (form === "block") return name;
  let stem = name.slice(0, -(form.length + 1)).replace(/_wall$/, "");
  if (form === "pane") return names.has(stem) ? stem : name;
  if (form === "carpet") return names.has(`${stem}_wool`) ? `${stem}_wool` : stem === "moss" ? "moss_block" : name;
  const alias: Record<string, string> = { stone_brick: "stone_bricks", mossy_stone_brick: "mossy_stone_bricks", smooth_stone: "smooth_stone", quartz: "quartz_block", petrified_oak: "oak_planks", nether_brick: "nether_bricks", red_nether_brick: "red_nether_bricks", end_stone_brick: "end_stone_bricks", prismarine_brick: "prismarine_bricks" };
  if (alias[stem] && names.has(alias[stem])) return alias[stem];
  for (const c of [`${stem}_planks`, `${stem}s`, stem, `${stem}_block`]) if (names.has(c)) return c;
  return name;
}

function categoryOf(name: string, base: string): Category {
  const n = base;
  if (/lantern|torch|glowstone|sea_lantern|froglight|shroomlight|redstone_lamp|candle|end_rod|jack_o_lantern|campfire|beacon|light$/.test(name)) return "light";
  if (/glass/.test(name)) return "glass";
  if (COLORS.some(c => n.startsWith(c + "_")) && /(wool|concrete|terracotta|carpet|bed|banner|shulker_box|candle)/.test(n)) return "color";
  if (n === "terracotta") return "color";
  if (/(_leaves|sapling|flower|tulip|orchid|allium|bluet|daisy|poppy|dandelion|cornflower|lily|rose|peony|lilac|grass$|fern|bush|vine|kelp|seagrass|coral|mushroom|fungus|roots|sprouts|cactus|sugar_cane|bamboo$|azalea|dripleaf|moss_carpet|petals|spore|berries|crop|wheat|carrots|potatoes|beetroots|melon_stem|pumpkin_stem|cocoa|nether_wart$|pitcher|torchflower|lichen|hanging_roots|mangrove_propagule)/.test(name)) return "plant";
  if (WOODS.some(w => n.startsWith(w + "_")) || /bamboo_(planks|mosaic|block)|stripped_/.test(n)) return "wood";
  if (/(iron|gold|copper|netherite|diamond|emerald|lapis|redstone_block|coal_block|amethyst|raw_|_ore$|chain$|bars$|anvil|cauldron|hopper|bell$)/.test(name)) return "metal";
  if (/(dirt|grass_block|podzol|mycelium|sand$|red_sand$|gravel|clay$|mud$|snow|ice$|packed_ice|blue_ice|soul_sand|soul_soil|farmland|path|moss_block|rooted|suspicious)/.test(name)) return "soil";
  if (/(brick|tiles?$)/.test(n)) return "brick";
  if (/(stone|cobble|andesite|diorite|granite|deepslate|tuff|blackstone|basalt|calcite|dripstone|sandstone|prismarine|purpur|quartz|end_stone|obsidian|netherrack|bedrock|smooth_|magma|polished_|pillar)/.test(n)) return "stone";
  if (/(bookshelf|barrel|crafting|furnace|smoker|loom|lectern|composter|chest|table|stonecutter|grindstone|brewing|enchanting|jukebox|note_block|beehive|bee_nest|scaffolding|ladder|flower_pot|decorated_pot|potted|sign|banner|bed$|head$|skull|hay_block|target|sponge|honey|slime|pumpkin|melon$|dried_kelp|bone_block|cake|lodestone|respawn|crafter|vault|trial|shelf)/.test(name)) return "decor";
  if (/(rail|redstone|piston|observer|dispenser|dropper|repeater|comparator|lever|button|pressure_plate|tripwire|daylight|sculk_sensor|tnt|door|trapdoor|fence_gate)/.test(name)) return "utility";
  if (/(water|lava|bubble|fire|portal|air|void|structure|jigsaw|barrier|command|spawner|end_gateway|moving|light$)/.test(name)) return "misc";
  return "nature";
}

const pngs = new Map<string, PNG | null>();
function png(tex: string): PNG | null {
  if (!pngs.has(tex)) { try { pngs.set(tex, PNG.sync.read(readFileSync(join(textureDir(), `${tex}.png`)))); } catch { pngs.set(tex, null); } }
  return pngs.get(tex)!;
}

/** 主要可见贴图的平均色：取朝上面和侧面贴图，按不透明像素平均 */
function avgColor(name: string): [number, number, number] | null {
  const baked = bakeState(name, {});
  const quads = baked && !baked.empty ? baked.quads : entityShape(name, {}) ?? [];
  const texs = [...new Set(quads.map(q => q.tex))].slice(0, 3);
  let r = 0, g = 0, b = 0, n = 0;
  for (const t of texs) {
    const p = png(t.split("#")[0]);
    if (!p) continue;
    const tint = quads.find(q => q.tex === t)?.tint;
    const tc = tint ? [parseInt(tint.slice(1, 3), 16), parseInt(tint.slice(3, 5), 16), parseInt(tint.slice(5, 7), 16)] : [255, 255, 255];
    const h = Math.min(p.height, p.width);
    for (let i = 0; i < p.width * h; i++) {
      if (p.data[i * 4 + 3] < 128) continue;
      r += (p.data[i * 4] * tc[0]) / 255; g += (p.data[i * 4 + 1] * tc[1]) / 255; b += (p.data[i * 4 + 2] * tc[2]) / 255; n++;
    }
  }
  return n ? [r / n, g / n, b / n] : null;
}

export function lab([r, g, b]: number[]): [number, number, number] {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}

/** 按 CIE Lab 色相角分桶（红色约在 25–45°） */
export function hueName(rgb: number[]): string {
  const [L, a, b] = lab(rgb), C = Math.hypot(a, b);
  if (C < 9) return L > 80 ? "white" : L < 25 ? "black" : "gray";
  const deg = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (deg >= 345 || deg < 15) return L > 55 ? "pink" : "magenta";
  if (deg < 50) return L > 68 ? "pink" : C < 30 && L < 50 ? "brown" : "red";
  if (deg < 75) return L < 55 && C < 55 ? "brown" : "orange";
  if (deg < 105) return L < 55 ? "brown" : "yellow";
  if (deg < 170) return "green";
  if (deg < 240) return "cyan";
  if (deg < 305) return "blue";
  return L > 65 ? "pink" : "purple";
}

const hex = (c: number[]) => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");

export function catalogPath(): string { return join(assetsRoot(), "catalog.json"); }

export function buildCatalog(): Catalog {
  const names = vanillaBlockNames();
  const entries: MaterialEntry[] = [];
  for (const name of [...names].sort()) {
    const base = baseOf(name, names);
    const rgb = avgColor(name) ?? avgColor(base) ?? [128, 128, 128];
    entries.push({ name, category: categoryOf(name, base), base, color: hex(rgb), L: Math.round(lab(rgb)[0]), hue: hueName(rgb), form: formOf(name) });
  }
  const families: Record<string, string[]> = {};
  for (const e of entries) if (e.form !== "block") (families[e.base] ??= []).push(e.form);
  return { version: "1.21.1", entries, families };
}

let cached: Catalog | null = null;
export function loadCatalog(): Catalog {
  if (cached) return cached;
  const p = catalogPath();
  if (existsSync(p)) cached = JSON.parse(readFileSync(p, "utf8"));
  else { cached = buildCatalog(); writeFileSync(p, JSON.stringify(cached)); }
  return cached!;
}

// 用于参考目录中的「家族」写法；FORMS/WOODS 也供其他模块使用
export { FORMS, WOODS, COLORS };

const BUILD_FORMS = ["stairs", "slab", "wall", "fence", "fence_gate", "door", "trapdoor", "pane"];
const CAT_TITLE: Record<string, string> = { stone: "石材", brick: "砖与瓦", soil: "土、沙、冰雪", metal: "金属与矿物", glass: "玻璃", plant: "植物", light: "光源", decor: "装饰与家具", utility: "机关与杂项", nature: "自然方块", misc: "其他" };

/** 生成给 AI 读的压缩材质目录（Markdown）：木材与 16 色系列的共性只写一次，其余逐个列出颜色与可用变体 */
export function catalogMarkdown(c: Catalog = loadCatalog()): string {
  const by = new Map(c.entries.map(e => [e.name, e]));
  const forms = (n: string) => (c.families[n] ?? []).filter(f => BUILD_FORMS.includes(f));
  const col = (n: string) => { const e = by.get(n); return e ? `${e.color} L${e.L}` : ""; };
  const out: string[] = [`# 方块材质目录（Minecraft ${c.version}）`, "", "格式：`方块 #平均色 L明度(0 黑–100 白) [可用变体]`。变体名为 `基础名去掉 _planks/_bricks 等复数后缀 + _stairs/_slab/_wall…`，拼错时 issues 会给出候选。需要按颜色找材质时用 `voxel_materials`，想看实物用 `voxel_palette`。", ""];
  const woods = WOODS.filter(w => by.has(`${w}_planks`));
  out.push("## 木材", `每种木材 W 都有：W_planks、W_log、W_wood、stripped_W_log、stripped_W_wood、W_stairs、W_slab、W_fence、W_fence_gate、W_door、W_trapdoor、W_leaves（竹为 bamboo_block/bamboo_planks/bamboo_mosaic；绯红/诡异为 _stem/_hyphae）。`);
  out.push(woods.map(w => `- ${w}: planks ${col(`${w}_planks`)} · log ${col(w === "bamboo" ? "bamboo_block" : w === "crimson" || w === "warped" ? `${w}_stem` : `${w}_log`)} · stripped ${col(w === "bamboo" ? "stripped_bamboo_block" : w === "crimson" || w === "warped" ? `stripped_${w}_stem` : `stripped_${w}_log`)}`).join("\n"), "");
  out.push("## 16 色系列", "每种颜色 C 都有：C_wool、C_carpet、C_concrete、C_concrete_powder、C_terracotta、C_glazed_terracotta、C_stained_glass、C_stained_glass_pane、C_bed、C_banner、C_candle。另有无色的 terracotta、glass、glass_pane。");
  out.push(COLORS.map(k => `- ${k}: concrete ${col(`${k}_concrete`)} · terracotta ${col(`${k}_terracotta`)} · wool ${col(`${k}_wool`)}`).join("\n"), "");
  const skip = (e: MaterialEntry) => e.form !== "block" || e.category === "wood" || e.category === "misc" || e.category === "color" || COLORS.some(k => e.name.startsWith(k + "_")) || /^(stripped_|potted_|infested_|waxed_)|_wall_|_ore$|^(attached_|.*_stem$)/.test(e.name) || /(candle_cake|_wall_fan|_head$|_skull$|_wall_torch)/.test(e.name)
    // 铜的氧化阶段、作物生长阶段、钟乳石等由说明文字概括
    || /^(exposed|weathered|oxidized)_/.test(e.name) || /(wheat|carrots|potatoes|beetroots|torchflower_crop|pitcher_crop|cocoa|nether_wart|sweet_berry_bush|cave_vines|kelp_plant|twisting_vines_plant|weeping_vines_plant|big_dripleaf_stem|tall_seagrass|bamboo_sapling)$/.test(e.name);
  for (const cat of ["stone", "brick", "soil", "nature", "metal", "glass", "light", "plant", "decor", "utility"]) {
    const es = c.entries.filter(e => e.category === cat && !skip(e));
    if (!es.length) continue;
    out.push(`## ${CAT_TITLE[cat]}`);
    out.push(es.map(e => { const f = forms(e.name); return `${e.name} ${e.color} L${e.L}${f.length ? ` [${f.join("/")}]` : ""}`; }).join("; "), "");
  }
  out.push("铜块有 4 个氧化阶段（copper → exposed → weathered → oxidized），每个都有 cut_ 与 waxed_ 版本；矿石有 _ore 与 deepslate_*_ore。");
  return out.join("\n");
}
