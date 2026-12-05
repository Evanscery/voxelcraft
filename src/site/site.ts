// 场地（Site）：游戏扫描（voxelcraft-scan@1 / 蓝图 / 存档）派生出的一块真实地形，作为建筑的基地。
// 方块（局部 x/z，从 0 开始；y 保持世界坐标）+ 原始地面高度图 + 液体/植被掩码 + 来源信息。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { VoxelWorld, type ModelData } from "../core/world.js";
import { parseState } from "../core/state.js";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { classify, registerBlockHints, type BlockHint } from "./classify.js";
import { decodeScan, type Volume } from "../scan/format.js";
import { scanAnvil } from "../scan/anvil.js";
import { formatForFile } from "../blueprint/registry.js";
export { isNaturalGround, isVegetation } from "./classify.js";

export interface SiteData {
  format: "voxelcraft-site@1";
  name: string;
  source: { version: string; seed?: string; biome?: string; /** 局部 (0,0) 对应的世界坐标 */ world: [number, number]; scanner?: string; mods?: string[];
    /** 扫描框的世界 y 范围 [min, max]（导出蓝图时让蓝图范围与游戏里的选区一致） */ y?: [number, number];
    /** 扫描时游戏导出的目录（voxelcraft-catalog@1）的绝对路径：这局游戏有哪些方块、质量、升力 */ catalog?: string };
  size: [number, number];
  /** 原始地面高度（不含树木、草、液体），索引 z*W+x */
  ground: number[];
  /** 液体表面高度（水、岩浆或模组液体；无为 -999） */
  water: number[];
  /** 该列有树（原木/树叶）为 1 */
  trees: number[];
  model: ModelData;
  /** 扫描调色板提供的分类提示（tags/液体/地图色），加载时登记到 classify */
  hints?: [string, BlockHint][];
}

/** 由扫描体积派生场地：逐列找天然地面、液面、树；渲染/建造用的方块只保留地表以下一层壳。y 为世界坐标 */
export function deriveSite(v: Volume, name = v.meta.name): SiteData {
  const [W, H, D] = v.meta.size, [ox, oy, oz] = v.meta.origin;
  const hints: [string, BlockHint][] = [];
  const colors: Record<string, string> = {};
  for (const p of v.palette) {
    const st = parseState(p.state);
    if (p.tags || p.fluid || p.color) hints.push([st.name, { tags: p.tags, fluid: p.fluid, color: p.color }]);
    if (p.color && st.name.includes(":")) colors[st.name] = p.color;
  }
  registerBlockHints(hints);
  const names = v.palette.map(p => parseState(p.state).name);
  const at = (x: number, y: number, z: number) => v.idx[(y * D + z) * W + x];
  const ground = new Array<number>(W * D), water = new Array<number>(W * D).fill(-999), trees = new Array<number>(W * D).fill(0), top = new Array<number>(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let y = H - 1, t = -999;
    for (; y >= 0; y--) {
      const id = at(x, y, z);
      if (id === 0) continue;
      const n = names[id], c = classify(n);
      if (c === "air") continue;
      if (t === -999) t = y;
      if ((c === "fluid" || v.palette[id].state.includes("waterlogged=true")) && water[z * W + x] === -999) water[z * W + x] = y + oy;
      if (c === "log" || c === "leaves") trees[z * W + x] = 1;
      if (c === "ground" || c === "solid") break;
    }
    ground[z * W + x] = y + oy; top[z * W + x] = t === -999 ? -999 : t + oy;
  }
  const g = (x: number, z: number) => ground[Math.max(0, Math.min(D - 1, z)) * W + Math.max(0, Math.min(W - 1, x))];
  const w = new VoxelWorld();
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || z === 0 || x === W - 1 || z === D - 1;
    // 地表以下只保留一层壳（邻列最低地面再往下 4 格）；边缘列厚一些（8 格），剖面随地形起伏，
    // 不把整座山的岩体都搬进来（否则四视图被石头剖面占满、方块数也翻倍）
    const lo = Math.max(oy, Math.min(g(x, z), g(x + 1, z), g(x - 1, z), g(x, z + 1), g(x, z - 1)) - (edge ? 8 : 4));
    for (let y = lo; y <= top[z * W + x]; y++) {
      const id = at(x, y - oy, z);
      if (id === 0 || classify(names[id]) === "air") continue;
      w.set(x, y, z, v.palette[id].state);
    }
  }
  const model = w.toModel();
  if (Object.keys(colors).length) model.colors = colors;
  const mods = [...new Set(names.filter(n => n.includes(":")).map(n => n.slice(0, n.indexOf(":"))))].sort();
  return {
    format: "voxelcraft-site@1", name,
    source: { version: v.meta.mc ?? "1.21.1", seed: v.meta.seed, biome: v.meta.biome, world: [ox, oz], y: [oy, oy + H - 1], scanner: v.meta.scanner.id, ...(mods.length ? { mods } : {}), ...(v.meta.catalog ? { catalog: v.meta.catalog } : {}) },
    size: [W, D], ground, water, trees, model, ...(hints.length ? { hints } : {}),
  };
}

