import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Dsl } from "../src/dsl/index.js";
import { analyzeCraft } from "../src/mech/analyze.js";
import { aeroCatalog, aeroRole, airPressure, altitudeFor } from "../src/mech/aero.js";
import { gameCatalog, useGameCatalog, type GameCatalog } from "../src/core/game.js";
import { activateGameCatalog } from "../src/core/game-load.js";
import { isKnownBlock, moddedPropDomain, suggestBlocks } from "../src/core/textures.js";
import type { V3 } from "../src/dsl/builder.js";

// 测试用目录：形状与 mod 导出的 voxelcraft-catalog@1 相同。模组方块 id 是为测试写的（真实 id 以游戏导出的目录为准），
// 质量与 levitite 升力取 Aeronautics 1.3 / Sable 2.0 的已知默认值。
const FIXTURE: GameCatalog = {
  format: "voxelcraft-catalog@1", mc: "1.21.1",
  mods: [{ id: "create" }, { id: "aeronautics" }, { id: "simulated" }, { id: "sable" }],
  physics: { engine: "sable", defaultMass: 1, massRules: 3, floatingMaterials: 1 },
  blocks: {
    "minecraft:oak_planks": { c: "#8f7748", m: 0.5 },
    "minecraft:stone": { c: "#707070", m: 2 },
    "minecraft:iron_block": { c: "#a7a7a7", m: 4 },
    "aeronautics:levitite": { c: "#c8b8f0", f: { lift: 10, noSelfLift: true } },
    "simulated:physics_assembler": { c: "#999999" },
    "aeronautics:adjustable_burner": { c: "#704020", p: { lit: ["false", "true"] }, d: { lit: "false" } },
    "aeronautics:envelope": { c: "#eeeeee", m: 0.25 },
    "aeronautics:andesite_propeller": { c: "#a0a090", p: { facing: ["north", "east", "south", "west", "up", "down"] }, d: { facing: "north" }, open: true },
    "create:creative_motor": { c: "#605050", p: { facing: ["north", "east", "south", "west", "up", "down"] }, d: { facing: "north" } },
    "create:shaft": { c: "#808080", p: { axis: ["x", "y", "z"] }, d: { axis: "y" }, open: true },
    "create:blaze_burner": { c: "#303030" },
    "aeronautics:steering_wheel": { c: "#6a4a30", p: { facing: ["north", "east", "south", "west"] }, d: { facing: "north" } },
    "create:hidden_thing": { c: "#000000", noItem: true },
  },
};

const mk = () => new Dsl({ isKnown: isKnownBlock, suggest: n => suggestBlocks(n), domain: n => moddedPropDomain(n) });
const run = (b: Dsl) => analyzeCraft({ world: b.world, craft: b.meta.craft!, parts: b.meta.parts, cells: b.meta.craftCells, terrain: b.meta.terrain, rooms: b.meta.rooms });
const types = (r: { issues: { type: string }[] }) => r.issues.map(i => i.type);

afterEach(() => useGameCatalog(null));

/** 5×9 木甲板 + 组装器 + 舵轮；extra 在 craft 回调里加东西 */
function ship(b: Dsl, extra: (b: Dsl) => void, cfg: Record<string, any> = {}) {
  b.craft({ kind: "airship", facing: "north", ...cfg }, () => {
    b.fill([-2, 70, -4], [2, 70, 4], "oak_planks");
    b.set([0, 71, 3], "simulated:physics_assembler");
    b.set([0, 71, -4], "aeronautics:steering_wheel");
    extra(b);
  });
  return run(b);
}

describe("气压与高度（Aeronautics 规则）", () => {
  it("p(y) 的分段线性，与反函数一致", () => {
    expect(airPressure(40)).toBe(1);
    expect(airPressure(63)).toBe(1);
    expect(airPressure(150)).toBeCloseTo(0.71);
    expect(airPressure(263)).toBeCloseTo(0.45);
    expect(airPressure(320)).toBe(0);
    expect(airPressure(400)).toBe(0);
    for (const y of [80, 150, 200, 290]) expect(altitudeFor(airPressure(y))).toBeCloseTo(y, 5);
  });
});

