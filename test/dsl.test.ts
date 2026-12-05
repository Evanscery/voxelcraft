import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { VoxelWorld } from "../src/core/world.js";
import { parseState } from "../src/core/state.js";
import { profile } from "../src/dsl/profile.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });
const at = (b: Dsl, x: number, y: number, z: number) => { const s = b.world.get(x, y, z); return s ? `${s.name}${JSON.stringify(s.props)}` : null; };

describe("方块状态与变换", () => {
  it("旋转 90° 时楼梯朝向随之旋转（东→南）", () => {
    const b = mk();
    b.with({ rotate: 90 }, b => b.set([1, 0, 0], "oak_stairs", { facing: "east" }));
    expect(b.world.get(0, 0, 1)?.props.facing).toBe("south");
  });
  it("x 镜像：east↔west，门铰链左右互换", () => {
    const b = mk();
    b.symmetric({ axis: "x", center: 5 }, b => { b.set([2, 0, 0], "oak_stairs", { facing: "east" }); b.set([2, 1, 0], "oak_door", { facing: "north", hinge: "left" }); });
    expect(b.world.get(8, 0, 0)?.props.facing).toBe("west");
    expect(b.world.get(8, 1, 0)?.props.hinge).toBe("right");
  });
  it("原木轴向在 90° 旋转下 x↔z", () => {
    const b = mk();
    b.with({ rotate: 90 }, b => b.set([0, 0, 0], "oak_log", { axis: "x" }));
    expect(b.world.get(0, 0, 0)?.props.axis).toBe("z");
  });
  it("finalize 计算楼梯外角形状（与 MC 规则一致）", () => {
    const b = mk();
    b.set([0, 0, 0], "oak_stairs", { facing: "north" });
    b.set([0, 0, -1], "oak_stairs", { facing: "west" }); // 背后是朝西的楼梯 → outer_left
    b.world.finalize();
    expect(b.world.get(0, 0, 0)?.props.shape).toBe("outer_left");
  });
  it("栅栏与相邻栅栏/实心方块连接", () => {
    const b = mk();
    b.set([0, 0, 0], "oak_fence"); b.set([1, 0, 0], "oak_fence"); b.set([0, 0, 1], "stone");
    b.world.finalize();
    const p = b.world.get(0, 0, 0)!.props;
    expect([p.east, p.south, p.west, p.north]).toEqual(["true", "true", "false", "false"]);
  });
});

describe("模型序列化", () => {
  it("toModel/fromModel 往返一致", () => {
    const b = mk();
    b.fill([-3, -2, -1], [4, 5, 6], "stone"); b.set([0, 10, 0], "oak_stairs[facing=east,half=top]");
    const w = VoxelWorld.fromModel(JSON.parse(JSON.stringify(b.world.toModel())));
    expect(w.size).toBe(b.world.size);
    expect(w.get(0, 10, 0)).toEqual(parseState("oak_stairs[facing=east,half=top]"));
  });
});

describe("屋顶", () => {
  for (const type of ["gable", "hip", "irimoya"] as const) {
    it(`${type}：关于中心对称、无悬空、不同屋脊方向结果互为转置`, () => {
      const bx = mk();
      bx.fill([0, 0, 0], [12, 0, 8], "stone");
      bx.roof({ rect: [[0, 0], [12, 8]], y: 1, type, ridge: "x", pitch: 0.8, material: "oak" });
      const bz = mk();
      bz.fill([0, 0, 0], [8, 0, 12], "stone");
      bz.roof({ rect: [[0, 0], [8, 12]], y: 1, type, ridge: "z", pitch: 0.8, material: "oak" });
      expect(analyze(bx).floating.blocks).toBe(0);
      expect(analyze(bx).symmetry.x).toBe(1);
      expect(analyze(bx).symmetry.z).toBe(1);
      // 转置后方块名应完全一致
      for (const [k] of bx.world.blocks) {
        const z = (k % 4096) - 2048, y = (Math.floor(k / 4096) % 4096) - 2048, x = Math.floor(k / 4096 / 4096) - 2048;
        expect(bz.world.get(z, y, x)?.name).toBe(bx.world.get(x, y, z)?.name);
      }
    });
  }
  for (const style of ["tang", "song", "japanese", "ming", "qing"] as const) {
    it(`举折 ${style}：对称、无悬空、翼角 + 椽子不破坏对称`, () => {
      const b = mk();
      b.room({ rect: [[0, 0], [20, 14]], y: 1, height: 6, wall: "white_concrete" });
      b.roof({ rect: [[0, 0], [20, 14]], y: 7, type: "irimoya", style, overhang: 4, material: "deepslate_tile", fascia: "stripped_spruce_log", rafters: true, cornerLift: 2 });
      const a = analyze(b);
      expect(a.floating.blocks).toBe(0);
      expect(a.symmetry.x).toBe(1);
      expect(a.symmetry.z).toBe(1);
      expect(b.issues.filter(i => i.type !== "info")).toEqual([]);
    });
  }
  it("双坡：山墙封住墙顶与屋面之间", () => {
    const b = mk();
    b.room({ rect: [[0, 0], [8, 6]], y: 1, height: 3, wall: "stone" });
    b.roof({ rect: [[0, 0], [8, 6]], y: 4, type: "gable", ridge: "x", pitch: 1, material: "oak", gableBlock: "white_wool" });
    expect(b.world.get(0, 4, 3)?.name).toBe("white_wool");
  });
});

