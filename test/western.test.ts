import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { archMask } from "../src/dsl/western.js";

const mk = (style?: string) => { const b = new Dsl({ isKnown: () => true, suggest: () => [] }); if (style) b.style(style); return b; };
const flat = (b: Dsl, h = 0, r = 24) => b.terrain({ rect: [[-r, -r], [r, r]], height: h, surface: "grass_block" });
const name = (b: Dsl, x: number, y: number, z: number) => b.world.get(x, y, z)?.name ?? null;

describe("风格", () => {
  it("预设切换缺省材料；对象覆盖单个字段；未知风格报错", () => {
    const b = mk();
    expect(b.st.name).toBe("generic");
    b.style("gothic");
    b.pillar({ at: [0, 0], top: 3, bottom: 0 });
    expect(name(b, 0, 2, 0)).toBe("polished_deepslate");
    b.style({ post: "quartz_pillar" });
    expect(b.st.roof).toBe("deepslate_tile");
    b.pillar({ at: [2, 0], top: 3, bottom: 0 });
    expect(name(b, 2, 2, 0)).toBe("quartz_pillar");
    expect(() => b.style("baroque")).toThrow(/可选/);
  });
  it("hall 跟随风格：哥特无斗栱、直坡深灰瓦、玻璃窗；和式有斗栱与障子", () => {
    for (const [style, roofMat, glass] of [["gothic", "deepslate_tile", true], ["japanese", "blackstone", false]] as const) {
      const b = mk(style); flat(b, 0, 30);
      b.hall({ rect: [[-8, -5], [8, 5]], y: 2, height: 7 });
      const names = new Set([...b.world.blocks.values()].map(id => b.world.stateOf(id).name));
      expect([...names].some(n => n.startsWith(roofMat))).toBe(true);
      expect(names.has("glass_pane")).toBe(glass);
      expect(analyze(b).floating.blocks).toBe(0);
    }
  });
  it("西式 furnish：礼拜堂长椅与通道、酒馆吧台与桌椅、王座", () => {
    const b = mk("medieval");
    b.floor({ rect: [[0, 0], [12, 16]], y: 0, block: "stone_bricks" });
    b.furnish({ rect: [[1, 1], [11, 15]], y: 1, use: "chapel", back: "north" });
    const pews = [...b.world.blocks.values()].filter(id => b.world.stateOf(id).name === "spruce_stairs").length;
    expect(pews).toBeGreaterThan(10);
    expect(name(b, 6, 1, 8)).toBe("red_carpet"); // 中间通道
    // 圣坛区抬高一级、祭坛居中（至少 3 格宽）、十字在里墙；侧廊（靠墙两格）不放长椅
    expect(name(b, 6, 1, 2)).toBe("chiseled_stone_bricks");
    expect(name(b, 5, 1, 2)).toBe("chiseled_stone_bricks");
    expect(name(b, 6, 4, 1)).toBe("gold_block");
    expect(name(b, 3, 1, 1)).toBe("polished_andesite_slab");
    for (let z = 5; z <= 15; z++) { expect(name(b, 1, 1, z)).not.toBe("spruce_stairs"); expect(name(b, 2, 1, z)).not.toBe("spruce_stairs"); }
    expect(analyze(b).floating.blocks).toBe(0);
    const t = mk("medieval");
    t.floor({ rect: [[0, 0], [12, 12]], y: 0, block: "spruce_planks" });
    t.furnish({ rect: [[1, 1], [11, 11]], y: 1, use: "tavern" });
    const ns = [...t.world.blocks.values()].map(id => t.world.stateOf(id).name);
    expect(ns.filter(n => n === "barrel").length).toBeGreaterThan(8);
    expect(ns).toContain("spruce_pressure_plate");
  });
});

