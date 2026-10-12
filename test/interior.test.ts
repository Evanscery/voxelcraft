import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { roomIssues } from "../src/analyze/rooms.js";
import { ROOM_USES } from "../src/dsl/interior.js";
import type { Rect } from "../src/dsl/builder.js";

const mk = (style?: string) => { const b = new Dsl({ isKnown: () => true, suggest: () => [] }); if (style) b.style(style); return b; };
const name = (b: Dsl, x: number, y: number, z: number) => { const s = b.get([x, y, z]); return s ? s.replace(/\[.*/, "").replace(/^minecraft:/, "") : null; };
const props = (b: Dsl, x: number, y: number, z: number) => Object.fromEntries((/\[(.*)\]/.exec(b.get([x, y, z]) ?? "")?.[1] ?? "").split(",").filter(Boolean).map(kv => kv.split("=")));
/** 一个盒子房子：y=0 地面（外扩一圈），墙 y=1..H，天花板 y=H+1，南墙中间一扇门 */
function house(b: Dsl, rect: Rect, H = 5, door = true) {
  const [[x1, z1], [x2, z2]] = rect;
  b.fill([x1 - 3, 0, z1 - 3], [x2 + 3, 0, z2 + 3], "stone");
  b.room({ rect, y: 1, height: H, wall: "stone_bricks", doors: door ? [{ side: "south", at: Math.floor((x1 + x2) / 2) }] : [] });
  b.fill([x1, H + 1, z1], [x2, H + 1, z2], "spruce_planks");
}
const types = (b: Dsl) => { const a = analyze(b); return { a, issues: roomIssues(a.interior!) }; };

describe("室内检查：用途、照度、动线、分区", () => {
  it("厨房 + 餐厅相邻、家具齐、软装补灯：没有房间问题", () => {
    const b = mk("medieval"); house(b, [[0, 0], [16, 10]]);
    b.floorplan({ rect: [[0, 0], [16, 10]], y: 1, height: 5, rooms: [{ name: "kitchen", use: "kitchen", rect: [[0, 0], [8, 10]] }, { name: "dining", use: "dining", rect: [[8, 0], [16, 10]] }] });
    const { a, issues } = types(b);
    expect(a.interior!.rooms.every(r => r.reachable)).toBe(true);
    expect(issues.map(i => i.type)).toEqual([]);
    const k = a.interior!.rooms[0];
    expect(k.missing).toEqual([]);
    expect(k.light.dark).toBe(0);
    expect(k.area).toBe(7 * 9);
  });
  it("空房间：看不出用途、黑、空，三条都报", () => {
    const b = mk(); house(b, [[0, 0], [14, 14]]);
    b.floorplan({ rect: [[0, 0], [14, 14]], y: 1, height: 5, furnish: false, rooms: [{ name: "bed", use: "bedroom", rect: [[0, 0], [14, 14]] }] });
    const { a, issues } = types(b);
    const t = issues.map(i => i.type);
    expect(t).toContain("room_unfurnished");
    expect(t).toContain("room_dark");
    expect(t).toContain("room_sparse");
    expect(a.interior!.rooms[0].missing).toEqual(["床"]);
    expect(a.interior!.rooms[0].light.darkest).toBeDefined();
  });
  it("光照按原版规则衰减、被整块墙挡住", () => {
    const b = mk(); house(b, [[0, 0], [20, 6]], 4, true);
    b.set([2, 4, 3], "lantern", { hanging: "true" });
    b.floorplan({ rect: [[0, 0], [20, 6]], y: 1, height: 4, furnish: false, rooms: [{ name: "a", rect: [[0, 0], [20, 6]] }] });
    const r = analyze(b).interior!.rooms[0];
    // 灯 15 级：到 (19,1,3) 曼哈顿 17+3 → 0 级；靠近灯的格是亮的
    expect(r.light.dark).toBeGreaterThan(0);
    expect(r.light.dim).toBeLessThan(r.walkable);
  });
  it("家具把房间隔断：room_blocked", () => {
    const b = mk(); house(b, [[0, 0], [10, 8]]);
    b.floorplan({ rect: [[0, 0], [10, 8]], y: 1, height: 5, furnish: false, rooms: [{ name: "a", use: "storage", rect: [[0, 0], [10, 8]] }] });
    for (let x = 1; x <= 9; x++) b.set([x, 1, 5], "barrel"), b.set([x, 2, 5], "barrel"); // 一排两层木桶横贯房间，门在南墙 → 北半边进不去
    expect(roomIssues(analyze(b).interior!).some(i => i.type === "room_blocked")).toBe(true);
  });
  it("分区提示：厨房餐厅不同层、卧室贴机器房、房间重叠", () => {
    const b = mk(); house(b, [[0, 0], [16, 8]]);
    (b.meta as any).rooms.push(
      { name: "k", use: "kitchen", rect: [[1, 1], [7, 7]], y: 1, height: 4 }, { name: "d", use: "dining", rect: [[1, 1], [7, 7]], y: 6, height: 4 },
      { name: "bed", use: "bedroom", rect: [[9, 1], [15, 7]], y: 1, height: 4 }, { name: "eng", use: "engine", rect: [[9, 1], [15, 7]], y: 1, height: 4 });
    const z = analyze(b).interior!.zoning.join("\n");
    expect(z).toMatch(/厨房.*不相邻/);
    expect(z).toMatch(/重叠/);
    expect(z).toMatch(/卧室贴着机器/);
  });
  it("每种用途 furnish 之后都能认出来（窗户另算）", () => {
    for (const use of ROOM_USES.filter(u => u !== "corridor")) {
      const b = mk(); house(b, [[0, 0], [12, 10]]);
      b.floorplan({ rect: [[0, 0], [12, 10]], y: 1, height: 5, rooms: [{ name: use, use, rect: [[0, 0], [12, 10]] }] });
      const r = analyze(b).interior!.rooms[0];
      expect([use, r.missing.filter(m => !m.startsWith("窗"))]).toEqual([use, []]);
      expect([use, r.light.dark]).toEqual([use, 0]);
    }
  });
  it("几百间房的检查不再是平方级（144 间 < 3s）", () => {
    const b = mk();
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) b.with({ offset: [i * 14, 0, j * 12] }, () => {
      house(b, [[0, 0], [10, 8]], 4);
      b.floorplan({ rect: [[0, 0], [10, 8]], y: 1, height: 4, decor: false, rooms: [{ name: `r${i}-${j}`, use: "storage", rect: [[0, 0], [10, 8]] }] });
    });
    const t0 = Date.now(), r = analyze(b).interior!;
    expect(r.rooms.length).toBe(144);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe("floorplan 门", () => {
  it("doors:'door' 在共用墙上装门；room.door 在外墙开门", () => {
    const b = mk(); house(b, [[0, 0], [12, 8]], 5, false);
    const r = b.floorplan({ rect: [[0, 0], [12, 8]], y: 1, height: 5, doors: "door", decor: false, rooms: [{ name: "a", rect: [[0, 0], [6, 8]], door: "south" }, { name: "b", rect: [[6, 0], [12, 8]] }] });
    expect(r.doorways.length).toBe(2);
    expect(name(b, 6, 1, 4)).toBe("oak_door");
    expect(props(b, 6, 1, 4).facing).toMatch(/east|west/);
    expect(name(b, 3, 1, 8)).toBe("oak_door"); // 外墙南门
    expect(analyze(b).interior!.unreachable).toEqual([]);
  });
});

describe("decorate 软装", () => {
  const room = (style?: string) => { const b = mk(style); house(b, [[0, 0], [12, 10]], 5); return b; };
  it("地毯、墙饰（画/挂框/旗/壁架）、墙角、天花梁、补灯都有，且不覆盖已有方块", () => {
    const b = room("medieval");
    b.set([6, 1, 5], "crafting_table");
    const r = b.decorate({ rect: [[1, 1], [11, 9]], y: 1, height: 5, use: "living", density: 0.8 });
    expect(r.rug).toBeGreaterThan(20);
    expect(r.wall).toBeGreaterThanOrEqual(4);
    expect(r.corners).toBeGreaterThan(0);
    expect(r.beams).toBeGreaterThan(0);
    expect(r.lights).toBeGreaterThan(0);
    expect(name(b, 6, 1, 5)).toBe("crafting_table");
    expect(name(b, 3, 1, 3)).toMatch(/_carpet$/);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("画、挂框是实体，朝向随 with() 旋转；同一脚本两次结果相同", () => {
    const run = () => { const b = mk("generic"); b.with({ rotate: 90 }, () => { house(b, [[0, 0], [12, 10]]); b.decorate({ rect: [[1, 1], [11, 9]], y: 1, height: 5, use: "study", density: 1 }); }); return b; };
    const b = run(), c = run();
    const ents = b.meta.entities;
    expect(ents.some(e => e.id === "minecraft:painting")).toBe(true);
    expect(ents.some(e => e.id === "minecraft:item_frame")).toBe(true);
    for (const e of ents.filter(e => e.id === "minecraft:painting")) {
      const f = (e.nbt as any).value.facing.value;
      // 画挂在墙前一格：朝向的反方向那一格是墙
      const back = [[0, -1], [1, 0], [0, 1], [-1, 0]][f]; // 南0 西1 北2 东3 → 墙在 北/东/南/西
      expect(b.world.get(Math.floor(e.pos[0]) + back[0], e.pos[1], Math.floor(e.pos[2]) + back[1])).toBeDefined();
    }
    expect(JSON.stringify(c.world.toModel())).toBe(JSON.stringify(b.world.toModel()));
    expect(c.meta.entities.length).toBe(ents.length);
  });
  it("主题跟随风格：日式不铺地毯、挂白色挂轴；奇幻用晶簇", () => {
    const j = room("japanese");
    expect(j.decorate({ rect: [[1, 1], [11, 9]], y: 1, height: 5, use: "living", density: 1 }).rug).toBe(0);
    expect(j.world.toModel().palette.some(p => /white_wall_banner/.test(p))).toBe(true);
    const f = room("fantasy");
    f.decorate({ rect: [[1, 1], [11, 9]], y: 1, height: 5, use: "study", density: 1 });
    expect(f.world.toModel().palette.some(p => /amethyst_cluster/.test(p))).toBe(true);
    expect(() => j.decorate({ rect: [[1, 1], [11, 9]], y: 1, theme: "nope" })).toThrow(/未知装饰主题/);
  });
  it("走廊只补灯", () => {
    const b = mk(); house(b, [[0, 0], [20, 4]]);
    const r = b.decorate({ rect: [[1, 1], [19, 3]], y: 1, height: 5, use: "corridor" });
    expect(r.rug + r.wall + r.corners + r.beams).toBe(0);
    expect(r.lights).toBeGreaterThan(0);
  });
});

describe("adorn 外立面", () => {
  it("窗下花箱、窗旁百叶、门旁吊灯、门楣旗帜、爬藤", () => {
    const b = mk("medieval");
    b.fill([-4, 0, -4], [16, 0, 14], "stone");
    b.room({ rect: [[0, 0], [12, 10]], y: 1, height: 6, wall: "stone_bricks", windows: { every: 4, width: 1, height: 2, sill: 2 }, doors: [{ side: "south", at: 8 }] });
    const r = b.adorn({ rect: [[0, 0], [12, 10]], y0: 1, y1: 6, density: 1 })!;
    expect(r.window_boxes).toBeGreaterThan(0);
    expect(r.shutters).toBeGreaterThan(0);
    expect(r.lamps).toBe(2);
    expect(r.banners).toBe(1);
    expect(r.ivy).toBeGreaterThan(0);
    expect(name(b, 8, 4, 11)).toBe("red_wall_banner");
    expect(props(b, 8, 4, 11).facing).toBe("south");
    const sh = b.world.toModel().palette.filter(p => /_trapdoor/.test(p));
    expect(sh.every(p => /open=true/.test(p))).toBe(true);
    expect(analyze(b).floating.blocks).toBe(0);
  });
});

describe("不规则平面：clip 里含船壳墙格", () => {
  it("船员舱沿弯墙仍能摆下床（里墙一排落在墙块上时往里让一格）", () => {
    const b = mk("steampunk");
    b.fill([-2, 0, -2], [14, 0, 10], "spruce_planks");
    const mask: [number, number][] = [];
    for (let z = 0; z <= 8; z++) {
      const e = 12 - Math.abs(z - 4);                       // 船尾收窄的弯墙（东侧）
      for (let x = 0; x <= e; x++) mask.push([x, z]);
      for (let y = 1; y <= 4; y++) { b.set([e, y, z], "spruce_planks"); b.set([0, y, z], "spruce_planks"); }   // 两头的墙格都在 clip 里
    }
    b.furnish({ rect: [[0, 0], [12, 8]], y: 1, use: "bunks", back: "east", mask, height: 4, decor: false });
    let heads = 0;
    for (let x = 0; x <= 12; x++) for (let z = 0; z <= 8; z++) for (const y of [1, 3]) if (/_bed$/.test(name(b, x, y, z) ?? "") && props(b, x, y, z).part === "head") heads++;
    expect(heads).toBeGreaterThanOrEqual(2);
  });
});
