import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { gridLine } from "../src/dsl/hall.js";
import { profile } from "../src/dsl/profile.js";
import { unkey } from "../src/core/world.js";

// 这些用例检验东方木构的构造语汇（蔀戸、长押、懸造、斗栱），在 japanese 风格下运行
const mk = () => { const b = new Dsl({ isKnown: () => true, suggest: () => [] }); b.style("japanese"); return b; };
const name = (b: Dsl, x: number, y: number, z: number) => b.world.get(x, y, z)?.name ?? null;
/** 南低北高的坡地：z 每 2 格降 1，北端 y=30 */
const slope = (b: Dsl, w = 48, d = 48) => b.terrain({ rect: [[0, 0], [w - 1, d - 1]], height: (_x, z) => 30 - Math.floor(z / 2), surface: "grass_block" });

describe("立面 facade", () => {
  it("开间：柱在开间线上，蔀戸有背板，门居中、双扇铰链相对，窗台外挑", () => {
    const b = mk();
    b.fill([0, -1, -3], [16, -1, 3], "stone");
    b.facade({ from: [0, 0], to: [16, 0], y: 0, height: 7, out: "south", bay: 4, infill: ["shitomi", "door", "window", "plaster"] });
    for (const x of [0, 4, 8, 12, 16]) expect(name(b, x, 3, 0)).toBe("stripped_spruce_log");
    expect(name(b, 2, 4, 0)).toBe("oak_trapdoor");
    expect(b.world.get(2, 4, 0)?.props.open).toBe("true");
    expect(name(b, 2, 4, -1)).toBe("dark_oak_planks"); // 蔀戸背板在内侧
    expect(name(b, 6, 0, 0)).toBe("spruce_door"); // 3 格宽开间：单扇居中
    expect(name(b, 6, 1, 0)).toBe("spruce_door");
    expect(name(b, 5, 0, 0)).toBe("spruce_planks");
    expect(name(b, 10, 4, 0)).toBe("spruce_fence"); // 窗：竖棂
    expect(name(b, 10, 2, 1)).toBe("spruce_slab"); // 窗下正好是长押：挑线兼作窗台
    const w = mk();
    w.facade({ from: [0, 0], to: [6, 0], y: 0, height: 4, out: "south", bay: 6, infill: "window" });
    expect(w.world.get(3, 0, 1)?.name).toBe("spruce_stairs"); // 无长押的矮墙：窗台挑在窗下一格外侧
    expect(name(b, 14, 4, 0)).toBe("white_concrete");
    expect(name(b, 14, 0, 0)).toBe("spruce_planks"); // 腰板
    expect(name(b, 5, 2, 0)).toBe("stripped_spruce_log"); // 门头长押通长
    const c = mk();
    c.facade({ from: [0, 0], to: [5, 0], y: 0, height: 6, out: "south", bay: 5, infill: "door" });
    expect(c.world.get(2, 0, 0)?.name).toBe("spruce_door"); expect(c.world.get(3, 0, 0)?.name).toBe("spruce_door");
    expect(c.world.get(2, 0, 0)?.props.hinge).not.toBe(c.world.get(3, 0, 0)?.props.hinge);
    expect(name(b, 5, 2, 1)).toBe("spruce_slab"); // 长押外的挑线
  });
  it("out 与墙不垂直时报问题；对称的开间序列得到对称立面", () => {
    const b = mk();
    b.facade({ from: [0, 0], to: [8, 0], y: 0, height: 5, out: "east" });
    expect(b.issues.some(i => i.type === "bad_facade")).toBe(true);
    const c = mk();
    c.fill([0, -1, -2], [20, -1, 2], "stone");
    c.facade({ from: [0, 0], to: [20, 0], y: 0, height: 6, out: "south", bay: 4, infill: (i, n) => (i === Math.floor(n / 2) ? "door" : i % 2 ? "window" : "shitomi") });
    expect(analyze(c).symmetry.x).toBeGreaterThan(0.97);
  });
  it("recess：填充退进一格，柱仍在墙线上", () => {
    const b = mk();
    b.facade({ from: [0, 0], to: [8, 0], y: 0, height: 5, out: "south", bay: 4, infill: "plaster", recess: 1 });
    expect(name(b, 2, 3, 0)).toBeNull();
    expect(name(b, 2, 3, -1)).toBe("white_concrete");
    expect(name(b, 4, 3, 0)).toBe("stripped_spruce_log");
  });
});