describe("拱与窗", () => {
  it("拱洞轮廓：左右对称；同宽尖拱比圆拱高；平拱只有直段", () => {
    for (const k of ["round", "pointed", "segmental"] as const) for (const w of [3, 4, 5, 7]) {
      const m = archMask(w, 3, k);
      for (let h = 0; h < m.rows; h++) for (let t = 0; t < w; t++) expect(m.open(t, h)).toBe(m.open(w - 1 - t, h));
      expect(m.open(Math.floor(w / 2), m.rows - 1)).toBe(true);
    }
    expect(archMask(5, 3, "pointed").rows).toBeGreaterThan(archMask(5, 3, "round").rows);
    expect(archMask(5, 3, "flat").rows).toBe(3);
  });
  it("在墙上开圆拱门洞并加拱圈", () => {
    const b = mk();
    b.fill([0, 0, 0], [10, 8, 0], "stone_bricks");
    const r = b.arch({ from: [3, 0], to: [7, 0], out: "south", y: 0, height: 3, kind: "round", trim: "polished_andesite" });
    expect(name(b, 5, 0, 0)).toBeNull();
    expect(name(b, 5, r.top, 0)).toBeNull();
    expect(name(b, 5, r.top + 1, 0)).toBe("polished_andesite");
    expect(name(b, 2, 0, 0)).toBe("stone_bricks");
  });
  it("玫瑰窗：圆形、中心对称、外圈是窗框", () => {
    const b = mk();
    b.fill([-5, 0, 0], [5, 10, 0], "stone_bricks");
    b.window({ at: [0, 2, 0], out: "south", kind: "rose", width: 7, frame: "polished_andesite" });
    for (let dx = -3; dx <= 3; dx++) for (let dy = 0; dy < 7; dy++) expect(name(b, dx, 2 + dy, 0)).toBe(name(b, -dx, 2 + dy, 0));
    expect(name(b, 0, 2, 0)).toBe("polished_andesite"); // 最下沿
    expect(name(b, -3, 2, 0)).toBe("stone_bricks"); // 方角外不是窗
  });
  it("尖拱窗与百叶窗", () => {
    const b = mk("gothic");
    b.fill([-4, 0, 0], [4, 10, 0], "stone_bricks");
    const r = b.window({ at: [0, 2, 0], out: "south", kind: "pointed", width: 3, height: 6 });
    expect(r.top).toBe(7); // 总高 = height
    expect(name(b, 0, r.top, 0)).toBe("glass_pane");
    expect(name(b, -1, r.top, 0)).toBe("stone_bricks"); // 尖顶只剩中间
    const s = mk("medieval");
    s.fill([-4, 0, 0], [4, 6, 0], "spruce_planks");
    s.window({ at: [0, 2, 0], out: "south", kind: "shutter", width: 2, height: 2 });
    expect(name(s, 1, 2, 1)).toBe("spruce_trapdoor"); expect(name(s, -2, 2, 1)).toBe("spruce_trapdoor"); // 窗占 x=0,-1，百叶在两侧外
  });
});