describe("举折剖面", () => {
  it("各风格、各跨度：单调不降、相邻只差一级、首格高度为 0", () => {
    for (const style of ["tang", "song", "japanese", "ming", "qing", "auto"] as const)
      for (const cells of [3, 6, 9, 12, 16, 24, 40]) for (const start of [1, 2, 4]) {
        const p = profile({ cells, style, zones: { start } });
        expect(p.segs.length).toBe(cells);
        expect(p.violations).toEqual([]);
        expect(p.heights[0]).toBe(0);
        for (let i = 1; i < cells; i++) expect(p.heights[i]).toBeGreaterThanOrEqual(p.heights[i - 1]);
      }
  });
  it("明清比唐宋更高耸；总高接近目标", () => {
    const h = (style: any) => profile({ cells: 16, style, zones: { start: 4 } }).total;
    expect(h("qing")).toBeGreaterThan(h("song"));
    expect(h("ming")).toBeGreaterThan(h("tang"));
    const p = profile({ cells: 16, style: "auto", zones: { start: 4 }, rise: 8 });
    expect(Math.abs(p.total - 8)).toBeLessThanOrEqual(0.5);
  });
  it("自定义屋段跳级时报告骨折", () => {
    expect(profile({ cells: 4, segs: [1, 2, 5, 5] }).violations).toEqual([2]);
  });
});

describe("推广构件", () => {
  it("拱桥：对称、无悬空、中央最高", () => {
    const b = mk();
    b.fill([-3, 0, -2], [3, 4, -1], "stone"); b.fill([-3, 0, 17], [3, 4, 18], "stone");
    const r = b.bridge({ from: [0, 0], to: [0, 16], y: 4, width: 3, rise: 4 })!;
    expect(r.topY).toBeGreaterThan(5);
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.symmetry.z).toBe(1);
  });
  it("崖壁剖面：单调、端点正确、中段最陡", () => {
    const f = mk().cliffProfile({ height: 12, width: 10 });
    expect(f(-1)).toBe(0); expect(f(10)).toBe(12);
    let prev = -1, maxStep = 0, at = 0;
    for (let d = 0; d <= 10; d++) { expect(f(d)).toBeGreaterThanOrEqual(prev); if (f(d) - prev > maxStep && d > 0) { maxStep = f(d) - prev; at = d; } prev = f(d); }
    expect(at).toBeGreaterThan(2); expect(at).toBeLessThan(9);
  });
  it("望柱栏杆、础石、地板纹样、斗栱", () => {
    const b = mk();
    b.floor({ rect: [[0, 0], [8, 8]], y: 0, block: "spruce_planks", pattern: "border", alt: "dark_oak_planks" });
    expect(b.world.get(0, 0, 4)?.name).toBe("dark_oak_planks");
    expect(b.world.get(4, 0, 4)?.name).toBe("spruce_planks");
    b.railing({ path: [[0, 0], [8, 0]], y: 1, style: "balustrade", block: "spruce_fence" });
    expect(b.world.get(0, 1, 0)?.name).toBe("stripped_spruce_log"); expect(b.world.get(0, 2, 0)?.name).toBe("stripped_spruce_log");
    expect(b.world.get(1, 2, 0)?.name).toBe("stripped_spruce_log"); expect(b.world.get(1, 1, 0)?.name).toBe("spruce_fence");
    b.pillar({ at: [4, 4], bottom: 1, top: 5, block: "oak_log", base: "stone" });
    expect(b.world.get(4, 1, 4)?.name).toBe("stone");
    expect(b.world.get(4, 2, 4)?.name).toBe("oak_log");
    b.corbels({ rect: [[2, 2], [6, 6]], y: 6, block: "oak_stairs", depth: 2, every: 4, style: "bracket" });
    expect(b.world.get(1, 7, 0)?.name).toBe("oak_stairs");
  });
  it("地被只长在草方块上", () => {
    const b = mk();
    b.terrain({ rect: [[0, 0], [20, 20]], height: 3, surface: "grass_block" });
    b.fill([0, 3, 0], [20, 3, 5], "stone");
    const n = b.groundCover({ rect: [[0, 0], [20, 20]], density: 0.5 });
    expect(n).toBeGreaterThan(20);
    for (let x = 0; x <= 20; x++) for (let z = 0; z <= 5; z++) expect(b.world.get(x, 4, z) ?? null).toBeNull();
  });
});