describe("线脚 / 风化 / 楼梯雕饰", () => {
  it("band cornice：倒置台阶挑在外侧、背朝墙", () => {
    const b = mk();
    b.band({ from: [0, 0], to: [4, 0], y: 5, out: "north", block: "stone_brick_stairs" });
    const s = b.world.get(2, 5, -1);
    expect(s?.name).toBe("stone_brick_stairs");
    expect(s?.props).toMatchObject({ half: "top", facing: "south" });
  });
  it("weather：按比例成簇替换、保留楼梯朝向", () => {
    const b = mk();
    b.fill([0, 0, 0], [29, 9, 0], "stone_bricks");
    b.fill([0, 10, 0], [29, 10, 0], "stone_brick_stairs", { props: { facing: "east" } });
    const n = b.weather({ from: [0, 0, 0], to: [29, 10, 0], replace: { stone_bricks: { mossy_stone_bricks: 0.2 }, stone_brick_stairs: { mossy_stone_brick_stairs: 0.5 } } });
    const mossy = [...b.world.blocks.values()].filter(id => b.world.stateOf(id).name === "mossy_stone_bricks").length;
    expect(mossy).toBeGreaterThan(20); expect(mossy).toBeLessThan(110);
    expect(n).toBeGreaterThan(mossy);
    for (let x = 0; x < 30; x++) { const s = b.world.get(x, 10, 0)!; if (s.name.startsWith("mossy")) expect(s.props.facing).toBe("east"); }
  });
  it("木楼梯 railing：两端端柱 + 灯笼顶饰，中间栅栏 + 斜扶手，侧帮下沿锯齿线脚", () => {
    const b = mk();
    b.fill([-4, -1, -2], [2, -1, 8], "stone");
    b.stairs({ from: [0, 0, 0], dir: "south", steps: 6, width: 3, block: "spruce_stairs", railing: true });
    // 朝南时 width 向右（西）扩展：踏步 x=0..-2，两侧栏杆在 x=1 与 x=-3
    for (const x of [1, -3]) {
      expect(name(b, x, 1, 0)).toBe("stripped_spruce_log");
      expect(name(b, x, 3, 0)).toBe("lantern");
      expect(name(b, x, 3, 2)).toBe("spruce_fence");
      expect(b.world.get(x, 4, 2)?.props).toMatchObject({ facing: "south", half: "bottom" });
      expect(b.world.get(x, 2, 3)?.props).toMatchObject({ half: "top" });
      expect(name(b, x, 8, 5)).toBe("lantern");
    }
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("石阶 railing：墙式栏杆 + 雕纹端柱", () => {
    const b = mk();
    b.stairs({ from: [0, 0, 0], dir: "east", steps: 5, width: 2, block: "stone_brick_stairs", solid: "stone_bricks", railing: true });
    expect(name(b, 2, 3, -1)).toBe("stone_brick_wall");
    expect(name(b, 2, 3, 2)).toBe("stone_brick_wall");
    expect(name(b, 0, 1, -1)).toBe("chiseled_stone_bricks");
    expect(name(b, 0, 3, 2)).toBe("stone_brick_slab");
  });
});

describe("屋顶改进", () => {
  it("偶数格宽（40×26）的入母屋 + 椽子 + 翼角仍严格对称", () => {
    const b = mk();
    b.room({ rect: [[0, 0], [39, 25]], y: 1, height: 10, wall: "white_concrete" });
    b.roof({ rect: [[0, 0], [39, 25]], y: 11, type: "irimoya", style: "japanese", overhang: 5, cornerLift: 3, material: "hiwada", fascia: "stripped_spruce_log", rafters: true });
    const a = analyze(b);
    expect(a.symmetry).toEqual({ x: 1, z: 1 });
  });
  it("偶数格宽的殿堂（平地）四面立面、斗栱关于中线对称", () => {
    const b = mk();
    b.fill([-12, 0, -12], [51, 0, 37], "grass_block");
    b.hall({ rect: [[0, 0], [39, 25]], y: 3, height: 10, front: "south", accent: "red_terracotta", baseBlock: "polished_andesite" });
    expect(analyze(b).symmetry.x).toBe(1);
  });
  it("hiwada 入母屋：屋面顶层只有屋面材料（没有木条、封边露在屋面上），山墙为狐格子", () => {
    const b = mk();
    b.room({ rect: [[0, 0], [30, 18]], y: 1, height: 7, wall: "white_concrete" });
    const r = b.roof({ rect: [[0, 0], [30, 18]], y: 8, type: "irimoya", style: "japanese", overhang: 5, cornerLift: 2, material: "hiwada", fascia: "stripped_spruce_log", rafters: true });
    const [[X1, Z1], [X2, Z2]] = r.eaveRect;
    for (let x = X1; x <= X2; x++) for (let z = Z1; z <= Z2; z++) {
      let y = 80; while (y > 0 && !b.world.get(x, y, z)) y--;
      expect(name(b, x, y, z)?.startsWith("blackstone") ?? false, `(${x},${y},${z}) = ${name(b, x, y, z)}`).toBe(true);
    }
    const gable = [...b.world.blocks.values()].map(id => b.world.stateOf(id).name);
    expect(gable).toContain("stripped_dark_oak_log");
    expect(gable).toContain("spruce_planks");
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.symmetry.x).toBe(1); expect(a.symmetry.z).toBe(1);
  });
  it("入母屋山墙脚没有透光的缝：山墙最低一格下面不是半砖（多种跨度、出檐）", () => {
    for (const d of [18, 19, 20, 21, 22, 23]) for (const ov of [4, 5, 6]) {
      const b = mk();
      b.room({ rect: [[0, 0], [34, d]], y: 1, height: 8, wall: "white_concrete" });
      b.roof({ rect: [[0, 0], [34, d]], y: 9, type: "irimoya", style: "japanese", overhang: ov, material: "hiwada" });
      const low = new Map<string, number>();
      for (const [k, id] of b.world.blocks) {
        const n = b.world.stateOf(id).name;
        if (n !== "spruce_planks" && n !== "stripped_dark_oak_log") continue;
        const z = (k % 4096) - 2048, y = (Math.floor(k / 4096) % 4096) - 2048, x = Math.floor(k / 4096 / 4096) - 2048;
        const kk = `${x},${z}`;
        if (!low.has(kk) || y < low.get(kk)!) low.set(kk, y);
      }
      expect(low.size).toBeGreaterThan(0);
      for (const [kk, y] of low) {
        const [x, z] = kk.split(",").map(Number), below = b.world.get(x, y - 1, z);
        expect(below && below.name.endsWith("_slab") && below.props.type === "bottom", `d=${d} ov=${ov} (${x},${y - 1},${z})`).toBeFalsy();
      }
    }
  });
  it("楼梯取代整块台阶：和式屋面上楼梯多于整块", () => {
    const b = mk();
    b.fill([0, 0, 0], [24, 0, 16], "stone");
    const r = b.roof({ rect: [[0, 0], [24, 16]], y: 1, type: "gable", style: "japanese", overhang: 3, material: "kawara" });
    let stairs = 0, full = 0;
    const [[X1, Z1], [X2, Z2]] = r.eaveRect;
    for (let x = X1; x <= X2; x++) for (let z = Z1; z <= Z2; z++) {
      let y = 60; while (y > 0 && !b.world.get(x, y, z)) y--;
      const n = name(b, x, y, z)!;
      if (n === "deepslate_tile_stairs") stairs++; else if (n === "deepslate_tiles") full++;
    }
    expect(stairs).toBeGreaterThan(full);
  });
});

describe("懸造柱网 stilts", () => {
  it("gridLine 含两端、均分、关于中点对称", () => {
    expect(gridLine(0, 12, 6)).toEqual([0, 6, 12]);
    expect(gridLine(0, 14, 6)).toEqual([0, 7, 14]);
    expect(gridLine(0, 20, 6)).toEqual([0, 7, 13, 20]);
    for (const [a, b, st] of [[3, 42, 4], [0, 39, 8], [10, 35, 6]]) { const g = gridLine(a, b, st); expect(g.map(v => a + b - v).reverse()).toEqual(g); }
  });
  it("坡地：柱长不一、贯不穿山体、平台带栏杆、无悬空", () => {
    const b = mk();
    slope(b);
    const r = b.stilts({ rect: [[10, 20], [34, 40]], top: 32, every: 6, nuki: 5 });
    expect(r.legs.max - r.legs.min).toBeGreaterThanOrEqual(8);
    expect(r.levels.length).toBeGreaterThanOrEqual(2);
    expect(r.levels.length).toBeLessThanOrEqual(5);
    expect(r.pillars[0].size).toBe(2);
    expect([...b.world.blocks.values()].some(id => b.world.stateOf(id).name === "stripped_dark_oak_log")).toBe(true); // 贯默认整块横木、比柱深一档
    // 贯层上没有任何贯方块被放进原地面以下（地形格不被覆盖）
    for (const y of r.levels) for (let x = 10; x <= 34; x++) for (let z = 20; z <= 40; z++) {
      const s = b.world.get(x, y, z);
      if (s?.name === "stripped_dark_oak_log") expect(30 - Math.floor(z / 2)).toBeLessThan(y);
    }
    expect(name(b, 20, 33, 40)).not.toBeNull(); // 栏杆
    // 缺省地板是顺伸出方向的长板，夹浅色板缝，左右对称
    const row = Array.from({ length: 19 }, (_, i) => name(b, 20, 32, 21 + i));
    expect(row).toContain("spruce_planks"); expect(row).toContain("stripped_spruce_log");
    expect([...row].reverse()).toEqual(row);
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.pillars.ungrounded).toBe(0);
  });
  it("tieBeams 只连相邻两柱，整段穿过地形时不放", () => {
    const b = mk();
    b.fill([0, 0, 0], [20, 0, 0], "stone");
    b.asTerrain(() => b.fill([9, 1, 0], [11, 6, 0], "stone")); // 两柱之间一块凸起的岩石
    const ps = [0, 8, 12, 20].map(x => b.pillar({ at: [x, 0], top: 10 }));
    b.tieBeams({ pillars: ps, levels: [4, 8], dirs: ["x"] });
    expect(name(b, 4, 4, 0)).toBe("spruce_planks");
    expect(name(b, 10, 4, 0)).toBe("stone"); // 穿过岩石的一段没放
    expect(name(b, 10, 8, 0)).toBe("spruce_planks"); // 岩石上方照常
    expect(name(b, 16, 4, 0)).toBe("spruce_planks");
  });
});