describe("游戏目录：DSL 接受这局游戏的模组方块", () => {
  it("没有目录时模组 id 是未知方块；有目录时接受并按游戏地图色", () => {
    const a = mk();
    a.set([0, 0, 0], "aeronautics:levitite");
    expect(a.issues.some(i => i.type === "unknown_block")).toBe(true);
    useGameCatalog(FIXTURE);
    const b = mk();
    b.set([0, 0, 0], "aeronautics:levitite");
    b.set([1, 0, 0], "aeronautics:andesite_propeller", { facing: "up" });
    expect(b.issues.filter(i => i.type === "unknown_block")).toEqual([]);
    expect(b.world.get(1, 0, 0)!.props.facing).toBe("up");
    b.set([2, 0, 0], "aeronautics:levitit");
    const bad = b.issues.find(i => i.type === "unknown_block");
    expect(bad?.message).toContain("aeronautics:levitite"); // 候选来自游戏目录
  });

  it("从文件激活：显式路径或 VOXELCRAFT_CATALOG", () => {
    const d = mkdtempSync(join(tmpdir(), "vc-cat-"));
    mkdirSync(join(d, "scans"));
    writeFileSync(join(d, "catalog.json"), JSON.stringify(FIXTURE));
    expect(activateGameCatalog(join(d, "nope.json"))).toBeNull();
    expect(gameCatalog()).toBeNull();
    expect(activateGameCatalog(join(d, "catalog.json"))).toBe(join(d, "catalog.json"));
    expect(gameCatalog()?.blocks["aeronautics:levitite"].f?.lift).toBe(10);
    useGameCatalog(null);
    process.env.VOXELCRAFT_CATALOG = join(d, "catalog.json");
    try { expect(activateGameCatalog(undefined)).toBe(join(d, "catalog.json")); } finally { delete process.env.VOXELCRAFT_CATALOG; }
  });

  it("角色识别：按真实 id 归类，blaze_burner 不是热气燃烧器", () => {
    useGameCatalog(FIXTURE);
    expect(aeroRole("aeronautics:levitite")).toBe("levitite");
    expect(aeroRole("simulated:physics_assembler")).toBe("assembler");
    expect(aeroRole("aeronautics:adjustable_burner")).toBe("burner");
    expect(aeroRole("create:blaze_burner")).toBeNull();
    expect(aeroRole("create:creative_motor")).toBe("source");
    expect(aeroRole("create:shaft")).toBe("kinetic");
    expect(aeroRole("aeronautics:steering_wheel")).toBe("helm");
    expect(aeroRole("oak_planks")).toBeNull();
    expect(aeroCatalog().propeller).toEqual(["aeronautics:andesite_propeller"]);
  });
});

