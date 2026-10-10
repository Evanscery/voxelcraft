import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";

const mk = (style?: string) => { const b = new Dsl({ isKnown: () => true, suggest: () => [] }); if (style) b.style(style); return b; };
const name = (b: Dsl, x: number, y: number, z: number) => { const s = b.get([x, y, z]); return s ? s.replace(/\[.*/, "").replace(/^minecraft:/, "") : null; };
const flat = (b: Dsl, h = 0, r = 30) => b.terrain({ rect: [[-r, -r], [r, r]], height: h, surface: "grass_block" });

describe("台地 terrace / 高台基警告", () => {
  it("一级级退台到地面：每级外沿有压顶，台面是草，越往外越低", () => {
    const b = mk(); flat(b, 0);
    const r = b.terrace({ fp: [[-4, -4], [4, 4]], top: 9, rise: 3, ledge: 2 });
    expect(r.tiers.map(t => t.y)).toEqual([9, 6, 3]);
    expect(name(b, 0, 9, 0)).toBe("stone_bricks");
    expect(name(b, 5, 6, 0)).toBe("grass_block"); // 第二级台面
    expect(name(b, 6, 7, 0)).toBe("stone_brick_slab"); // 第二级外沿压顶
    expect(name(b, 8, 4, 0)).toBe("stone_brick_slab");
    expect(name(b, 9, 0, 0)).toBe("grass_block"); // 地面没被动
    expect(b.get([9, 1, 0])).toBeNull();
  });
  it("多边形台地也能退台", () => {
    const b = mk(); flat(b, 0);
    const r = b.terrace({ fp: { regular: { center: [0, 0], r: 5, sides: 8 } }, top: 6, rise: 3 });
    expect(r.tiers.length).toBe(2);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("foundation 高于 6 格的直墙报 tall_plinth，batter 或矮台基不报", () => {
    const b = mk(); flat(b, 0);
    b.foundation({ rect: [[0, 0], [5, 5]], top: 9, block: "stone_bricks" });
    expect(b.issues.some(i => i.type === "tall_plinth")).toBe(true);
    const c = mk(); flat(c, 0);
    c.foundation({ rect: [[0, 0], [5, 5]], top: 3, block: "stone_bricks" });
    expect(c.issues.some(i => i.type === "tall_plinth")).toBe(false);
  });
});

describe("多边形屋顶戗脊、塔、扶壁、门廊、码头", () => {
  it("八角锥顶每个檐角到顶点有一道整块脊线", () => {
    const b = mk();
    b.roof({ footprint: { regular: { center: [0, 0], r: 6, sides: 8 } }, y: 10, type: "pyramid", overhang: 1, material: "deepslate_tile" });
    let full = 0;
    for (const [, id] of b.world.blocks) if (!/_stairs|_slab/.test(b.world.stateOf(id).name)) full++;
    const c = mk();
    c.roof({ footprint: { regular: { center: [0, 0], r: 6, sides: 8 } }, y: 10, type: "pyramid", overhang: 1, material: "deepslate_tile", hips: false });
    let full2 = 0;
    for (const [, id] of c.world.blocks) if (!/_stairs|_slab/.test(c.world.stateOf(id).name)) full2++;
    expect(full).toBeGreaterThan(full2 + 16);
  });
  it("塔：挑台一圈栏杆 + 托架，尖顶默认有顶饰", () => {
    const b = mk("medieval"); flat(b, 0);
    const t = b.tower({ center: [0, 0], r: 4, sides: 8, y: 1, height: 16, balcony: { y: 12 } });
    let rail = 0, corb = 0;
    for (const [k, id] of b.world.blocks) { const n = b.world.stateOf(id).name; void k; if (n === "spruce_fence") rail++; if (n.endsWith("_stairs") && b.world.stateOf(id).props.half === "top") corb++; }
    expect(rail).toBeGreaterThan(16);
    expect(corb).toBeGreaterThan(16);
    expect(name(b, 0, t.peakY, 0)).toBe("lightning_rod");
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("高扶壁默认更深，墩顶有小尖塔", () => {
    const b = mk("gothic"); flat(b, 0);
    b.fill([0, 1, 0], [10, 14, 0], "stone_bricks");
    b.buttress({ at: [5, 0], out: "north", y: 1, height: 14 });
    expect(name(b, 5, 1, -4)).toBe("stone_bricks");
    let tip = 0;
    for (const [, id] of b.world.blocks) if (b.world.stateOf(id).name === "pointed_dripstone") tip++;
    expect(tip).toBe(1);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("门廊：外凸的层层拱券、门上山花板、双开门、三角山花", () => {
    const b = mk("gothic"); flat(b, 0);
    b.fill([-8, 1, 0], [8, 14, 0], "stone_bricks");
    const p = b.portal({ from: [-1, 0], to: [2, 0], out: "south", y: 1, height: 3, orders: 2 });
    expect(p.depth).toBe(2);
    expect(name(b, 0, 1, 0)).toBe("dark_oak_door");
    expect(name(b, 1, 1, 0)).toBe("dark_oak_door");
    expect(name(b, 0, 4, 0)).toBe("chiseled_stone_bricks"); // 山花板
    expect(b.get([0, 1, 2])).toBeNull(); // 门前通道没被拱券堵住
    expect(name(b, -4, 1, 2)).not.toBeNull(); // 最外一圈的门柱
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("码头：桩位系船桩、尽端灯柱", () => {
    const b = mk(); flat(b, 0);
    b.pool({ fp: [[-6, 0], [6, 20]], y: 0, depth: 3, rim: false });
    const p = b.pier({ from: [0, -2], to: [0, 12], width: 3 });
    const lamps = [...b.world.blocks.values()].filter(id => b.world.stateOf(id).name === "lantern").length;
    expect(lamps).toBe(2);
    expect(name(b, -2, p.y + 1, 4)).toBe("spruce_log");
  });
});

describe("不规则平面的房间与新用途", () => {
  it("floorplan clip：船体内的隔墙、家具不出船壳，飞艇用途能布置，房间都走得进", () => {
    const b = mk("steampunk");
    b.aloft(() => {
      const h = b.hull({ at: [0, 0], deck: 30, facing: "east", length: 31, beam: 11, depth: 7, levels: 1 });
      const L = h.levels[0];
      b.floorplan({ clip: L.cells, y: L.y, height: L.height, rooms: [
        { name: "Engine", use: "engine", rect: [[-14, -5], [-4, 5]], back: "west" },
        { name: "Crew", use: "quarters", rect: [[-4, -5], [4, 5]], back: "north" },
        { name: "Core", use: "lab", rect: [[4, -5], [14, 5]], back: "east" },
      ] });
      b.stairwell({ from: [0, L.y, 2], dir: "east", to: 30 });
    });
    const a = analyze(b);
    expect(a.interior?.rooms.map(r => r.use)).toEqual(["engine", "bunks", "arcane"]);
    expect(a.interior?.unreachable).toEqual([]);
    const names = new Set([...b.world.blocks.values()].map(id => b.world.stateOf(id).name));
    expect(["blast_furnace", "white_bed", "enchanting_table", "lantern"].filter(n => !names.has(n))).toEqual([]);
    expect(b.issues.filter(i => i.type === "unknown_use")).toEqual([]);
    expect(a.floating.blocks).toBe(0);
  });
  it("楼上露台在房间正上方也算「房间之外」（可达性起点按层）", () => {
    const b = mk(); flat(b, 0);
    b.floor({ rect: [[0, 0], [8, 8]], y: 0, block: "stone" });
    b.fill([0, 1, 0], [8, 4, 8], "stone", { hollow: true });
    b.floor({ rect: [[0, 0], [8, 8]], y: 5, block: "oak_planks" });
    b.floorplan({ rect: [[0, 0], [8, 8]], y: 1, height: 4, rooms: [{ name: "Hall", use: "storage", rect: [[0, 0], [8, 8]] }] });
    b.stairwell({ from: [3, 1, 3], dir: "east", to: 6 });
    const a = analyze(b);
    expect(a.interior?.unreachable).toEqual([]);
  });
});
