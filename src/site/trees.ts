// 树木分割：原木按 26 邻域连通成「一棵树」，树叶用多源 BFS 归到最近的树干。
// 树冠连片时也能区分出每一棵，清除植被和「半截树」指标都用它，保证两者口径一致。
import { key, unkey } from "../core/world.js";
import { classify } from "./classify.js";

export const isLog = (n: string) => classify(n) === "log";
export const isLeaf = (n: string) => classify(n) === "leaves";

export interface Tree { id: number; logs: number[]; leaves: number[]; base: [number, number, number] }

/** blocks：候选植被方块（键 → 方块名）。返回每棵树的原木与树叶键 */
export function segmentTrees(blocks: Map<number, string>): Tree[] {
  const owner = new Map<number, number>(), trees: Tree[] = [];
  const N26: [number, number, number][] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) N26.push([dx, dy, dz]);
  for (const [k, n] of blocks) {
    if (!isLog(n) || owner.has(k)) continue;
    const t: Tree = { id: trees.length, logs: [k], leaves: [], base: unkey(k) };
    owner.set(k, t.id);
    for (let i = 0; i < t.logs.length; i++) {
      const [x, y, z] = unkey(t.logs[i]);
      if (y < t.base[1]) t.base = [x, y, z];
      for (const [dx, dy, dz] of N26) {
        const q = key(x + dx, y + dy, z + dz), m = blocks.get(q);
        if (m && isLog(m) && !owner.has(q)) { owner.set(q, t.id); t.logs.push(q); }
      }
    }
    trees.push(t);
  }
  // 多源 BFS：树叶归属最先到达的树（离哪棵树干近就属于哪棵）
  let frontier = trees.flatMap(t => t.logs);
  for (let step = 0; step < 8 && frontier.length; step++) {
    const next: number[] = [];
    for (const k of frontier) {
      const [x, y, z] = unkey(k), id = owner.get(k)!;
      for (const [dx, dy, dz] of N26) {
        const q = key(x + dx, y + dy, z + dz), m = blocks.get(q);
        if (!m || !isLeaf(m) || owner.has(q)) continue;
        owner.set(q, id); trees[id].leaves.push(q); next.push(q);
      }
    }
    frontier = next;
  }
  return trees;
}