describe("Aeronautics 核算", () => {
  it("没有目录时飞艇仍用通用模型；有目录自动切换；physics:generic 可强制通用", () => {
    expect(ship(mk(), () => {}).report.physics).toBeUndefined();
    useGameCatalog(FIXTURE);
    expect(ship(mk(), () => {}).report.physics).toBe("aeronautics");
    expect(ship(mk(), () => {}, { physics: "generic" }).report.physics).toBeUndefined();
  });

  it("质量用游戏数据：木板 0.5，无规则方块 1", () => {
    useGameCatalog(FIXTURE);
    const r = ship(mk(), () => {});
    // 45 块木板 × 0.5 + 组装器 1 + 舵轮 1
    expect(r.report.mass.kpg).toBe(24.5);
    expect(r.report.mass.weight).toBeCloseTo(24.5 * 11, 1);
  });

  it("只有 levitite：托得住但只能悬停；少了就飞不起来，并给出要加几块", () => {
    useGameCatalog(FIXTURE);
    const ok = ship(mk(), b => { b.set([-1, 71, 0], "aeronautics:levitite"); b.set([1, 71, 0], "aeronautics:levitite"); b.set([0, 71, 0], "aeronautics:levitite"); });
    expect(ok.report.lift.canFly).toBe(true);
    expect(types(ok)).toContain("aero_hover_only");
    expect(types(ok)).not.toContain("aero_cannot_lift");
    expect(ok.report.levitite).toMatchObject({ blocks: 3, capacity: 30 });
    const heavy = ship(mk(), b => { b.set([0, 71, 0], "aeronautics:levitite"); b.fill([-2, 69, -4], [2, 69, 4], "stone"); });
    expect(heavy.report.lift.canFly).toBe(false);
    const msg = heavy.issues.find(i => i.type === "aero_cannot_lift")!.message;
    expect(msg).toMatch(/加 \d+ 块 levitite/);
  });

  it("组装器、操纵台、连通性", () => {
    useGameCatalog(FIXTURE);
    const b = mk();
    b.craft({ kind: "airship", facing: "north" }, () => {
      b.fill([-2, 70, -4], [2, 70, 4], "oak_planks");
      b.set([0, 80, 0], "aeronautics:levitite"); // 悬空，没连到船体
    });
    const r = run(b);
    expect(types(r)).toEqual(expect.arrayContaining(["aero_no_assembler", "aero_no_helm", "aero_disconnected"]));
  });

  it("热气囊：封闭气囊按燃烧器供气算升力；燃烧器不够、气囊漏气、出口被挡都会报", () => {
    useGameCatalog(FIXTURE);
    // 气囊：外 7×5×7 的空心盒（内部 5×3×5 = 75 m³），底面中心开口，燃烧器在开口正下方
    const balloon = (b: Dsl, o: { open?: boolean; block?: boolean; burners?: number } = {}) => {
      b.fill([-3, 72, -3], [3, 76, 3], "aeronautics:envelope", { hollow: true });
      b.set([0, 72, 0], null);
      if (o.open) b.set([0, 76, 0], null);
      b.set([0, 71, 0], "aeronautics:adjustable_burner");
      if (o.block) b.set([0, 72, 0], "oak_planks");
    };
    const r = ship(mk(), b => balloon(b));
    expect(r.report.balloons).toEqual([expect.objectContaining({ volumeM3: 76, burners: 1, hotAirM3: 76, open: false })]);
    expect(r.report.lift.total).toBeGreaterThan(0);
    // 热气托举 1.5 × 76 = 114 > 自重 → 能飞，有平衡高度
    expect(r.report.lift.canFly).toBe(true);
    expect(r.report.altitude.equilibriumY).toBeGreaterThan(63);
    expect(types(r)).not.toContain("aero_hover_only");
    expect(types(ship(mk(), b => balloon(b, { open: true })))).toContain("aero_balloon_open");
    expect(types(ship(mk(), b => balloon(b, { block: true })))).toContain("aero_burner_blocked");
    // 大气囊（内部 > 500 m³）只有一台燃烧器
    const big = ship(mk(), b => {
      b.fill([-6, 72, -6], [6, 78, 6], "aeronautics:envelope", { hollow: true });
      b.set([0, 72, 0], null);
      b.set([0, 71, 0], "aeronautics:adjustable_burner");
    });
    expect(big.report.balloons[0].hotAirM3).toBe(500);
    expect(types(big)).toContain("aero_burner_short");
  });

  it("螺旋桨要接到动力源；接上后有推力和极速", () => {
    useGameCatalog(FIXTURE);
    const lev = (b: Dsl) => { for (const x of [-1, 0, 1]) b.set([x, 71, 0], "aeronautics:levitite"); };
    const loose = ship(mk(), b => { lev(b); b.set([0, 71, 5], "aeronautics:andesite_propeller", { facing: "south" }); });
    expect(types(loose)).toContain("aero_unpowered");
    const ok = ship(mk(), b => {
      lev(b);
      b.set([0, 71, 1], "create:creative_motor", { facing: "south" });
      b.set([0, 71, 2], "create:shaft", { axis: "z" });
      b.set([0, 71, 4], "aeronautics:andesite_propeller", { facing: "north" });
      b.set([0, 71, 3], "create:shaft", { axis: "z" });
    }, { rpm: 128 });
    expect(types(ok)).not.toContain("aero_unpowered");
    expect(ok.report.propulsion).toMatchObject({ rpm: 128, axial: 1, unpowered: 0 });
    expect(ok.report.propulsion.topSpeed).toBeGreaterThan(0);
    expect(ok.report.propulsion.topSpeed).toBeLessThanOrEqual(12.8);
    // 朝船尾的螺旋桨同样是纵向推进（转向决定方向）；只有侧向的报 aero_no_axial
    const aft = ship(mk(), b => { lev(b); b.set([0, 71, 1], "create:creative_motor", { facing: "south" }); b.set([0, 71, 2], "aeronautics:andesite_propeller", { facing: "south" }); });
    expect(aft.report.propulsion.axial).toBe(1);
    const side = ship(mk(), b => { lev(b); b.set([0, 71, 1], "create:creative_motor", { facing: "east" }); b.set([1, 71, 1], "aeronautics:andesite_propeller", { facing: "east" }); });
    expect(types(side)).toContain("aero_no_axial");
  });

  it("配平：升力全在船首会报 aero_trim；升力在重物下方报 aero_top_heavy", () => {
    useGameCatalog(FIXTURE);
    const bow = ship(mk(), b => { for (const x of [-1, 0, 1]) b.set([x, 71, -3], "aeronautics:levitite"); });
    expect(types(bow)).toContain("aero_trim");
    const low = ship(mk(), b => {
      for (const x of [-1, 0, 1]) b.set([x, 69, 0], "aeronautics:levitite");
      b.fill([-2, 71, -1], [2, 72, 1], "iron_block");
    });
    expect(types(low)).toContain("aero_top_heavy");
  });

  it("生存模式拿不到物品的方块会报出来", () => {
    useGameCatalog(FIXTURE);
    expect(types(ship(mk(), b => b.set([2, 71, 0], "create:hidden_thing")))).toContain("aero_no_item");
  });
});