describe("殿堂 hall", () => {
  it("坡地：靠山一侧石台基、下坡一侧懸造柱网，正门居中，屋顶近黑，无悬空无问题", () => {
    const b = mk();
    slope(b, 64, 64);
    // 后部（北）地面约 y=24..26，地板 y-1=26
    const h = b.hall({ rect: [[16, 8], [44, 28]], y: 27, height: 7, front: "south", bay: 4, veranda: 2 });
    expect(h.podium).toBeGreaterThan(50);
    expect(h.stilts && h.stilts.count).toBeGreaterThan(4);
    // z=14 原地面 23，地板 26：其间两格为石台基
    expect(["stone_bricks", "cobblestone", "mossy_stone_bricks"]).toContain(name(b, 30, 25, 14));
    expect(name(b, 30, 27, 27)).toBe("spruce_door"); // 填充退进一格
    expect(h.roof!.peakY).toBeGreaterThan(40);
    const top = (x: number, z: number) => { let y = 90; while (y > 0 && !b.world.get(x, y, z)) y--; return name(b, x, y, z); };
    expect(top(30, 18)?.startsWith("blackstone")).toBe(true);
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.pillars.ungrounded).toBe(0);
    expect(b.issues.filter(i => i.type !== "info")).toEqual([]);
    // 缺省出檐：回廊外再挑 ≥ 4 格
    expect(h.roof!.eaveRect[0][0]).toBeLessThanOrEqual(16 - 2 - 4);
  });
  it("单一石材台基脚下也会长青苔（不是一刀切的灰墙）", () => {
    const b = mk();
    slope(b, 64, 64);
    b.hall({ rect: [[16, 8], [44, 28]], y: 27, height: 7, baseBlock: "stone_bricks" });
    expect([...b.world.blocks.values()].some(id => b.world.stateOf(id).name.startsWith("mossy_"))).toBe(true);
  });
  it("地板低于大片原地面时报 hall_buried", () => {
    const b = mk();
    slope(b);
    b.hall({ rect: [[10, 4], [30, 20]], y: 20, roof: false });
    expect(b.issues.some(i => i.type === "hall_buried")).toBe(true);
  });
});

