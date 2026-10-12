import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { diffExport, exportVolume } from "../src/blueprint/export.js";
import { formatById } from "../src/blueprint/registry.js";
import { unkey } from "../src/core/world.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });
const flat = (b: Dsl, h = 6, r = 20) => b.terrain({ rect: [[-r, -r], [r, r]], height: h, surface: "grass_block" });
const name = (b: Dsl, x: number, y: number, z: number) => b.world.get(x, y, z)?.name ?? null;

describe("液体可建", () => {
  it("八角水池：注满水、0 外溢、不悬空；拆掉一块池壁会报 fluid_leak", () => {
    const b = mk(); flat(b);
    const p = b.pool({ fp: b.regular([0, 0], 5, 8), y: 7, depth: 2 }); // 高出地面一格的池子
    for (const [x, z] of p.cells) { expect(name(b, x, 7, z)).toBe("water"); expect(name(b, x, 6, z)).toBe("water"); }
    let a = analyze(b);
    expect(a.fluids?.built).toBe(p.cells.length * 2);
    expect(a.fluids?.leaks).toBe(0);
    expect(a.floating.blocks).toBe(0);
    const [bx, bz] = p.border.find(([x]) => x === Math.max(...p.border.map(c => c[0])))!;
    b.set([bx, 7, bz], null);
    a = analyze(b);
    expect(a.fluids!.leaks).toBeGreaterThan(0);
    expect(a.fluids!.samples).toContainEqual([bx, 7, bz]);
  });
  it("自然池塘下挖：水面低于地面，岸边不外溢", () => {
    const b = mk(); flat(b);
    const p = b.pool({ fp: { circle: { center: [0, 0], r: 4 } }, y: 5, depth: 2, natural: true });
    expect(name(b, 0, 6, 0)).not.toBe("grass_block"); // 地表被挖开
    expect(analyze(b).fluids?.leaks).toBe(0);
    expect(p.y).toBe(5);
  });
  it("含水：可含水方块放进水里自动 waterlogged；往栅栏上倒水 → 栅栏含水", () => {
    const b = mk();
    b.set([0, 0, 0], "water"); b.set([0, 0, 0], "spruce_fence");
    expect(b.world.get(0, 0, 0)?.props.waterlogged).toBe("true");
    b.set([1, 0, 0], "oak_stairs"); b.set([1, 0, 0], "water");
    expect(b.world.get(1, 0, 0)?.name).toBe("oak_stairs");
    expect(b.world.get(1, 0, 0)?.props.waterlogged).toBe("true");
    b.set([2, 0, 0], "water"); b.set([2, 0, 0], "stone"); // 实心方块照常替换
    expect(b.world.get(2, 0, 0)?.name).toBe("stone");
  });
  it("溪流沿下坡：水面只降不升、出现跌水、0 外溢", () => {
    const b = mk();
    b.terrain({ rect: [[-2, -6], [40, 6]], height: (x: number) => 20 - Math.floor(x / 4), surface: "grass_block", shell: 99 });
    const s = b.stream({ path: [[0, 0], [20, 0], [36, 4]], width: 2, depth: 1 });
    expect(s.falls).toBeGreaterThan(3);
    expect(s.end).toBeLessThan(s.start);
    let prev = Infinity;
    for (let x = 0; x <= 20; x++) { const y = b.fluidY(x, 0)!; expect(y).not.toBeNull(); expect(y).toBeLessThanOrEqual(prev); prev = y; }
    const a = analyze(b);
    expect(a.fluids?.leaks, JSON.stringify(a.fluids?.samples)).toBe(0);
    expect(a.floating.blocks).toBe(0);
  });
  it("护城河围八角塔一圈；喷泉、井 0 外溢 0 悬空", () => {
    const b = mk(); flat(b, 6, 30);
    const fp = b.regular([0, 0], 6, 8);
    b.walls({ fp, y: 7, height: 6, block: "stone_bricks" });
    const m = b.moat({ fp, width: 3, gap: 2, depth: 2 });
    expect(m.cells.length).toBeGreaterThan(60);
    b.fountain({ center: [20, 20], r: 4, tiers: 2 });
    b.well({ center: [-20, 20], size: 1, depth: 5 });
    const a = analyze(b);
    expect(a.fluids?.leaks, JSON.stringify(a.fluids?.samples)).toBe(0);
    expect(a.floating.blocks).toBe(0);
    expect(name(b, 20, 7 + 3 * 2 + 1, 20)).toBe("water"); // 顶部出水
  });
  it("码头：桩柱插到水底、桥面在水面上一格；船浮在水面；实体随旋转", () => {
    const b = mk(); flat(b, 6, 30);
    b.pool({ fp: [[0, -10], [20, 10]], y: 6, depth: 3, rim: false, natural: true });
    const pr = b.pier({ from: [-3, 0], to: [12, 0], width: 3, every: 3 });
    expect(pr.y).toBe(7);
    expect(name(b, 12, 7, 0)).toBe("spruce_planks");
    expect(name(b, 12, 3, 1)).toBe("spruce_log"); // 桩柱到池底（池底 y=3）
    const boat = b.boat({ at: [6, 4], wood: "spruce", yaw: 90 });
    expect(boat.id).toBe("minecraft:spruce_boat");
    expect(boat.pos).toEqual([6.5, 6.875, 4.5]);
    const a = analyze(b);
    expect(a.fluids?.leaks).toBe(0);
    expect(a.floating.blocks).toBe(0);
    // 船进导出：litematic 读回实体
    const lit = formatById("litematic")!;
    const back = lit.read!(lit.write(exportVolume(diffExport(b.world, null, [0, 0, 0], b.meta.entities))));
    expect(back.entities?.[0].id).toBe("minecraft:spruce_boat");
    // 旋转 90°：朝西（yaw 90）→ 朝北（yaw 180）
    const e = mk(); e.with({ rotate: 90 }, e => e.entity("armor_stand", [1.5, 0, 0.5], { yaw: 90 }));
    expect(e.meta.entities[0].yaw).toBe(180);
    // 格 (1,0) 顺时针转 90° 到格 (0,1)，格心 (0.5, 1.5)：实体随方块一起落在同一格里
    expect(e.meta.entities[0].pos).toEqual([0.5, 0, 1.5]);
  });
  it("挖开紧挨场地原有水面的格 → breaches", () => {
    const b = mk();
    b.asTerrain(() => { for (let x = 0; x < 6; x++) for (let z = 0; z < 6; z++) { b.set([x, 0, z], "stone"); b.set([x, 1, z], x < 3 ? "water" : "dirt"); } });
    b.set([3, 1, 2], null); // 建筑挖掉岸边一格
    const a = analyze(b);
    expect(a.fluids?.breaches).toBe(1);
    expect(a.fluids?.built).toBe(0);
  });
  it("船撞码头：ship / boat 与已有构件重叠时报 collision；开阔水面不报；帆不比船宽太多", () => {
    const b = mk(); flat(b, 6, 40);
    b.pool({ fp: [[-30, -30], [30, 30]], y: 6, depth: 4, rim: false, natural: true });
    b.pier({ from: [-30, 0], to: [0, 0], width: 3 });
    b.ship({ at: [-10, 2], facing: "east", length: 9, beam: 5 }); // 船舷压到码头
    expect(b.issues.some(i => i.type === "ship_collision")).toBe(true);
    b.boat({ at: [-20, 0] });
    expect(b.issues.some(i => i.type === "boat_collision")).toBe(true);
    const c = mk(); flat(c, 6, 40);
    c.pool({ fp: [[-30, -30], [30, 30]], y: 6, depth: 4, rim: false, natural: true });
    c.ship({ at: [0, 0], facing: "east", length: 9, beam: 5 });
    expect(c.issues.filter(i => i.type === "ship_collision")).toEqual([]);
    const zs = [...c.world.blocks.keys()].filter(k => c.world.stateOf(c.world.blocks.get(k)!).name === "white_wool").map(k => unkey(k)[2]);
    expect(Math.max(...zs) - Math.min(...zs) + 1).toBeLessThanOrEqual(5 + 2);
  });
});
