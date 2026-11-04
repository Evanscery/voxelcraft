import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { focalsFor } from "../src/analyze/focals.js";
import { analyze } from "../src/analyze/checks.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });
const name = (b: Dsl, x: number, y: number, z: number) => b.get([x, y, z])?.replace(/\[.*/, "").replace(/^minecraft:/, "") ?? null;

/** 小屋模板：原点在正面（南）中点，5×5，门在南墙 */
const hut = (b: Dsl) => b.prefab("hut", (b, v) => {
  b.fill([-2, 0, -4], [2, 3, 0], "oak_planks", { hollow: true });
  b.set([0, 1, 0], null); b.set([0, 2, 0], null);
  b.set([0, 4, -2], v.pick(["red_wool", "blue_wool", "yellow_wool", "lime_wool"]));
});

describe("prefab：定义一次、到处摆", () => {
  it("facing 让模板的正面（南）转向：朝东摆，门洞在东墙", () => {
    const b = mk(), h = hut(b);
    h.place({ at: [10, 0, 10], facing: "east" });
    expect(name(b, 10, 1, 10)).toBeNull();                    // 门洞（原点）
    expect(name(b, 9, 1, 10)).toBeNull();                     // 门内是室内（向西）
    expect(name(b, 10, 1, 11)).toBe("oak_planks");            // 门两边是东墙
    expect(name(b, 6, 1, 10)).toBe("oak_planks");             // 背墙在西
    expect(h.count).toBe(1);
  });
  it("变化按种子固定：同一脚本两次结果一样，不同落位有不同颜色", () => {
    const run = () => { const b = mk(), h = hut(b); for (let i = 0; i < 8; i++) h.place({ at: [i * 8, 0, 0] }); return b; };
    const a = run(), c = run();
    expect(JSON.stringify(a.world.toModel())).toBe(JSON.stringify(c.world.toModel()));
    const colors = new Set([...Array(8).keys()].map(i => name(a, i * 8, 4, -2)));
    expect(colors.size).toBeGreaterThan(1);
    expect((a.meta as any).prefabs).toEqual({ hut: 8 });
  });
});

describe("layout：落位点", () => {
  it("沿路两侧：每 every 格一对，离路 offset，面朝路", () => {
    const b = mk();
    const s = b.layout({ path: { points: [[0, 0], [40, 0]], every: 10, offset: 6 }, y: 0 });
    expect(s.length).toBe(8);
    for (const p of s) { expect(Math.abs(p.z)).toBe(6); expect(p.facing).toBe(p.z > 0 ? "north" : "south"); }
    // 拐弯：弧长连续计数，第二段的点面朝第二段
    const t = b.layout({ path: { points: [[0, 0], [20, 0], [20, 20]], every: 10, offset: 4, side: "right" }, y: 0 });
    expect(t.some(p => p.facing === "east" && p.x === 16)).toBe(true);
  });
  it("网格 / 环形 / 散布 + avoid", () => {
    const b = mk();
    expect(b.layout({ grid: { rect: [[0, 0], [40, 20]], every: [10, 10] }, y: 0 }).length).toBe(15);
    const ring = b.layout({ ring: { center: [0, 0], r: 20, count: 4 }, y: 0 });
    expect(ring.map(p => p.facing)).toEqual(["east", "south", "west", "north"]);
    const sc = b.layout({ scatter: { rect: [[0, 0], [60, 60]], count: 12, minDist: 10 }, avoid: [[[25, 25], [35, 35]]], y: 0 });
    for (const p of sc) for (const q of sc) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(10);
    expect(sc.some(p => p.x >= 23 && p.x <= 37 && p.z >= 23 && p.z <= 37)).toBe(false);
  });
  it("y 默认取地面 + 1；placeAll 一次摆完、不悬空", () => {
    const b = mk();
    b.fill([-10, 0, -10], [60, 0, 30], "grass_block");
    b.fill([30, 1, -10], [60, 2, 30], "dirt");
    const spots = b.layout({ path: { points: [[0, 10], [50, 10]], every: 12, offset: 7 } });
    expect(spots.find(p => p.x < 20)!.y).toBe(1);
    expect(spots.find(p => p.x > 32)!.y).toBe(3);
    expect(hut(b).placeAll(spots)).toBe(spots.length);
    expect(analyze(b).floating.blocks).toBe(0);
  });
});

describe("特写区域", () => {
  it("小作品不出特写；大作品自动挑最密处与最高处；b.focal 指定的优先", () => {
    const small = mk(); hut(small).place({ at: [0, 0, 0] });
    expect(focalsFor(small, analyze(small).building)).toEqual([]);
    const big = mk(), h = hut(big);
    h.placeAll(big.layout({ grid: { rect: [[0, 0], [120, 30]], every: [8, 10] }, y: 0 }));
    big.fill([100, 0, 0], [104, 40, 4], "stone_bricks");
    const f = focalsFor(big, analyze(big).building);
    expect(f.length).toBe(2);
    expect(f.some(x => x.max[1] > 30 && x.min[0] <= 100 && x.max[0] >= 104)).toBe(true);
    big.with({ offset: [5, 0, 0] }, () => big.focal("门", { at: [10, 2, 0], r: 6 }));
    expect(focalsFor(big, analyze(big).building)).toEqual([{ name: "门", min: [9, -4, -6], max: [21, 8, 6] }]);
  });
});

describe("variants：几种户型轮流摆", () => {
  it("按权重循环、相邻不同、结果固定", () => {
    const run = () => {
      const b = new Dsl({ isKnown: () => true, suggest: () => [] }), seen: string[] = [];
      const mkP = (n: string) => b.prefab(n, () => { seen.push(n); });
      const g = b.variants([mkP("a"), mkP("b"), mkP("c")], { weights: [3, 2, 1] });
      g.placeAll(Array.from({ length: 12 }, (_, i) => ({ x: i * 10, y: 0, z: 0, facing: "south" as const, i })));
      return seen;
    };
    const s = run();
    expect(s).toEqual(run());
    expect(s.filter(n => n === "a").length).toBe(6);
    expect(s.filter(n => n === "b").length).toBe(4);
    expect(s.filter(n => n === "c").length).toBe(2);
    for (let i = 1; i < 6; i++) expect(s[i]).not.toBe(s[i - 1]);
  });
});

describe("分区细节：注意力摊薄", () => {
  it("标了多个分区时，点名只有体块的那个区", async () => {
    const { districtStats, weakestDistrict } = await import("../src/analyze/focals.js");
    const b = new Dsl({ isKnown: () => true, suggest: () => [] });
    // 三个 10×10 区：前两个有楼梯、栏杆、灯笼和多种方块，第三个只有一块石砖体块
    for (const x0 of [0, 20]) {
      b.fill([x0, 0, 0], [x0 + 9, 3, 9], "bricks");
      b.fill([x0, 4, 0], [x0 + 9, 4, 9], "oak_stairs[facing=north]");
      b.fill([x0, 5, 0], [x0 + 9, 5, 0], "oak_fence");
      b.set([x0 + 2, 5, 5], "lantern"); b.set([x0, 1, 0], "oak_door"); b.set([x0 + 3, 2, 0], "glass_pane");
      b.fill([x0, 0, 9], [x0 + 9, 0, 9], "cobblestone");
    }
    b.fill([40, 0, 0], [49, 5, 9], "stone_bricks");
    b.focal("街区", [[0, 0, 0], [9, 8, 9]]); b.focal("广场", [[20, 0, 0], [29, 8, 9]]); b.focal("主殿", [[40, 0, 0], [49, 8, 9]]);
    const ds = districtStats(b, b.meta.focals);
    expect(ds.map(d => d.name)).toEqual(["街区", "广场", "主殿"]);
    expect(ds[2].detail).toBe(0);
    expect(ds[2].plain).toBe(true);
    expect(ds[0].plain).toBeFalsy();
    expect(weakestDistrict(ds)?.name).toBe("主殿");
  });
});