describe("室内 floorplan", () => {
  const house = (rooms: Parameters<Dsl["floorplan"]>[0]["rooms"]) => {
    const b = mk();
    b.fill([-3, -1, -3], [23, -1, 17], "stone");
    b.room({ rect: [[0, 0], [20, 14]], y: 0, height: 5, wall: "white_concrete", doors: [{ side: "south", at: 5 }] });
    b.floorplan({ rect: [[0, 0], [20, 14]], y: 0, height: 5, rooms });
    return b;
  };
  it("隔墙、共用墙门洞、按用途布置；每个房间都能从正门走进去", () => {
    const b = house([
      { name: "店", use: "shop", rect: [[0, 6], [10, 14]], back: "north" },
      { name: "厨房", use: "kitchen", rect: [[10, 6], [20, 14]] },
      { name: "座敷", use: "living", rect: [[0, 0], [10, 6]] },
      { name: "寝室", use: "bedroom", rect: [[10, 0], [20, 6]] },
    ]);
    expect(name(b, 10, 2, 10)).not.toBeNull(); // 隔墙
    const names = [...b.world.blocks.values()].map(id => b.world.stateOf(id).name);
    for (const n of ["red_bed", "furnace", "barrel", "lime_carpet"]) expect(names).toContain(n);
    const a = analyze(b);
    expect(a.interior!.rooms).toHaveLength(4);
    expect(a.interior!.unreachable).toEqual([]);
    expect(b.meta.rooms[0].rect).toEqual([[1, 7], [9, 13]]);
  });
  it("与其他房间没有共用墙段的封闭房间报走不进", () => {
    const b = mk();
    b.fill([-3, -1, -3], [23, -1, 17], "stone");
    b.room({ rect: [[0, 0], [20, 14]], y: 0, height: 5, wall: "white_concrete", doors: [{ side: "south", at: 3 }] });
    b.floorplan({ rect: [[0, 0], [20, 14]], y: 0, height: 5, rooms: [{ name: "前室", use: "corridor", rect: [[0, 6], [20, 14]] }, { name: "密室", use: "storage", rect: [[8, 0], [12, 4]] }] });
    const a = analyze(b);
    expect(a.interior!.unreachable).toEqual(["密室"]);
  });
  it("stairwell：上层楼板开洞，楼梯可达上层", () => {
    const b = mk();
    b.fill([0, -1, 0], [12, -1, 12], "stone");
    b.fill([0, 5, 0], [12, 5, 12], "spruce_planks");
    const r = b.stairwell({ from: [2, 0, 2], dir: "south", to: 6, width: 2 });
    expect(r!.steps).toBe(6);
    expect(name(b, 2, 5, 6)).toBeNull(); // 楼板被开洞
    expect(name(b, 2, 5, 7)).toBe("spruce_stairs");
  });
});

