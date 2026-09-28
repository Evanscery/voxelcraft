// Node 端：为模型用到的方块生成渲染规格 + 贴图图集（PNG data URL）。
// 图集每格 32px，16px 贴图居中并向四周环绕扩展 8px，mipmap 时不会串色。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { blockInfo } from "../core/blocks.js";
import { parseState } from "../core/state.js";
import { FACES, type Faces, resolveFaces, texturesAvailable } from "../core/textures.js";
import { textureDir } from "../textures/fetch-vanilla.js";

export const CELL = 32, TILE = 16, PAD = 8;

export interface TileRect { cx: number; cy: number } // 图集中格子的像素原点
export interface PageSpec { shape: string; layer: string; props: Record<string, string>; faces: Record<string, number>; grassy?: boolean }
export interface AtlasBundle { specs: PageSpec[]; tiles: TileRect[]; atlas: string; atlasSize: [number, number] }

const FALLBACK: Record<string, string> = {
  chest: "#a0722a", bell: "#e0b030", campfire: "#6b4a2a", bed: "#b03030", sign: "#b8945f", banner: "#e8e8e8",
  button: "#8a8a8a", pressure_plate: "#9a9a9a", head: "#6a8a5a", pot: "#b06a4a", candle: "#e8d8b0", torch: "#f0c040",
};
function fallbackColor(name: string): string {
  for (const [k, c] of Object.entries(FALLBACK)) if (name.includes(k)) return c;
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `#${(0x606060 + (h & 0x7f7f7f)).toString(16).padStart(6, "0").slice(-6)}`;
}

const pngCache = new Map<string, PNG | null>();
function loadPng(name: string): PNG | null {
  if (pngCache.has(name)) return pngCache.get(name)!;
  let p: PNG | null = null;
  try { p = PNG.sync.read(readFileSync(join(textureDir(), `${name}.png`))); } catch { p = null; }
  pngCache.set(name, p);
  return p;
}

/** 把贴图键解码为 16×16 RGBA 像素 */
function tilePixels(keyStr: string): Uint8Array {
  const out = new Uint8Array(TILE * TILE * 4);
  if (keyStr.startsWith("color:")) {
    const c = parseInt(keyStr.slice(6), 16);
    for (let i = 0; i < TILE * TILE; i++) {
      const n = ((i * 7919) % 23) - 11; // 轻微噪点，避免纯色太假
      out[i * 4] = clamp(((c >> 16) & 255) + n); out[i * 4 + 1] = clamp(((c >> 8) & 255) + n); out[i * 4 + 2] = clamp((c & 255) + n); out[i * 4 + 3] = 255;
    }
    return out;
  }
  const m = /^([a-z0-9_]+)(\+overlay)?(#[0-9a-f]{6})?$/.exec(keyStr)!;
  const base = loadPng(m[1]);
  const tint = m[3] ? parseInt(m[3].slice(1), 16) : null;
  const copy = (src: PNG, t: number | null, over: boolean) => {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const s = (y * src.width + x) * 4, d = (y * TILE + x) * 4;
      let r = src.data[s], g = src.data[s + 1], bl = src.data[s + 2];
      const a = src.data[s + 3];
      if (t !== null) { r = (r * ((t >> 16) & 255)) / 255; g = (g * ((t >> 8) & 255)) / 255; bl = (bl * (t & 255)) / 255; }
      if (over) { if (a < 128) continue; out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = 255; }
      else { out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = a; }
    }
  };
  if (base) copy(base, m[2] ? null : tint, false);
  if (m[2]) { const ov = loadPng("grass_block_side_overlay"); if (ov) copy(ov, 0x7fb238, true); }
  return out;
}
const clamp = (v: number) => Math.max(0, Math.min(255, v));

export function buildAtlas(palette: string[]): AtlasBundle {
  const tex = texturesAvailable();
  const keys: string[] = [], keyIdx = new Map<string, number>();
  const tileOf = (k: string) => { let i = keyIdx.get(k); if (i === undefined) { i = keys.length; keys.push(k); keyIdx.set(k, i); } return i; };
  const specs: PageSpec[] = palette.map(state => {
    const st = parseState(state), info = blockInfo(st.name);
    let faces: Faces | null = tex ? resolveFaces(st.name, st.props) : null;
    let shape: string = info.shape;
    if (!faces) {
      const c = `color:${fallbackColor(st.name).slice(1)}`;
      faces = { up: c, down: c, north: c, south: c, east: c, west: c };
      if (tex) shape = "fallback"; // 有贴图库但此方块无法渲染（告示牌、床等）：画个小方块示意
    }
    const f: Record<string, number> = {};
    for (const face of FACES) f[face] = tileOf(faces[face] || "color:ff00ff");
    return { shape, layer: info.layer, props: st.props, faces: f, grassy: st.name === "grass_block" || undefined };
  });
  const perRow = Math.max(1, Math.ceil(Math.sqrt(keys.length)));
  const w = pow2(perRow * CELL), rows = Math.ceil(keys.length / (w / CELL)), h = pow2(Math.max(1, rows) * CELL);
  const png = new PNG({ width: w, height: h });
  const tiles: TileRect[] = keys.map((k, i) => {
    const cx = (i % (w / CELL)) * CELL, cy = Math.floor(i / (w / CELL)) * CELL;
    const px = tilePixels(k);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const sx = (x - PAD + TILE) % TILE, sy = (y - PAD + TILE) % TILE;
      const s = (sy * TILE + sx) * 4, d = ((cy + y) * w + cx + x) * 4;
      png.data[d] = px[s]; png.data[d + 1] = px[s + 1]; png.data[d + 2] = px[s + 2]; png.data[d + 3] = px[s + 3];
    }
    return { cx, cy };
  });
  const atlas = "data:image/png;base64," + PNG.sync.write(png).toString("base64");
  return { specs, tiles, atlas, atlasSize: [w, h] };
}
const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(n, 1)));
