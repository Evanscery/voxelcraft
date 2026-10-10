import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { Dsl } from "../src/dsl/index.js";
import { loadSite } from "../src/site/site.js";
import { siteMetrics } from "../src/analyze/site.js";
import { parseState } from "../src/core/state.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });
const flat = (h = 5) => { const b = mk(); b.terrain({ rect: [[0, 0], [30, 30]], height: h, surface: "grass_block" }); return b; };

describe("场地操作", () => {
  it("grade：填到目标高度，外圈平滑过渡，统计填方", () => {
    const b = flat(5);
    const r = b.grade({ rect: [[10, 10], [14, 14]], y: 8, blend: 3 });
    expect(r.cut).toBe(0);
    expect(r.fill).toBeGreaterThanOrEqual(25 * 3);
    expect(parseState(b.get([12, 8, 12])!).name).toBe("grass_block");
    // 过渡带逐级下降
    const top = (x: number) => { for (let y = 20; y >= 0; y--) if (b.get([x, y, 12])) return y; return -1; };
    expect(top(15)).toBeLessThanOrEqual(8); expect(top(15)).toBeGreaterThan(5); expect(top(18)).toBe(5);
  });
  it("excavate 只挖不填", () => {
    const b = flat(5);
    const r = b.excavate({ rect: [[10, 10], [14, 14]], y: 3, blend: 0 });
    expect(r.fill).toBe(0); expect(r.cut).toBe(25 * 2);
    expect(b.get([12, 4, 12])).toBeNull();
  });
  it("clearVegetation 整棵清除树", () => {
    const b = flat(5);
    b.tree({ at: [15, 15], kind: "oak" });
    const r = b.clearVegetation({ rect: [[14, 14], [16, 16]] });
    expect(r.trees).toBe(1);
    for (let x = 5; x <= 25; x++) for (let z = 5; z <= 25; z++) for (let y = 6; y <= 20; y++) {
      const s = b.get([x, y, z]); if (s) expect(parseState(s).name).not.toMatch(/_log|_leaves/);
    }
  });
  it("clearVegetation 后离原木超过 6 格的残叶枯落，邻树的树冠保留", () => {
    const b = flat(5);
    b.tree({ at: [15, 15], kind: "oak" });
    b.tree({ at: [24, 15], kind: "oak" });
    b.asTerrain(() => b.fill([17, 11, 17], [18, 12, 18], "oak_leaves")); // 无树干的残叶团
    b.clearVegetation({ rect: [[14, 14], [16, 16]], margin: 1 });
    expect(b.get([17, 11, 17])).toBeNull();
    let kept = 0;
    for (let x = 20; x <= 28; x++) for (let z = 11; z <= 19; z++) for (let y = 6; y <= 16; y++) { const s = b.get([x, y, z]); if (s && /_leaves/.test(s)) kept++; }
    expect(kept).toBeGreaterThan(10);
  });
});

const SITE = "bench/sites/mountain-1.scan.json.gz";
describe.skipIf(!existsSync(SITE))("mountain-1 场地", () => {
  it("加载后地面高度与方块一致，指标初始为零", () => {
    const data = loadSite(SITE);
    const b = mk(); b.loadSite(data);
    expect(data.size).toEqual([128, 128]);
    for (const [x, z] of [[10, 100], [64, 64], [100, 40]]) {
      const g = b.siteY(x, z), s = b.get([x, g, z]);
      expect(s).not.toBeNull();
      expect(parseState(s!).name).not.toMatch(/leaves|log|water|air/);
    }
    const m = siteMetrics(b)!;
    expect(m.cut + m.fill).toBe(0);
    expect(m.trees.partial).toBe(0);
    expect(m.trees.original).toBeGreaterThan(10);
  });
  it("在树冠里放建筑会被记为半截树", () => {
    const data = loadSite(SITE);
    const b = mk(); b.loadSite(data);
    // 找一个有树的列，在树冠高度横穿一堵墙
    // 找一根树干，在树干中段横穿一块石墙
    let at: [number, number, number] | null = null;
    for (let i = 0; i < data.trees.length && !at; i++) {
      if (!data.trees[i]) continue;
      const x = i % 128, z = Math.floor(i / 128), g = b.siteY(x, z);
      if (/_log/.test(b.get([x, g + 2, z]) ?? "")) at = [x, g + 2, z];
    }
    const [x, y, z] = at!;
    b.fill([x - 1, y, z - 1], [x + 1, y + 1, z + 1], "stone_bricks");
    expect(siteMetrics(b)!.trees.partial).toBeGreaterThanOrEqual(1);
  });
});