describe("选址 scanSite", () => {
  it("在南坡上选出朝南、前沿净空落在目标范围内、避开水面的候选", () => {
    const b = mk();
    const W = 96, D = 96;
    // 北高南低：北半部平缓（主体），南半部陡坡；东侧一条窄沟有水
    const ground = Array.from({ length: W * D }, (_, i) => { const x = i % W, z = Math.floor(i / W); return Math.round((z < 40 ? 90 - z * 0.2 : 82 - (z - 40) * 0.9) - (x > 70 && x < 78 ? 20 : 0)); });
    const water = ground.map((_, i) => ((i % W) > 70 && (i % W) < 78 ? 70 : -999));
    (b as any).site = { data: { ground, water, trees: ground.map(() => 0), size: [W, D] }, W, D, ops: [] };
    const c = b.scanSite({ main: [30, 20], front: [20, 12], drop: [16, 30], terrain: "slope", water: "avoid" });
    expect(c.length).toBeGreaterThan(0);
    const best = c[0];
    expect(best.facing).toBe("south");
    expect(best.drop).toBeGreaterThanOrEqual(16); expect(best.drop).toBeLessThanOrEqual(30);
    expect(best.water).toBe(0);
    expect(best.main[1][0]).toBeLessThan(71);
    expect(b.logs.some(l => l.startsWith("scanSite"))).toBe(true);
    expect(b.issues.some(i => i.type === "too_big")).toBe(false);
    expect(best.behind).toBeGreaterThanOrEqual(0); // 背后是更高的缓坡
    // 无 drop / 无附属体也能用；占地上限可调
    const any = mk(); (any as any).site = (b as any).site;
    expect(any.scanSite({ main: [16, 16] }).length).toBeGreaterThan(0);
    expect(any.scanSite({ main: [16, 16], facing: "north" }).every(c => c.facing === "north")).toBe(true);
    expect(() => any.scanSite({ main: [16, 16], facing: "up" as any })).toThrow(/facing/);
    any.scanSite({ main: [40, 40], maxCover: 0.1 });
    expect(any.issues.some(i => i.type === "too_big")).toBe(true);
    // 临水：prefer 的最佳候选比 avoid 离水近，且主体不压水
    const near = (o: any) => { const t = mk(); (t as any).site = (b as any).site; return t.scanSite({ main: [16, 16], ...o })[0]; };
    const pw = near({ water: "prefer" }), aw = near({ water: "avoid" });
    expect(pw.nearWater).toBeGreaterThan(aw.nearWater);
    expect(pw.water).toBe(0);
  });
});

