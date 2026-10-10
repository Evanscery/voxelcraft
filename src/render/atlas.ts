// Node 端：把模型用到的每个方块状态烘焙成四边形（原版模型优先），并生成贴图图集（PNG data URL）。
// 图集每格 32px，16px 贴图居中并向四周环绕扩展 8px，mipmap 时不会串色。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { blockInfo } from "../core/blocks.js";
import { blockId, parseState } from "../core/state.js";
import { texturesAvailable } from "../core/textures.js";
import { textureDir } from "../textures/fetch-vanilla.js";
import { FACES, type RawQuad } from "./geometry.js";
import { bakeState } from "./models.js";
import { colorCube, entityShape, fluidShape } from "./shapes.js";

export const CELL = 32, TILE = 16, PAD = 8;
export { QUAD_STRIDE, type PageSpec, type TileRect } from "./spec.js";
import { glowOf, type PageSpec, type TileRect } from "./spec.js";
export interface AtlasBundle { specs: PageSpec[]; tiles: TileRect[]; atlas: string; atlasSize: [number, number] }

function fallbackColor(name: string): string {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (0x606060 + (h & 0x7f7f7f)).toString(16).padStart(6, "0").slice(-6);
}

const pngCache = new Map<string, PNG | null>();
function loadPng(name: string): PNG | null {
  if (pngCache.has(name)) return pngCache.get(name)!;
  let p: PNG | null = null;
  try { p = PNG.sync.read(readFileSync(join(textureDir(), `${name}.png`))); } catch { p = null; }
  pngCache.set(name, p);
  return p;
}

/** 贴图键 → 16×16 RGBA（取动画贴图第一帧；可带 #rrggbb 染色）；同时返回是否含透明像素 */
function tilePixels(key: string): { px: Uint8Array; alpha: boolean } {
  const px = new Uint8Array(TILE * TILE * 4);
  if (key.startsWith("color:")) {
    const c = parseInt(key.slice(6), 16);
    for (let i = 0; i < TILE * TILE; i++) {
      const n = ((i * 7919) % 23) - 11;
      px[i * 4] = clamp(((c >> 16) & 255) + n); px[i * 4 + 1] = clamp(((c >> 8) & 255) + n); px[i * 4 + 2] = clamp((c & 255) + n); px[i * 4 + 3] = 255;
    }
    return { px, alpha: false };
  }
  const [name, tintHex] = key.split("#");
  const src = loadPng(name);
  if (!src) return tilePixels(`color:${fallbackColor(name)}`);
  const t = tintHex ? parseInt(tintHex, 16) : null;
  const scale = Math.max(1, Math.floor(src.width / TILE));
  let alpha = false;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const s = (y * scale * src.width + x * scale) * 4, d = (y * TILE + x) * 4;
    let r = src.data[s], g = src.data[s + 1], b = src.data[s + 2];
    if (t !== null) { r = (r * ((t >> 16) & 255)) / 255; g = (g * ((t >> 8) & 255)) / 255; b = (b * (t & 255)) / 255; }
    px[d] = r; px[d + 1] = g; px[d + 2] = b; px[d + 3] = src.data[s + 3];
    if (src.data[s + 3] < 250) alpha = true;
  }
  return { px, alpha };
}
const clamp = (v: number) => Math.max(0, Math.min(255, v));

