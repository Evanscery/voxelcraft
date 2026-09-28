// voxel_materials / voxel_palette 的实现：按条件检索材质目录；为一组材质生成色板展示模型。
import { lab, loadCatalog, type MaterialEntry } from "./catalog.js";
import { formatState } from "./state.js";
import { VoxelWorld, type ModelData } from "./world.js";

export interface MaterialQuery {
  query?: string; category?: string; hue?: string;
  near_color?: string; lightness?: [number, number]; forms?: string[]; limit?: number;
}

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.replace("#", "").slice(i - 1, i + 1), 16));

export function searchMaterials(q: MaterialQuery) {
  const c = loadCatalog();
  // 只列建造用变体（告示牌、按钮、压力板对选材没有帮助）
  const BUILD = new Set(["stairs", "slab", "wall", "fence", "fence_gate", "door", "trapdoor", "pane", "carpet"]);
  const variantsOf = (base: string) => c.entries.filter(e => e.base === base && BUILD.has(e.form)).map(e => e.name);
  let es = c.entries.filter(e => e.form === "block" && e.category !== "misc");
  if (q.query) { const words = q.query.toLowerCase().split(/[\s,]+/).filter(Boolean); es = es.filter(e => words.every(w => e.name.includes(w))); }
  if (q.category) es = es.filter(e => e.category === q.category);
  if (q.hue) es = es.filter(e => e.hue === q.hue);
  if (q.lightness) es = es.filter(e => e.L >= q.lightness![0] && e.L <= q.lightness![1]);
  if (q.forms?.length) es = es.filter(e => q.forms!.every(f => c.families[e.name]?.includes(f)));
  let dist: ((e: MaterialEntry) => number) | null = null;
  if (q.near_color) {
    const t = lab(rgb(q.near_color));
    dist = e => { const l = lab(rgb(e.color)); return Math.hypot(l[0] - t[0], l[1] - t[1], l[2] - t[2]); };
    es = [...es].sort((a, b) => dist!(a) - dist!(b));
  }
  const total = es.length;
  return {
    total,
    results: es.slice(0, q.limit ?? 40).map(e => ({
      name: e.name, category: e.category, color: e.color, L: e.L, hue: e.hue,
      variants: variantsOf(e.name), ...(dist ? { delta_e: Math.round(dist(e)) } : {}),
    })),
  };
}

/** 色板：每种材质一组（2×2×2 整块 + 楼梯 + 台阶 + 墙/栅栏/玻璃板），并带名称标签 */
export function paletteModel(blocks: string[]): { model: ModelData; labels: { at: number[]; text: string }[]; unknown: string[] } {
  const c = loadCatalog();
  const byName = new Map(c.entries.map(e => [e.name, e]));
  const w = new VoxelWorld(), labels: { at: number[]; text: string }[] = [], unknown: string[] = [];
  const n = blocks.length;
  for (let x = -1; x <= n * 5; x++) for (let z = -1; z <= 8; z++) w.set(x, 0, z, "minecraft:smooth_stone");
  blocks.forEach((raw, i) => {
    const name = raw.replace(/^minecraft:/, "").replace(/\[.*$/, "");
    const e = byName.get(name);
    if (!e) { unknown.push(name); return; }
    const base = e.form === "block" ? name : e.base, x0 = i * 5;
    const v = (form: string) => c.entries.find(x => x.base === base && x.form === form)?.name;
    for (let dx = 0; dx < 2; dx++) for (let dy = 1; dy <= 2; dy++) for (let dz = 0; dz < 2; dz++) w.set(x0 + dx, dy, dz, `minecraft:${name}`);
    const stairs = v("stairs"), slab = v("slab"), edge = v("wall") ?? v("fence") ?? v("pane");
    if (stairs) for (let dx = 0; dx < 2; dx++) w.set(x0 + dx, 1, 3, formatState({ name: stairs, props: { facing: "north", half: "bottom" } }));
    if (slab) for (let dx = 0; dx < 2; dx++) w.set(x0 + dx, 1, 5, formatState({ name: slab, props: { type: "bottom" } }));
    if (edge) for (let dx = 0; dx < 3; dx++) w.set(x0 + dx, 1, 7, `minecraft:${edge}`);
    labels.push({ at: [x0 + 0.5, 3.6, 0.5], text: name });
  });
  w.finalize();
  return { model: w.toModel(), labels, unknown };
}