describe("薄壳场地上的深挖", () => {
  it("挖得比地形壳深：新地表下补土，基座不会一路填到世界底部", () => {
    const b = mk();
    b.fill([-30, 0, -30], [30, 0, 30], "bedrock"); // 世界底部
    b.terrain({ rect: [[-20, -20], [20, 20]], height: 40, surface: "grass_block", shell: 2 });
    b.excavate({ rect: [[-6, -6], [6, 6]], y: 30, blend: 0 });
    expect(name(b, 0, 30, 0)).toBe("grass_block");
    expect(name(b, 0, 29, 0)).not.toBeNull(); // 新地表下有土
    b.foundation({ rect: [[-8, -8], [8, 8]], top: 30, block: "stone_bricks" });
    for (let y = 1; y < 26; y++) expect(name(b, 0, y, 0), `y=${y}`).not.toBe("stone_bricks");
  });
});

describe("基座收分", () => {
  it("foundation batter：外圈随高度收分，边沿为楼梯", () => {
    const b = mk();
    b.fill([-10, 0, -10], [20, 0, 20], "grass_block");
    b.foundation({ rect: [[0, 0], [10, 10]], top: 9, block: "stone_bricks", batter: true });
    expect(name(b, -1, 6, 5)).toBe("stone_brick_stairs");
    expect(name(b, -2, 3, 5)).toBe("stone_brick_stairs");
    expect(name(b, -1, 5, 5)).toBe("stone_bricks");
    expect(name(b, -1, 7, 5)).toBeNull();
    expect(analyze(b).floating.blocks).toBe(0);
  });
});

describe("栏杆 balustrade", () => {
  it("望柱默认每 6 格、与横放原木扶手齐平（2 格高，不成一排城垛）", () => {
    const b = mk();
    b.railing({ path: [[0, 0], [12, 0]], y: 1, style: "balustrade", post: "red_terracotta" });
    const posts = Array.from({ length: 13 }, (_, x) => x).filter(x => name(b, x, 1, 0) === "red_terracotta");
    expect(posts).toEqual([0, 6, 12]);
    for (let x = 0; x <= 12; x++) { expect(name(b, x, 3, 0)).toBeNull(); expect(name(b, x, 2, 0)).toBe(posts.includes(x) ? "red_terracotta" : "stripped_spruce_log"); } // 2 格高，望柱与原木扶手齐平
    expect(b.world.get(3, 2, 0)?.props.axis).toBe("x");
  });
});