/** 方块状态 → 原始四边形：液体 → 原版模型 → 方块实体近似 → 色块 */
function quadsFor(name: string, props: Record<string, string>, tex: boolean, colors?: Record<string, string>): RawQuad[] {
  const fluid = fluidShape(name);
  if (fluid) return fluid;
  if (tex) {
    const baked = bakeState(name, props);
    if (baked && !baked.empty) return baked.quads;
    const ent = entityShape(name, props);
    if (ent) return ent;
    if (baked?.empty) return []; // 空气类、屏障等
  }
  const c = colors?.[name] ?? colors?.[blockId(name)];
  const color = c ? c.replace(/^#/, "") : fallbackColor(name);
  // 模组方块：借同形状原版方块的几何（楼梯、台阶、栅栏…），贴图换成地图色
  const stand = tex && name.includes(":") ? STAND_IN[blockInfo(name.slice(name.indexOf(":") + 1)).shape] : undefined;
  const baked = stand ? bakeState(stand, props) : null;
  if (baked && !baked.empty) return baked.quads.map(q => ({ ...q, tex: `color:${color}`, tint: null }));
  return colorCube(color);
}
const STAND_IN: Partial<Record<string, string>> = {
  stairs: "stone_stairs", slab: "stone_slab", fence: "oak_fence", fence_gate: "oak_fence_gate", wall: "cobblestone_wall", pane: "glass_pane",
  trapdoor: "oak_trapdoor", door: "oak_door", carpet: "white_carpet", cross: "short_grass", lantern: "lantern", chain: "chain", torch: "torch",
};

const isFullFace = (q: RawQuad) => {
  if (!q.cull) return false;
  const ax = FACE_AXIS[q.cull], xs = [0, 1, 2].filter(i => i !== ax);
  const vals = (i: number) => [q.p[i], q.p[3 + i], q.p[6 + i], q.p[9 + i]];
  return xs.every(i => Math.min(...vals(i)) <= 0.001 && Math.max(...vals(i)) >= 0.999);
};
const FACE_AXIS: Record<string, number> = { down: 1, up: 1, north: 2, south: 2, west: 0, east: 0 };

export function buildAtlas(palette: string[], colors?: Record<string, string>): AtlasBundle {
  const tex = texturesAvailable();
  const keys: string[] = [], keyIdx = new Map<string, number>();
  const tileOf = (k: string) => { let i = keyIdx.get(k); if (i === undefined) { i = keys.length; keys.push(k); keyIdx.set(k, i); } return i; };
  const raw = palette.map(state => {
    const st = parseState(state);
    const quads = quadsFor(st.name, st.props, tex, colors).map(q => ({ q, tile: tileOf(q.tint ? `${q.tex}${q.tint}` : q.tex) }));
    return { st, quads };
  });
  const grassTop = keyIdx.has("grass_block_top#91bd59") ? tileOf("grass_block_top#91bd59") : undefined;

  // 图集
  const perRow = Math.max(1, Math.ceil(Math.sqrt(keys.length)));
  const w = pow2(perRow * CELL), rows = Math.ceil(keys.length / (w / CELL)), h = pow2(Math.max(1, rows) * CELL);
  const png = new PNG({ width: w, height: h });
  const alphaOf: boolean[] = [];
  const tiles: TileRect[] = keys.map((k, i) => {
    const cx = (i % (w / CELL)) * CELL, cy = Math.floor(i / (w / CELL)) * CELL;
    const { px, alpha } = tilePixels(k);
    alphaOf[i] = alpha;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const sx = (x - PAD + TILE) % TILE, sy = (y - PAD + TILE) % TILE;
      const s = (sy * TILE + sx) * 4, d = ((cy + y) * w + cx + x) * 4;
      png.data[d] = px[s]; png.data[d + 1] = px[s + 1]; png.data[d + 2] = px[s + 2]; png.data[d + 3] = px[s + 3];
    }
    return { cx, cy };
  });

  const specs: PageSpec[] = raw.map(({ st, quads }) => {
    const info = blockInfo(st.name);
    const q: number[] = [];
    for (const { q: r, tile } of quads) {
      const t = tiles[tile];
      q.push(...r.p);
      for (let i = 0; i < 4; i++) q.push((t.cx + PAD + r.uv[i * 2]) / w, 1 - (t.cy + PAD + r.uv[i * 2 + 1]) / h);
      q.push(...r.n, r.cull ? FACES.indexOf(r.cull) : -1, tile, alphaOf[tile] ? 1 : 0);
    }
    const translucent = info.layer === "translucent";
    const anyAlpha = quads.some(x => alphaOf[x.tile]);
    // 六个方向都有完整且不透明的面 → 视为完整不透明方块
    const full = !translucent && FACES.every(f => quads.some(x => x.q.cull === f && !alphaOf[x.tile] && isFullFace(x.q)));
    const merge = st.name.endsWith("_leaves") ? "leaves" : st.name === "water" ? "water" : st.name === "lava" ? "lava" : /glass$/.test(st.name) ? st.name : undefined;
    return {
      layer: translucent ? "translucent" : anyAlpha && !full ? "cutout" : "opaque",
      q, full, merge, grassTop: st.name === "grass_block" ? grassTop : undefined,
      glow: glowOf(st.name, st.props) || undefined,
    };
  });
  const atlas = "data:image/png;base64," + PNG.sync.write(png).toString("base64");
  return { specs, tiles, atlas, atlasSize: [w, h] };
}
const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(n, 1)));