describe("脚本侧：weigh().aero 与 aeroBlock", () => {
  it("weigh 给出 levitite 块数、热气体积与燃烧器数", () => {
    useGameCatalog(FIXTURE);
    const b = mk();
    let w: any;
    b.craft({ kind: "airship" }, () => {
      b.fill([-2, 70, -4], [2, 70, 4], "oak_planks");
      b.fill([-1, 71, -1], [1, 71, 1], "iron_block");
      w = b.weigh();
    });
    expect(w.aero.kpg).toBe(22.5 + 36);
    expect(w.aero.levitite).toEqual({ id: "aeronautics:levitite", liftEach: 10, blocks: 6 });
    expect(w.aero.hotAir.m3).toBe(Math.ceil(58.5 / (1.5 * airPressure(70)))); // 建造高度 y70 的气压
    expect(w.aero.hotAir.burners).toBe(1);
    const com = w.com as V3;
    expect(com[0]).toBeCloseTo(0, 5);
  });

  it("aeroBlock 从目录取 id；没有目录或没有角色时报错", () => {
    const b = mk();
    expect(() => b.aeroBlock("levitite")).toThrow(/没有游戏目录/);
    useGameCatalog(FIXTURE);
    expect(b.aeroBlock("levitite")).toBe("aeronautics:levitite");
    expect(b.aeroBlock("propeller", "andesite")).toBe("aeronautics:andesite_propeller");
    expect(() => b.aeroBlock("vent")).toThrow(/没有 vent/);
    expect(b.gameBlocks("propeller").blocks).toEqual(["aeronautics:andesite_propeller"]);
  });
});

describe("扫描 → 场地 → 目录", () => {
  it("扫描 meta.catalog 相对扫描文件解析成绝对路径", async () => {
    const { emptyVolume, encodeScan, paletteId } = await import("../src/scan/format.js");
    const { loadSite } = await import("../src/site/site.js");
    const d = mkdtempSync(join(tmpdir(), "vc-scan-"));
    mkdirSync(join(d, "scans"));
    writeFileSync(join(d, "catalog.json"), JSON.stringify(FIXTURE));
    const v = emptyVolume({ name: "t", origin: [0, 60, 0], size: [4, 4, 4], scanner: { id: "test" }, catalog: "../catalog.json" });
    const stone = paletteId(v, "minecraft:stone");
    for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) v.idx[(0 * 4 + z) * 4 + x] = stone;
    const f = join(d, "scans", "t.scan.json");
    writeFileSync(f, JSON.stringify(encodeScan(v)));
    const site = loadSite(f);
    expect(site.source.catalog).toBe(join(d, "catalog.json"));
    expect(activateGameCatalog(site.source.catalog)).toBe(join(d, "catalog.json"));
  });
});