describe("结构与地形", () => {
  it("bottom:'ground' 的柱子落到坡地并被判定为落地", () => {
    const b = mk();
    b.terrain({ rect: [[0, 0], [10, 10]], height: (_x, z) => 10 - z });
    const ps = b.pillarGrid({ xs: [2, 8], zs: [2, 8], top: 15 });
    expect(ps.map(p => p.bottom).sort()).toEqual([2, 2, 8, 8]);
    expect(analyze(b).pillars.ungrounded).toBe(0);
  });
  it("tieBeams 只连接该高度存在的柱子", () => {
    const b = mk();
    b.terrain({ rect: [[0, 0], [10, 10]], height: (x) => (x < 5 ? 8 : 2) });
    const ps = b.pillarGrid({ xs: [2, 5, 8], zs: [3], top: 12, block: "oak_log" });
    b.tieBeams({ pillars: ps, levels: [5], block: "oak_planks", dirs: ["x"] });
    expect(b.world.get(3, 5, 3)?.name).not.toBe("oak_planks"); // x=2 的柱子在 y=5 还埋在地里，贯不应连过去
    expect(b.world.get(6, 5, 3)?.name).toBe("oak_planks");
  });
  it("树只种在地形上：屋檐下的树不会被种到屋顶上，冲突时跳过并报告", () => {
    const b = mk();
    b.terrain({ rect: [[0, 0], [30, 30]], height: 5, surface: "grass_block" });
    b.room({ rect: [[8, 8], [20, 20]], y: 6, height: 4, wall: "stone" });
    b.roof({ rect: [[8, 8], [20, 20]], y: 10, type: "hip", overhang: 3, material: "oak" });
    expect(b.tree({ at: [6, 14], kind: "oak" })).toBe(false); // 在屋檐下
    expect(b.issues.some(i => i.type === "tree_blocked")).toBe(true);
    const planted = b.forest({ rect: [[0, 0], [30, 30]], count: 6, minDist: 4 });
    for (const [x, z] of planted) expect(Math.min(Math.abs(x - 14), Math.abs(z - 14))).toBeGreaterThan(6);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("未知方块给出行号和候选", () => {
    const b = new Dsl({ isKnown: n => n !== "hiwada", suggest: () => ["spruce_planks"] });
    b.set([0, 0, 0], "hiwada");
    expect(b.issues[0].message).toContain("spruce_planks");
  });
});

describe("方块 id 校验（游戏里不存在的 id 会变成空气）", () => {
  it("没有贴图缓存也用内置原版列表校验", async () => {
    const { VANILLA_BLOCKS_1_21_1 } = await import("../src/core/vanilla-blocks.js");
    const known = new Set(VANILLA_BLOCKS_1_21_1);
    expect(known.has("waxed_cut_copper_stairs")).toBe(true);
    for (const bad of ["waxed_cut_copper_planks", "waxed_copper_block_stairs", "waxed_copper_block_planks"]) expect(known.has(bad)).toBe(false);
  });
  it("屋顶材质按族推出真实存在的楼梯/台阶：铜块 → cut_copper，bricks → brick；没有就报出来", async () => {
    const { VANILLA_BLOCKS_1_21_1 } = await import("../src/core/vanilla-blocks.js");
    const known = new Set(VANILLA_BLOCKS_1_21_1);
    const roofBlocks = (material: string) => {
      const b = new Dsl({ isKnown: n => known.has(n), suggest: () => [] });
      b.roof({ rect: [[0, 0], [8, 6]], y: 1, type: "gable", ridge: "x", pitch: 0.8, material });
      const names = new Set<string>();
      for (const id of b.world.blocks.values()) names.add(parseState(b.world.palette[id]).name);
      return { names, issues: b.issues };
    };
    const cu = roofBlocks("waxed_copper_block");
    expect(cu.names.has("waxed_cut_copper_stairs")).toBe(true);
    for (const n of cu.names) expect(known.has(n)).toBe(true);
    expect(cu.issues.filter(i => i.type === "unknown_block")).toEqual([]);
    expect(roofBlocks("bricks").names.has("brick_stairs")).toBe(true);
    const none = roofBlocks("glowstone");
    expect(none.issues.some(i => i.message.includes("glowstone"))).toBe(true);
    for (const n of none.names) expect(known.has(n)).toBe(true);
  });
});
