// 原版 blockstate + 方块模型加载与烘焙：variants / multipart 选择、parent 继承、贴图变量解析、元素与模型旋转。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Props } from "../core/state.js";
import { blockstatesDir, modelsDir } from "../textures/fetch-vanilla.js";
import { boxQuads, type Face, type FaceDef, type ModelRot, type RawQuad } from "./geometry.js";

interface ModelRef { model: string; x?: number; y?: number; uvlock?: boolean; weight?: number }
interface Element { from: number[]; to: number[]; rotation?: { origin: number[]; axis: "x" | "y" | "z"; angle: number; rescale?: boolean }; faces: Record<string, { uv?: number[]; texture: string; cullface?: Face; rotation?: number; tintindex?: number }> }
interface Resolved { textures: Record<string, string>; elements: Element[] | null }

// 生物群系染色（平原）：tintindex 面按方块类型取色
const GRASS = "#91bd59", FOLIAGE = "#77ab2f";
const TINTS: Record<string, string> = {
  spruce_leaves: "#619961", birch_leaves: "#80a755", lily_pad: "#208030", water: "#3f76e4", water_cauldron: "#3f76e4",
  oak_leaves: FOLIAGE, jungle_leaves: FOLIAGE, acacia_leaves: FOLIAGE, dark_oak_leaves: FOLIAGE, mangrove_leaves: FOLIAGE, vine: FOLIAGE,
  redstone_wire: "#c80000", attached_melon_stem: "#e0c71c", attached_pumpkin_stem: "#e0c71c", melon_stem: "#e0c71c", pumpkin_stem: "#e0c71c",
};
// 游戏里只有注册了颜色处理器的方块才染色（樱花叶、杜鹃叶等虽然模型带 tintindex 但不染色）
const GRASS_TINTED = new Set(["grass_block", "short_grass", "tall_grass", "fern", "large_fern", "potted_fern", "sugar_cane", "pink_petals"]);
export const tintFor = (block: string): string | null => TINTS[block] ?? (GRASS_TINTED.has(block) ? GRASS : null);

const jsonCache = new Map<string, any>();
function readJson(path: string): any {
  if (!jsonCache.has(path)) jsonCache.set(path, existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  return jsonCache.get(path);
}
const modelName = (ref: string) => ref.replace(/^minecraft:/, "").replace(/^block\//, "");
const texName = (ref: string) => ref.replace(/^minecraft:/, "").replace(/^block\//, "");

const resolvedCache = new Map<string, Resolved | null>();
function resolveModel(name: string, depth = 0): Resolved | null {
  if (resolvedCache.has(name)) return resolvedCache.get(name)!;
  const m = readJson(join(modelsDir(), `${name}.json`));
  let r: Resolved | null = null;
  if (m && depth < 20) {
    const parent = m.parent ? resolveModel(modelName(m.parent), depth + 1) : null;
    r = { textures: { ...(parent?.textures ?? {}), ...(m.textures ?? {}) }, elements: m.elements ?? parent?.elements ?? null };
  }
  resolvedCache.set(name, r);
  return r;
}

function resolveTex(textures: Record<string, string>, ref: string): string | null {
  let cur = ref;
  for (let i = 0; i < 10 && cur.startsWith("#"); i++) cur = textures[cur.slice(1)] ?? "";
  return cur && !cur.startsWith("#") ? texName(cur) : null;
}

/** blockstate 条件匹配：值可为 "a|b"；支持 OR / AND */
function matches(when: any, props: Props): boolean {
  if (!when) return true;
  if (when.OR) return when.OR.some((w: any) => matches(w, props));
  if (when.AND) return when.AND.every((w: any) => matches(w, props));
  return Object.entries(when).every(([k, v]) => String(v).split("|").includes(props[k] ?? ""));
}

function pickRefs(name: string, props: Props): ModelRef[] | null {
  const bs = readJson(join(blockstatesDir(), `${name}.json`));
  if (!bs) return null;
  const first = (v: ModelRef | ModelRef[]) => (Array.isArray(v) ? v[0] : v);
  if (bs.variants) {
    // 状态里没给的属性视为通配（如栅栏门的 in_wall），取第一个不冲突的变体
    for (const [key, v] of Object.entries(bs.variants)) {
      const cond = key === "" ? [] : key.split(",").map(kv => kv.split("="));
      if (cond.every(([k, val]) => props[k] === undefined || props[k] === val)) return [first(v as any)];
    }
    return null;
  }
  if (bs.multipart) return bs.multipart.filter((p: any) => matches(p.when, props)).map((p: any) => first(p.apply));
  return null;
}

export interface Baked { quads: RawQuad[]; empty: boolean }

/** 烘焙某个方块状态为四边形。返回 null 表示没有 blockstate（未知方块）；empty 表示模型无几何（由方块实体渲染，如箱子、告示牌） */
export function bakeState(name: string, props: Props): Baked | null {
  const refs = pickRefs(name, props);
  if (!refs) return null;
  const quads: RawQuad[] = [];
  for (const ref of refs) {
    const m = resolveModel(modelName(ref.model));
    if (!m?.elements) continue;
    const rot: ModelRot = { x: ref.x, y: ref.y, uvlock: ref.uvlock };
    for (const e of m.elements) {
      const faces: Partial<Record<Face, FaceDef>> = {};
      for (const [f, fd] of Object.entries(e.faces)) {
        const tex = resolveTex(m.textures, fd.texture);
        if (!tex) continue;
        faces[f as Face] = { tex, uv: fd.uv, cull: fd.cullface ?? null, rotation: fd.rotation, tint: fd.tintindex !== undefined ? tintFor(name) : null };
      }
      quads.push(...boxQuads(e.from, e.to, faces, e.rotation, rot));
    }
  }
  return { quads, empty: quads.length === 0 };
}

/** 从 blockstate 推出每个属性的合法取值（variants 键与 multipart 条件的并集） */
const domainCache = new Map<string, Record<string, string[]> | null>();
export function propDomain(name: string): Record<string, string[]> | null {
  if (domainCache.has(name)) return domainCache.get(name)!;
  const bs = readJson(join(blockstatesDir(), `${name}.json`));
  if (!bs) { domainCache.set(name, null); return null; }
  const dom: Record<string, Set<string>> = {};
  const add = (k: string, v: string) => { for (const x of String(v).split("|")) (dom[k] ??= new Set()).add(x); };
  const walk = (w: any) => { if (!w) return; if (w.OR) return w.OR.forEach(walk); if (w.AND) return w.AND.forEach(walk); for (const [k, v] of Object.entries(w)) add(k, v as string); };
  if (bs.variants) for (const key of Object.keys(bs.variants)) if (key) for (const kv of key.split(",")) { const [k, v] = kv.split("="); add(k, v); }
  if (bs.multipart) for (const p of bs.multipart) walk(p.when);
  const out = Object.fromEntries(Object.entries(dom).map(([k, v]) => [k, [...v]]));
  domainCache.set(name, out);
  return out;
}
