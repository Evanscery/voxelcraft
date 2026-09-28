// 场地（Site）：从游戏存档裁出的一块真实地形，作为建筑的基地。
// 与未来「mod 扫描数据」同构：方块（局部 x/z，从 0 开始；y 保持世界坐标）+ 原始地面高度图 + 水体/植被掩码 + 来源信息。
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { VoxelWorld, type ModelData } from "../core/world.js";
import { parseState } from "../core/state.js";
import { AnvilArea } from "./anvil.js";

export interface SiteData {
  format: "voxelcraft-site@1";
  name: string;
  source: { version: string; seed?: string; biome?: string; /** 局部 (0,0) 对应的世界坐标 */ world: [number, number] };
  size: [number, number];
  /** 原始地面高度（不含树木、草、水），索引 z*W+x */
  ground: number[];
  /** 水面高度（无水为 -999） */
  water: number[];
  /** 该列有树（原木/树叶）为 1 */
  trees: number[];
  model: ModelData;
}

// 不算「地面」的自然方块：植被、水、雪层
const NOT_GROUND = /(_log|_wood|_leaves|_stem|_hyphae|mushroom_block|bee_nest|vine|_petals|short_grass|tall_grass|fern|_sapling|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily|bush|berry|sugar_cane|bamboo|kelp|seagrass|dead_bush|snow$|water|lava|air|moss_carpet|glow_lichen|cocoa|propagule|hanging_roots|pointed_dripstone)/;
export const isNaturalGround = (name: string) => !NOT_GROUND.test(name);
export const isVegetation = (name: string) => /(_log|_wood|_leaves|bee_nest|vine|cocoa|propagule)$/.test(name) || /_leaves|_log$/.test(name);

/** 从存档裁出一块场地。rect 为世界坐标 [[x0,z0],[x1,z1]]（含两端） */
export function extractSite(regionDir: string, rect: [[number, number], [number, number]], meta: { name: string; version: string; seed?: string; biome?: string }): SiteData {
  const A = new AnvilArea(regionDir);
  const [[x0, z0], [x1, z1]] = rect, W = x1 - x0 + 1, D = z1 - z0 + 1;
  const ground = new Array<number>(W * D), water = new Array<number>(W * D).fill(-999), trees = new Array<number>(W * D).fill(0), top = new Array<number>(W * D);
  const nameAt = (x: number, y: number, z: number) => parseState(A.get(x, y, z) ?? "minecraft:air").name;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let y = 319, t = -999;
    for (; y > -64; y--) {
      const n = nameAt(x0 + x, y, z0 + z);
      if (n === "air" || n === "cave_air") continue;
      if (t === -999) t = y;
      if (n === "water" && water[z * W + x] === -999) water[z * W + x] = y;
      if (/_log$|_leaves$/.test(n)) trees[z * W + x] = 1;
      if (isNaturalGround(n)) break;
    }
    ground[z * W + x] = y; top[z * W + x] = t;
  }
  const g = (x: number, z: number) => ground[Math.max(0, Math.min(D - 1, z)) * W + Math.max(0, Math.min(W - 1, x))];
  const w = new VoxelWorld();
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || z === 0 || x === W - 1 || z === D - 1;
    // 地表以下只保留一层壳（邻列最低地面再往下 4 格）；边缘列厚一些（8 格），剖面随地形起伏，
    // 不把整座山的岩体都搬进来（否则四视图被石头剖面占满、方块数也翻倍）
    const lo = Math.min(g(x, z), g(x + 1, z), g(x - 1, z), g(x, z + 1), g(x, z - 1)) - (edge ? 8 : 4);
    for (let y = lo; y <= top[z * W + x]; y++) {
      const s = A.get(x0 + x, y, z0 + z);
      if (!s || /:(cave_)?air$/.test(s)) continue;
      w.set(x, y, z, s);
    }
  }
  return {
    format: "voxelcraft-site@1", name: meta.name,
    source: { version: meta.version, seed: meta.seed, biome: meta.biome, world: [x0, z0] },
    size: [W, D], ground, water, trees, model: w.toModel(),
  };
}

export function saveSite(site: SiteData, file: string) {
  const json = JSON.stringify(site);
  writeFileSync(file, file.endsWith(".gz") ? gzipSync(json) : json);
}
export function loadSite(file: string): SiteData {
  const raw = readFileSync(file);
  return JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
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