describe("和式举折", () => {
  it("凹曲线四档逐级变陡（0.25→0.5→0.75→1，各占一段，不是直坡加檐口一弯）", () => {
    const p = profile({ cells: 20, style: "japanese", zones: { start: 6 } });
    expect(p.segs[0]).toBe(2);
    expect(p.segs[p.segs.length - 1]).toBe(5);
    // 四档都出现，而且每档都占一段（不是长直坡 + 檐口一弯），1:1 的陡段只在脊侧几格
    const count = (k: number) => p.segs.filter(v => v === k).length;
    for (const k of [2, 3, 4]) expect(count(k)).toBeGreaterThanOrEqual(4);
    expect(count(5)).toBeGreaterThanOrEqual(1); expect(count(5)).toBeLessThanOrEqual(4);
    let run = 1, maxRun = 1;
    for (let i = 1; i < p.segs.length; i++) { run = p.segs[i] === p.segs[i - 1] ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
    expect(maxRun).toBeLessThanOrEqual(8); // 旧版是 15 格直坡 + 5 格陡顶
    expect(p.violations).toEqual([]);
  });
  it("入母屋：端部四坡升到约 1/3–1/2 再起山墙，山墙三角 ≥ 7 格高", () => {
    const b = mk();
    const r = b.roof({ rect: [[0, 0], [39, 25]], y: 20, type: "irimoya", style: "japanese", overhang: 6, material: "hiwada" });
    // 山墙底边（格子山墙的横木）所在高度 ≈ 屋脊高度的 40% 以上
    const logs: number[] = []; let eave = Infinity;
    for (const [k, id] of b.world.blocks) { const y = unkey(k)[1]; eave = Math.min(eave, y); if (b.world.stateOf(id).name === "stripped_dark_oak_log") logs.push(y); }
    const base = Math.min(...logs);
    const f = (base - eave) / (r.peakY - eave);
    expect(f).toBeGreaterThan(0.3); // 端部四坡有一段像样的裙边
    expect(f).toBeLessThan(0.55); // 山墙不退得太深（否则正面读成四坡顶）
    expect(r.peakY - base).toBeGreaterThanOrEqual(7); // 山墙三角大而醒目
  });
});

describe("枫树红叶不算地面", () => {
  it("nether_wart_block 不被当成地面或挖填（v1.6/v2.0 的假填方）", async () => {
    const { isNaturalGround, isVegetation } = await import("../src/site/site.js");
    const { isGround } = await import("../src/dsl/builder.js");
    expect(isNaturalGround("nether_wart_block")).toBe(false);
    expect(isVegetation("nether_wart_block")).toBe(true);
    expect(isGround("nether_wart_block")).toBe(false);
    const b = mk();
    b.terrain({ rect: [[0, 0], [20, 20]], height: () => 10, surface: "grass_block" });
    expect(b.tree({ at: [10, 10], kind: "maple" })).not.toBe(false);
    expect(b.groundY(10, 10)).toBe(10);
  });
});

describe("高墙立面分层", () => {
  it("墙高 ≥ 8：门头长押之上是白色小壁，蔀戸只在两道长押之间", () => {
    const b = mk();
    b.facade({ from: [0, 0], to: [8, 0], y: 0, height: 12, out: "south", bay: 4, infill: "shitomi", beam: "red_terracotta" });
    const head = Math.round(12 * 0.6);
    expect(name(b, 2, head, 0)).toBe("red_terracotta"); // 内法长押
    for (let y = head + 1; y < 11; y++) expect(name(b, 2, y, 0)).toBe("white_concrete");
    expect(name(b, 2, head - 1, 0)).toBe("oak_trapdoor");
    expect(name(b, 2, 3, 0)).toBe("oak_trapdoor");
    const low = mk();
    low.facade({ from: [0, 0], to: [8, 0], y: 0, height: 7, out: "south", bay: 4, infill: "shitomi" });
    expect(name(low, 2, 5, 0)).toBe("oak_trapdoor"); // 矮墙不变
    const w = mk();
    w.facade({ from: [0, 0], to: [8, 0], y: 0, height: 7, out: "south", bay: 4, infill: "window" });
    expect(name(w, 2, 4, 0)).toBe("spruce_fence");
    expect(name(w, 2, 4, -1)).toBe("white_concrete"); // 窗棂后衬障子
  });
});

describe("屋面无夹缝", () => {
  it("下半砖上面不压整块（否则留一道透光的半格缝，如屋脊下）", () => {
    for (const [d, ov] of [[27, 6], [23, 6], [25, 5], [18, 4]]) {
      const b = mk();
      b.roof({ rect: [[0, 0], [39, d]], y: 30, type: "irimoya", style: "japanese", overhang: ov, cornerLift: 1, material: "hiwada", fascia: "stripped_spruce_log", rafters: true });
      const bad: string[] = [];
      for (const [k, id] of b.world.blocks) {
        const s = b.world.stateOf(id);
        if (!s.name.endsWith("_slab") || s.props.type !== "bottom") continue;
        const [x, y, z] = unkey(k), up = b.world.get(x, y + 1, z);
        if (up && !/_slab|_stairs/.test(up.name)) bad.push(`${x},${y},${z}`);
      }
      expect(bad, `depth ${d} ov ${ov}`).toEqual([]);
    }
  });
});

describe("翼角起翘", () => {
  it("角部比檐口中段高出的不超过 cornerLift（此前借用举折剖面，实际翘起 3 格以上）", () => {
    for (const [style, lift, cap] of [["japanese", 2, 2], [undefined, 2, 2]] as const) {
      const b = mk();
      const r = b.roof({ rect: [[0, 0], [39, 27]], y: 30, type: "hip", style: style as any, overhang: 8, cornerLift: lift, material: "hiwada" });
      const [[X1, Z1], [X2]] = r.eaveRect;
      const top = (x: number, z: number) => { let y = 80; while (y > 0 && !b.world.get(x, y, z)) y--; return y; };
      const mid = top(Math.round((X1 + X2) / 2), Z1), corner = top(X1, Z1);
      expect(corner - mid, `${style}`).toBeLessThanOrEqual(Math.ceil(cap) + 1);
      expect(corner - mid).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("粗柱落地", () => {
  it("2×2 柱的某个柱脚格下面是空的时，础石向下补到实地", () => {
    const b = mk();
    b.fill([0, 0, 0], [4, 10, 4], "stone");
    b.fill([1, 5, 1], [1, 9, 1], null); // 柱脚下是一块悬着的地表（下面掏空了 5 格）
    b.pillar({ at: [0, 0], top: 20, size: 2, base: "stone_bricks" });
    expect(analyze(b).pillars.ungrounded).toBe(0);
    expect(name(b, 1, 6, 1)).toBe("stone_bricks"); expect(name(b, 1, 9, 1)).toBe("stone_bricks");
  });
});

describe("翼廊 wings", () => {
  it("正面两端各一座低矮小殿，关于中线对称、落地、屋脊低于主殿檐口", () => {
    const b = mk();
    b.fill([-22, 0, -40], [69, 0, 45], "grass_block"); // 关于殿堂中线 x=23.5 对称
    const h = b.hall({ rect: [[0, 0], [47, 25]], y: 3, height: 14, front: "north", open: ["north"], accent: "red_terracotta", baseBlock: "polished_andesite", wings: true });
    expect(h.wings.length).toBe(2);
    const [l, r] = h.wings;
    expect(l.veranda[0][0] + r.veranda[1][0]).toBe(47); // 左右对称
    expect(l.veranda[1][1]).toBeLessThan(0); // 在正面（北）之外
    expect(l.roof!.peakY).toBeLessThan(h.wallTop + 2);
    const a = analyze(b);
    expect(a.floating.blocks).toBe(0);
    expect(a.symmetry.x).toBeGreaterThan(0.97);
    expect(b.issues.filter(i => i.type !== "info")).toEqual([]);
  });
  it("屋脊收头最多高半格（ridgeEnds 再大也不叠出竖柱）", () => {
    const b = mk();
    const r = b.roof({ rect: [[0, 0], [39, 25]], y: 20, type: "irimoya", style: "japanese", overhang: 6, material: "hiwada", ridgeEnds: 3 });
    const plain = mk().roof({ rect: [[0, 0], [39, 25]], y: 20, type: "irimoya", style: "japanese", overhang: 6, material: "hiwada" });
    expect(r.peakY).toBe(plain.peakY);
  });
});

describe("斗栱不顶穿屋面", () => {
  it("殿堂屋面顶层看不到斗栱/木构（从上往下第一块都是屋面、封檐或山墙材料）", () => {
    const b = mk();
    b.fill([-20, 0, -20], [71, 0, 45], "grass_block");
    const h = b.hall({ rect: [[0, 0], [51, 23]], y: 3, height: 15, front: "north", accent: "red_terracotta", baseBlock: "polished_andesite" });
    const [[X1, Z1], [X2, Z2]] = h.roof!.eaveRect;
    const bad: string[] = [];
    for (let x = X1; x <= X2; x++) for (let z = Z1; z <= Z2; z++) {
      let y = 80; while (y > 0 && !b.world.get(x, y, z)) y--;
      const n = b.world.get(x, y, z)!.name;
      if (n === "spruce_stairs") bad.push(`${x},${y},${z}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("贯对齐", () => {
  it("同一 top 的两组柱网（柱长不同）贯在同一组高度上", () => {
    const b = mk();
    slope(b, 64, 64);
    const deep = b.stilts({ rect: [[10, 34], [30, 50]], top: 34, deck: false });
    const shallow = b.stilts({ rect: [[34, 20], [54, 32]], top: 34, deck: false });
    expect(shallow.levels.length).toBeGreaterThan(0);
    for (const y of shallow.levels) expect(deep.levels).toContain(y);
  });
});
