import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });

describe("aloft 悬浮组", () => {
  it("组内最大连通块不算悬空；组外的碎块、与主体断开的部分仍报悬空", () => {
    const b = mk();
    b.fill([0, 0, 0], [9, 0, 9], "grass_block");
    b.aloft(() => { b.fill([2, 20, 2], [6, 22, 6], "oak_planks"); b.set([0, 30, 0], "stone"); });
    b.set([9, 15, 9], "stone");
    const a = analyze(b);
    expect(a.floating.blocks).toBe(2);
  });
  it("两个独立 aloft 组各自成立", () => {
    const b = mk();
    b.fill([0, 0, 0], [3, 0, 3], "stone");
    b.aloft(() => b.fill([0, 10, 0], [2, 10, 2], "oak_planks"));
    b.aloft(() => b.fill([0, 20, 0], [2, 20, 2], "oak_planks"));
    expect(analyze(b).floating.blocks).toBe(0);
  });
});

describe("hull 船体", () => {
  const build = (bow: "pointed" | "round" | "blunt" = "pointed") => {
    const b = mk();
    const h = b.aloft(() => b.hull({ at: [0, 0], deck: 30, facing: "east", length: 25, beam: 9, depth: 9, levels: 2, bow }));
    return { b, h };
  };
  it("主甲板、两层内部楼板、各层平面可给 floorplan 用", () => {
    const { b, h } = build();
    expect(h.levels.length).toBe(2);
    expect(h.levels[0].y).toBe(27);
    expect(h.levels[1].y).toBe(23);
    expect(h.levels[0].cells.length).toBeGreaterThan(90);
    for (const l of h.levels) {
      expect(l.cells.length).toBeGreaterThan(20);
      // 楼层内部是空的（可走），楼板是实心
      const [x, z] = l.cells[Math.floor(l.cells.length / 2)];
      expect(b.world.get(x, l.y, z)).toBeFalsy();
      expect(b.world.get(x, l.floor, z)).not.toBeNull();
    }
    expect(b.world.get(0, 30, 0)).not.toBeNull();
  });
  it("船首尖、中段宽、龙骨在底下；整体连成一块不悬空", () => {
    const { b, h } = build();
    expect(h.width(0, 30)).toBe(4);
    expect(h.width(h.sMax - 1, 30)).toBeLessThan(3);
    expect(b.world.get(0, h.keel, 0)?.name).toMatch(/_log$/);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("左右舷对称（沿船长方向的中线）", () => {
    const { b } = build("round");
    let diff = 0;
    for (let x = -14; x <= 14; x++) for (let y = 18; y <= 32; y++) for (let z = 1; z <= 6; z++) {
      if ((b.world.get(x, y, z)?.name ?? null) !== (b.world.get(x, y, -z)?.name ?? null)) diff++;
    }
    expect(diff).toBe(0);
  });
  it("舷窗开在船壳上", () => {
    const { b } = build();
    let glass = 0;
    for (const [, id] of b.world.blocks) if (b.world.stateOf(id).name === "glass") glass++;
    expect(glass).toBeGreaterThan(6);
  });
});

describe("envelope / propeller / gear / pipe / rope", () => {
  it("气囊是空心壳，有尾翼，底面可查询", () => {
    const b = mk();
    const e = b.aloft(() => b.envelope({ center: [0, 40, 0], length: 30, radius: 6, facing: "north", alt: "red_wool", gores: 8 }));
    expect(b.world.get(0, 40, 0)).toBeFalsy(); // 内部空
    expect(b.world.get(0, 46, 0)).not.toBeNull(); // 顶
    expect(e.bottomAt(0)).toBeLessThanOrEqual(35);
    expect(e.bottomAt(99)).toBeFalsy();
    // 尾翼伸出气囊（艇尾在 +z）
    const tailS = 12;
    let finCells = 0;
    for (let y = 40; y < 55; y++) if (b.world.get(0, y, tailS)) finCells++;
    expect(finCells).toBeGreaterThan(2);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("螺旋桨：桨毂 + 叶片在垂直于推进方向的平面里", () => {
    const b = mk();
    b.propeller({ at: [0, 10, 0], facing: "north", r: 3, blades: 4, shaft: 2 });
    let off = 0;
    for (let x = -4; x <= 4; x++) for (let y = 6; y <= 14; y++) if (b.world.get(x, y, -1)) off++;
    expect(off).toBe(0);
    expect(b.world.get(0, 10, 1)?.name).toBe("lightning_rod");
    expect(b.world.get(0, 10, 0)).not.toBeNull();
  });
  it("齿轮有齿", () => {
    const b = mk();
    const g = b.gear({ at: [0, 10, 0], axis: "z", r: 4 });
    expect(g.teeth).toBeGreaterThan(6);
    expect(b.world.get(0, 10, 0)).not.toBeNull();
  });
  it("管道直角折线、细管顺向、折点接头", () => {
    const b = mk();
    const p = b.pipe({ path: [[0, 0, 0], [0, 5, 0], [4, 5, 0]] });
    expect(p.corners.length).toBe(3);
    expect(b.world.get(0, 2, 0)?.props.facing).toBe("up");
    expect(b.world.get(2, 5, 0)?.props.facing).toBe("east");
    expect(b.world.get(0, 5, 0)?.name).toBe("copper_block");
  });
  it("缆绳 6 邻接连续，锁链顺向；连住悬浮物不算悬空", () => {
    const b = mk();
    b.fill([0, 0, 0], [2, 0, 2], "stone");
    b.set([1, 1, 1], "stone");
    b.aloft(() => b.fill([8, 12, 8], [10, 12, 10], "oak_planks"));
    const r = b.rope({ from: [1, 2, 1], to: [9, 11, 9] });
    expect(r.cells).toBe(8 + 9 + 8 + 1);
    expect(analyze(b).floating.blocks).toBe(0);
    expect(b.world.get(1, 2, 1)?.name).toBe("chain");
  });
  it("cylinder 支持横置 axis", () => {
    const b = mk();
    b.cylinder({ base: [0, 10, 0], radius: 2, height: 5, block: "stone", axis: "x" });
    expect(b.world.get(4, 10, 0)).not.toBeNull();
    expect(b.world.get(0, 12, 0)).not.toBeNull();
    expect(b.world.get(5, 10, 0)).toBeFalsy();
  });
});

describe("机械件面相接", () => {
  it("3 叶斜桨、齿轮各自连成一体（悬浮时不碎）", () => {
    const b = mk();
    b.aloft(() => b.propeller({ at: [0, 20, 0], facing: "west", r: 5, blades: 3, phase: 30 }));
    b.aloft(() => b.gear({ at: [20, 20, 0], axis: "z", r: 4 }));
    b.aloft(() => b.gear({ at: [40, 20, 0], axis: "x", r: 2 }));
    b.set([0, 0, 0], "stone");
    expect(analyze(b).floating.blocks).toBe(0);
  });
});