describe("西式构件", () => {
  it("柱式：柱础、柱头台阶都朝向柱身", () => {
    const b = mk();
    b.column({ at: [0, 0], y: 0, height: 6, block: "quartz_pillar" });
    expect(b.world.get(1, 0, 0)?.props).toMatchObject({ facing: "west", half: "bottom" });
    expect(b.world.get(0, 5, 1)?.props).toMatchObject({ facing: "north", half: "top" });
  });
  it("扶壁逐级降低；飞扶壁墩柱落地、斜撑连到墙、无悬空", () => {
    const b = mk(); flat(b);
    b.fill([-4, 1, 0], [4, 14, 0], "stone_bricks");
    b.buttress({ at: [0, 0], out: "south", y: 1, height: 12, depth: 3, flying: { span: 7 } });
    const top = (z: number) => { let t = -1; for (let y = 0; y < 20; y++) if (b.world.get(0, y, z)) t = y; return t; };
    expect(top(1)).toBeGreaterThan(top(2));
    expect(top(2)).toBeGreaterThan(top(3));
    expect(name(b, 0, 1, 7)).toBe("stone_bricks"); // 墩柱
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("城垛沿八角一圈齿口交替；半木构有立柱、横梁与斜撑", () => {
    const b = mk();
    const n = b.battlements({ fp: b.regular([0, 0], 6, 8), y: 0, block: "stone_bricks" });
    const ring = b.footprint(b.regular([0, 0], 6, 8)).ring;
    const teeth = ring.filter(([x, z]) => name(b, x, 1, z)).length;
    expect(n).toBe(ring.length);
    expect(Math.abs(teeth - ring.length / 2)).toBeLessThanOrEqual(1);
    const t = mk("medieval");
    t.timberFrame({ from: [0, 0], to: [12, 0], y: 0, height: 7, out: "south" });
    const ns = [...t.world.blocks.values()].map(id => t.world.stateOf(id).name);
    expect(ns.filter(x => x === "stripped_dark_oak_log").length).toBeGreaterThan(35);
    expect(ns).toContain("white_terracotta");
    for (let x = 0; x <= 12; x++) for (let y = 0; y <= 6; y++) expect(name(t, x, y, 0)).not.toBeNull(); // 无缺口
  });
  it("塔：四种屋顶都不悬空、屋顶高过墙顶；平顶带城垛", () => {
    for (const roof of ["cone", "dome", "onion", "flat"] as const) {
      const b = mk("fantasy"); flat(b);
      const r = b.tower({ center: [0, 0], r: 5, sides: roof === "dome" ? 0 : 8, y: 1, height: 16, roof, finial: roof === "flat" ? undefined : "gold_block", door: { edge: 2 } });
      expect(r.peakY, roof).toBeGreaterThan(r.top);
      const a = analyze(b);
      expect(a.floating.blocks, roof).toBe(0);
    }
  });
  it("塔内自动螺旋楼梯：顶层房间从塔门走得到；太细的塔不加", () => {
    const b = mk("medieval"); flat(b);
    const r = b.tower({ center: [0, 0], r: 6, sides: 8, y: 1, height: 16, roof: "dome", door: { edge: 4 } });
    expect(r.stairs).toBe(true);
    b.floorplan({ rect: [[-4, -4], [4, 4]], y: 11, height: 4, rooms: [{ name: "top", use: "study", rect: [[-4, -4], [4, 4]] }] });
    const top = analyze(b).interior!.rooms[0];
    expect(top.reachable).toBe(true);
    expect(analyze(b).floating.blocks).toBe(0);
    const t = mk(); flat(t);
    expect(t.tower({ center: [0, 0], r: 3, sides: 8, y: 1, height: 16 }).stairs).toBe(false);
  });
  it("洋葱顶中段比底部宽；穹顶左右对称", () => {
    const b = mk();
    b.dome({ center: [0, 0, 0], r: 5, kind: "onion", block: "gold_block" });
    const width = (y: number) => { let m = 0; for (let x = -8; x <= 8; x++) if (b.world.get(x, y, 0)) m = Math.max(m, Math.abs(x)); return m; };
    expect(width(3)).toBeGreaterThan(width(0));
    const d = mk(); d.dome({ center: [0, 0, 0], r: 6, block: "copper_block" });
    for (const [k, id] of d.world.blocks) { const s = d.world.stateOf(id); void s; void k; }
    for (let x = -6; x <= 6; x++) for (let y = 0; y <= 6; y++) expect(!!d.world.get(x, y, 2)).toBe(!!d.world.get(-x, y, 2));
  });
  it("螺旋楼梯：每级升 1、相邻两级相接、朝向沿行进方向、上方净空", () => {
    const b = mk();
    b.fill([-3, 4, -3], [3, 4, 3], "oak_planks"); // 上层楼板
    b.fill([-3, -1, -3], [3, -1, 3], "stone");
    b.spiralStair({ center: [0, 0], y: 0, to: 5, r: 1 });
    const steps: [number, number, number][] = [];
    for (const [k, id] of b.world.blocks) { const s = b.world.stateOf(id); if (s.name === "oak_stairs") { const y = Math.floor(k / 4096) % 4096 - 2048; void y; } }
    for (let y = 0; y < 5; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) { const s = b.world.get(x, y, z); if (s?.name === "oak_stairs" && s.props.half === "bottom") steps.push([x, y, z]); }
    expect(steps.length).toBe(5);
    // 四角的台阶下面垫倒置台阶，整部楼梯不悬空
    expect(analyze(b).floating.blocks).toBe(0);
    steps.sort((p, q) => p[1] - q[1]);
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i][1] - steps[i - 1][1]).toBe(1);
      expect(Math.abs(steps[i][0] - steps[i - 1][0]) + Math.abs(steps[i][2] - steps[i - 1][2])).toBe(1);
      const f = b.world.get(...steps[i - 1])!.props.facing, d = { east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] }[f]!;
      expect([steps[i - 1][0] + d[0], steps[i - 1][2] + d[1]]).toEqual([steps[i][0], steps[i][2]]);
    }
    expect(name(b, steps[3][0], 4, steps[3][2])).toBeNull(); // 穿过楼板开洞
  });
  it("石拱桥跨水：桥墩落到池底、有拱洞、不悬空不漏水；方块船浮在水面", () => {
    const b = mk("medieval"); flat(b, 6, 40);
    b.pool({ fp: [[-6, -20], [6, 20]], y: 6, depth: 4, rim: false });
    b.bridge({ kind: "stone_arch", from: [-10, 0], to: [10, 0], y: 9, width: 3, spans: 2 });
    expect(name(b, 0, 2, 0)).toBe("stone_bricks"); // 中间桥墩到池底（池底 y=2）
    expect(name(b, -4, 6, 0)).toBe("water"); // 拱洞下仍是水
    b.ship({ at: [0, 12], facing: "north", length: 13, beam: 5, masts: 1 });
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.fluids?.leaks).toBe(0);
  });
  it("折线屋顶：mansard 下段陡、上段缓", () => {
    const b = mk();
    b.roof({ rect: [[0, 0], [16, 16]], y: 10, type: "mansard", overhang: 1, material: "deepslate_tile" });
    const top = (x: number) => { let t = -1; for (let y = 0; y < 40; y++) if (b.world.get(x, y, 8)) t = y; return t; };
    const lower = top(4) - top(1), upper = top(8) - top(5);
    expect(lower).toBeGreaterThan(upper);
  });
});