/** 从存档裁出一块场地。rect 为世界坐标 [[x0,z0],[x1,z1]]（含两端） */
export function extractSite(regionDir: string, rect: [[number, number], [number, number]], meta: { name: string; version: string; seed?: string; biome?: string }): SiteData {
  return deriveSite(scanAnvil(regionDir, rect, meta));
}

/** 内置场地名 → 文件（bench/sites/<name>.scan.json.gz，旧的 .site.json.gz 兼容） */
export function builtinSite(name: string, root = PLUGIN_ROOT): string {
  const dir = join(root, "bench", "sites");
  return [`${name}.scan.json.gz`, `${name}.site.json.gz`].map(f => join(dir, f)).find(f => existsSync(f)) ?? join(dir, `${name}.scan.json.gz`);
}
/** 仓库根：从本文件向上找含 bench/sites 的目录（源码 src/site/ 与打包后 dist/ 深度不同） */
const PLUGIN_ROOT = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 4 && !existsSync(join(d, "bench", "sites")); i++) d = dirname(d);
  return d;
})();

export function saveSite(site: SiteData, file: string) {
  const json = JSON.stringify(site);
  writeFileSync(file, file.endsWith(".gz") ? gzipSync(json) : json);
}
/** 读场地：voxelcraft-scan@1（游戏扫描）、旧 voxelcraft-site@1，或任一已注册的蓝图格式（.litematic/.schem/.nbt/.blueprint） */
export function loadSite(file: string): SiteData {
  const raw = readFileSync(file);
  const fmt = formatForFile(file);
  let site: SiteData;
  if (fmt?.read) site = deriveSite(fmt.read(raw, { name: basename(file).replace(/\..*$/, "") }));
  else {
    const j = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8"));
    site = j.format === "voxelcraft-scan@1" ? deriveSite(decodeScan(j)) : j;
  }
  if (site.hints) registerBlockHints(site.hints);
  // 扫描里记的目录路径相对扫描文件
  if (site.source?.catalog && !isAbsolute(site.source.catalog)) site.source.catalog = resolve(dirname(file), site.source.catalog);
  return site;
}

/** 场地的文字摘要：高差、坡度分布、平缓候选区、植被、水体、下坡方向（给 AI 选址用） */
export function siteSummary(s: SiteData) {
  const [W, D] = s.size, G = (x: number, z: number) => s.ground[z * W + x];
  const slope = (x: number, z: number) => {
    let m = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx >= 0 && nz >= 0 && nx < W && nz < D) m = Math.max(m, Math.abs(G(x, z) - G(nx, nz)));
    }
    return m;
  };
  let gentle = 0, steep = 0, cliff = 0, treeCols = 0, waterCols = 0;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const sl = slope(x, z);
    if (sl <= 1) gentle++; else if (sl >= 4) cliff++; else if (sl >= 2) steep++;
    treeCols += s.trees[z * W + x]; waterCols += s.water[z * W + x] > -999 ? 1 : 0;
  }
  const n = W * D, pct = (v: number) => Math.round((v / n) * 100);
  // 平缓候选区：24×24 窗口里高差最小的几处（不含水）
  const win = 24, cands: { rect: [[number, number], [number, number]]; y: [number, number]; relief: number }[] = [];
  for (let z = 0; z + win <= D; z += 8) for (let x = 0; x + win <= W; x += 8) {
    let lo = Infinity, hi = -Infinity, wet = 0;
    for (let dz = 0; dz < win; dz++) for (let dx = 0; dx < win; dx++) {
      const h = G(x + dx, z + dz); lo = Math.min(lo, h); hi = Math.max(hi, h);
      if (s.water[(z + dz) * W + x + dx] > -999) wet++;
    }
    if (wet < win * win * 0.1) cands.push({ rect: [[x, z], [x + win - 1, z + win - 1]], y: [lo, hi], relief: hi - lo });
  }
  cands.sort((a, b) => a.relief - b.relief);
  const flat: typeof cands = [];
  for (const c of cands) if (flat.length < 5 && flat.every(f => Math.abs(f.rect[0][0] - c.rect[0][0]) >= win || Math.abs(f.rect[0][1] - c.rect[0][1]) >= win)) flat.push(c);
  // 整体下坡方向：四条边的平均地面高度，最低的一边即视野开阔的方向
  const edgeAvg = (f: (i: number) => number, len: number) => Math.round(Array.from({ length: len }, (_, i) => f(i)).reduce((a, c) => a + c, 0) / len);
  const edges = { north: edgeAvg(i => G(i, 0), W), south: edgeAvg(i => G(i, D - 1), W), west: edgeAvg(i => G(0, i), D), east: edgeAvg(i => G(W - 1, i), D) };
  const downhill = (Object.entries(edges) as [string, number][]).sort((a, b) => a[1] - b[1])[0][0];
  return {
    name: s.name, size: [W, D], source: s.source,
    ground: { min: Math.min(...s.ground), max: Math.max(...s.ground) },
    edgeAvgY: edges, downhill,
    slopes: { gentle_pct: pct(gentle), steep_pct: pct(steep), cliff_pct: pct(cliff) },
    tree_cover_pct: pct(treeCols), water_pct: pct(waterCols),
    flatCandidates: flat,
  };
}
