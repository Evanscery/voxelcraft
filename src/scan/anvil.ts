// 存档导入：直接读世界存档的 .mca 区域文件，裁出一块扫描体积（无需任何 mod；玩家指向存档目录即可）。
import { AnvilArea } from "../site/anvil.js";
import { classify } from "../site/classify.js";
import { parseState } from "../core/state.js";
import { DATA_VERSION_1_21_1, emptyVolume, paletteId, trimY, type Volume } from "./format.js";

/**
 * rect 为世界坐标 [[x0,z0],[x1,z1]]（含两端）。y 取 -64..319，再去掉上方空层；
 * 地下只保留到全区最低地面以下 below 格（默认 16），整座山的岩体不必进扫描。
 */
export function scanAnvil(regionDir: string, rect: [[number, number], [number, number]],
  meta: { name: string; version?: string; seed?: string; biome?: string }, below = 16): Volume {
  const A = new AnvilArea(regionDir);
  const [[x0, z0], [x1, z1]] = rect, W = x1 - x0 + 1, D = z1 - z0 + 1;
  // 先逐列找地面，定出 y 范围
  let minG = Infinity, maxT = -Infinity;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let y = 319;
    for (; y > -64; y--) {
      const s = A.get(x0 + x, y, z0 + z);
      if (!s) continue;
      const c = classify(parseState(s).name);
      if (c === "air") continue;
      if (y > maxT) maxT = y;
      if (c === "ground" || c === "solid") break;
    }
    minG = Math.min(minG, y);
  }
  const yLo = Math.max(-64, minG - below), yHi = Math.max(yLo, maxT);
  const v = emptyVolume({
    name: meta.name, mc: meta.version ?? "1.21.1", dataVersion: DATA_VERSION_1_21_1, dimension: "minecraft:overworld",
    origin: [x0, yLo, z0], size: [W, yHi - yLo + 1, D], scanner: { id: "anvil" }, seed: meta.seed, biome: meta.biome,
    scannedAt: new Date().toISOString(),
  });
  const cache = new Map<string, number>();
  for (let y = yLo; y <= yHi; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const s = A.get(x0 + x, y, z0 + z);
    if (!s || /:(cave_|void_)?air$/.test(s)) continue;
    v.idx[((y - yLo) * D + z) * W + x] = paletteId(v, s, cache);
  }
  return trimY(v);
}
