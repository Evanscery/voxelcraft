import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyzeCraft, MECH_MODULES, registerMechModule } from "../src/mech/analyze.js";
import { blockMass } from "../src/mech/mass.js";
import { analyze } from "../src/analyze/checks.js";
import type { V3 } from "../src/dsl/builder.js";

const mk = (style?: string) => { const b = new Dsl({ isKnown: () => true, suggest: () => [] }); if (style) b.style(style); return b; };
const run = (b: Dsl) => analyzeCraft({ world: b.world, craft: b.meta.craft!, parts: b.meta.parts, cells: b.meta.craftCells, terrain: b.meta.terrain, rooms: b.meta.rooms });
const types = (r: { issues: { type: string }[] }) => r.issues.map(i => i.type);

/** 一艘小飞艇：气囊 + 木吊舱 + 发动机（吊舱中部）+ 艇尾螺旋桨 + 传动轴 + 驾驶舱 */
function airship(b: Dsl, o: { gas?: any; engine?: any; shaft?: boolean; gondola?: string; ballastBow?: number; R?: number } = {}) {
  return b.craft({ kind: "airship", gas: o.gas ?? "hydrogen", name: "测试艇" }, () => {
    const R = o.R ?? 11;
    const env = b.envelope({ center: [0, 40, 0], length: 68, radius: R, facing: "north", fins: { size: 7 } });
    const deck = 40 - R - 6;
    const h = b.hull({ at: [0, -4], deck, length: 20, beam: 7, depth: 3, bow: "round", facing: "north", levels: 0, block: o.gondola });
    for (const s of [-7, 7]) for (const w of [-2, 2]) b.rope({ from: h.at(s, w, deck + 1), to: env.at(s, w, -env.radius) });
    const e = b.engine({ at: [0, deck + 1, -2], facing: "south", kind: o.engine ?? "steam" });
    b.set([2, deck + 1, -4], "coal_block"); b.set([-2, deck + 1, -4], "coal_block");
    const pz = 7;
    b.propeller({ at: [0, e.output[1], pz], facing: "north", r: 3 });
    if (o.shaft !== false) b.shaft({ path: [e.output, [0, e.output[1], pz - 1]] });
    for (let i = 0; i < (o.ballastBow ?? 0); i++) b.set([(i % 5) - 2, deck + 1 + (Math.floor(i / 5) % 3), -12 - Math.floor(i / 15)], "iron_block");
    b.floorplan({ rect: [[-2, -11], [2, -7]], y: deck + 1, height: 3, decor: false, rooms: [{ name: "helm", use: "helm", rect: [[-2, -11], [2, -7]] }] });
  });
}

describe("b.weigh()：脚本里称重", () => {
  it("craft 回调里称到的质量、重心与最终机械分析一致；need 按气体浮力换算", () => {
    const b = mk("medieval");
    let w: ReturnType<Dsl["weigh"]> | undefined, before: ReturnType<Dsl["weigh"]> | undefined;
    b.craft({ kind: "airship", gas: "arcane", name: "w" }, () => {
      const h = b.hull({ at: [0, 0], deck: 20, length: 30, beam: 9, depth: 4, facing: "east", levels: 0 });
      void h;
      b.fill([8, 21, -2], [12, 24, 2], "stone_bricks");          // 船首一座石屋：重心前移
      before = b.weigh();
      b.envelope({ center: [Math.round(before.com[0]), 36, 0], length: 40, radius: 8, facing: "east" });
      w = b.weigh();
    });
    const r = run(b);
    expect(w!.t).toBeCloseTo(r.report.mass.t, 0);
    expect(w!.com[0]).toBeCloseTo(r.report.mass.com[0], 0);
    expect(before!.com[0]).toBeGreaterThan(1);
    expect(before!.need.arcane).toBe(Math.ceil((before!.t * 1000) / 6.6));
    expect(before!.lift).toBeUndefined();
    expect(w!.lift!.volume).toBe(r.report.lift.volume);
  });
  it("with() 平移后 com 仍是局部坐标", () => {
    const b = mk();
    b.craft({ kind: "airship", name: "t" }, () => b.with({ offset: [100, 0, 50] }, () => {
      b.fill([-2, 10, -2], [2, 10, 2], "oak_planks");
      const w = b.weigh();
      expect(w.com).toEqual([0, 10, 0]);
    }));
  });
});

describe("机械分析：飞艇", () => {
  it("设计合理的飞艇：浮力够、动力链通、尾翼够、驾驶舱在前，没有机械问题", () => {
    const b = mk("medieval"); airship(b, { gas: "helium" });
    const r = run(b);
    expect(types(r).filter(t => t.startsWith("mech_") && t !== "mech_trim")).toEqual([]);
    expect(r.report.lift.volume).toBeGreaterThan(10000);
    expect(r.report.lift.ratio).toBeGreaterThanOrEqual(1);
    expect(r.report.power.unpowered).toBe(0);
    expect(r.report.propulsion.forwardKN).toBeGreaterThan(3);
    expect(r.report.propulsion.vmaxKmh).toBeGreaterThan(30);
    expect(r.report.balance.pendulumM).toBeGreaterThan(5);
    expect(r.report.control.helmForwardM).toBeGreaterThan(0);
    // 整机是 aloft 组：不报悬空
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("砖石吊舱：浮力不足，并指出最重的材料", () => {
    const b = mk(); airship(b, { gondola: "stone_bricks" });
    const r = run(b), i = r.issues.find(x => x.type === "mech_lift")!;
    expect(i).toBeDefined();
    expect(i.message).toMatch(/砖石/);
    expect(r.report.lift.deficitT).toBeGreaterThan(0);
  });
  it("气囊蒙皮画成陶瓦也按织物算重", () => {
    const a = mk(), c = mk();
    a.craft({ kind: "airship" }, () => a.envelope({ center: [0, 20, 0], length: 30, radius: 6, fins: false, ribs: false }));
    c.craft({ kind: "airship" }, () => c.envelope({ center: [0, 20, 0], length: 30, radius: 6, fins: false, ribs: false, block: "white_terracotta" }));
    expect(run(c).report.mass.t).toBe(run(a).report.mass.t);
  });
  it("没接传动轴：mech_unpowered 指出螺旋桨位置；发动机空转", () => {
    const b = mk(); airship(b, { gas: "helium", shaft: false });
    const r = run(b);
    expect(types(r)).toContain("mech_unpowered");
    expect(types(r)).toContain("mech_engine_idle");
    expect(types(r)).not.toContain("mech_no_thrust");
  });
  it("艇首压重：mech_trim 指出低头并建议往艇尾挪", () => {
    const b = mk(); airship(b, { gas: "helium", ballastBow: 120 });
    const i = run(b).issues.find(x => x.type === "mech_trim")!;
    expect(i.message).toMatch(/艇首.*低头.*往艇尾/);
  });
  it("arcane 气体要有看得见的魔导核心", () => {
    const b = mk(); airship(b, { gas: "arcane" });
    expect(types(run(b))).toContain("mech_arcane_core");
    const c = mk(); airship(c, { gas: "arcane", engine: "arcane" });
    expect(types(run(c))).not.toContain("mech_arcane_core");
  });
  it("旋转 90° 建同一艘艇：质量、浮力、推力、俯仰都不变，朝向随之变换", () => {
    const a = mk(), c = mk();
    airship(a, { gas: "helium", ballastBow: 20 });
    c.with({ rotate: 90, offset: [100, 0, 50] }, () => airship(c, { gas: "helium", ballastBow: 20 }));
    const ra = run(a).report, rc = run(c).report;
    expect(rc.facing).toBe("east");
    for (const k of ["mass", "lift", "control"] as const) expect({ ...rc[k], com: undefined }).toEqual({ ...ra[k], com: undefined });
    expect(rc.balance.pitchDeg).toBe(ra.balance.pitchDeg);
    expect(rc.propulsion.forwardKN).toBe(ra.propulsion.forwardKN);
  });
  it("没有推进器、没有尾翼、没有驾驶位：各报一条", () => {
    const b = mk();
    b.craft({ kind: "airship", gas: "hydrogen" }, () => b.envelope({ center: [0, 20, 0], length: 30, radius: 6, fins: false }));
    const t = types(run(b));
    for (const x of ["mech_no_thrust", "mech_fins", "mech_helm"]) expect(t).toContain(x);
  });
});

describe("机械分析：船", () => {
  /** 一池水 + 一条船 */
  function sea(b: Dsl, fn: () => void) {
    b.fill([-20, 0, -30], [20, 0, 30], "stone");
    b.fill([-20, 1, -30], [20, 6, 30], "water");
    b.craft({ kind: "ship" }, fn);
  }
  it("帆船漂得起来：水线、干舷、GM 合理，帆算推进", () => {
    const b = mk(); sea(b, () => b.ship({ at: [0, 0], y: 6, length: 25, beam: 9, masts: 2 }));
    const r = run(b), h = r.report.hydro;
    expect(types(r)).not.toContain("mech_sinks");
    expect(types(r)).not.toContain("mech_sinks_deeper");
    expect(h.waterline).toBe(7);
    expect(h.freeboard).toBeGreaterThan(0);
    expect(h.spareT).toBeGreaterThan(0);
    expect(r.report.propulsion.forwardKN).toBeGreaterThan(0);
    expect(types(r)).not.toContain("mech_no_thrust");
  });
  it("甲板上压一座石塔：船体排水不够或稳性为负", () => {
    const b = mk(); sea(b, () => { const s = b.ship({ at: [0, 0], y: 6, length: 15, beam: 5, masts: 1 }); b.fill([-1, s.deck + 1, -3], [1, s.deck + 12, 3], "stone"); });
    const t = types(run(b));
    expect(t.some(x => x === "mech_sinks" || x === "mech_sinks_deeper" || x === "mech_capsize")).toBe(true);
  });
});

describe("机械分析：插件与质量表", () => {
  it("质量按构造等级：飞艇轻型、船常规；砖石远重于木头", () => {
    expect(blockMass("oak_planks")).toBe(8);
    expect(blockMass("oak_planks", {}, "normal")).toBe(60);
    expect(blockMass("stone_bricks")).toBeGreaterThan(10 * blockMass("oak_planks"));
    expect(blockMass("oak_slab", { type: "bottom" })).toBe(4);
    expect(blockMass("water")).toBe(1000);
  });
  it("registerMechModule：自定义模块插进流程，报告与问题都能产出", () => {
    const n = MECH_MODULES.length;
    registerMechModule({ id: "custom", kinds: ["machine"], run(c) { c.report.custom = c.cells.length; c.issues.push({ type: "mech_custom", message: "ok" }); } });
    try {
      const b = mk(); b.craft({ kind: "machine" }, () => { const e = b.engine({ at: [0, 0, 0], kind: "clockwork", facing: "east" }); b.shaft({ path: [e.output, [6, e.output[1], e.output[2]]] }); b.part("machine", { at: [7, e.output[1], e.output[2]], cells: [[7, e.output[1], e.output[2]] as V3], name: "mill", data: { kW: 5 } }); b.set([7, e.output[1], e.output[2]], "grindstone"); });
      const r = run(b);
      expect(r.report.custom).toBeGreaterThan(0);
      expect(types(r)).toContain("mech_custom");
      expect(r.report.power.unpowered).toBe(0);
      expect(types(r)).not.toContain("mech_engine_idle");
    } finally { MECH_MODULES.splice(n); }
  });
  it("engine 四种类型都能建且登记功率；craft 不声明就不分析", () => {
    for (const kind of ["steam", "diesel", "arcane", "clockwork"] as const) {
      const b = mk(); const e = b.engine({ at: [0, 0, 0], kind, size: 2, facing: "west" });
      expect(e.kW).toBeGreaterThan(0);
      expect(b.meta.parts.filter(p => p.kind === "power").length).toBe(1);
      expect(b.world.size).toBeGreaterThan(5);
      expect(b.get(e.output)).not.toBeNull();
    }
    expect(mk().meta.craft).toBeNull();
  });
});

describe("载具成品视角", () => {
  it("缺省从船首右舷斜 45° 拍；给在船尾一侧的 yaw 翻到船首；第二张取对角", async () => {
    const { craftYaws } = await import("../src/render/views.js");
    expect(craftYaws("east")).toEqual([45, -135]);
    expect(craftYaws("east", -45)).toEqual([45, -135]);   // 西南 = 船尾左舷 → 东南
    expect(craftYaws("east", 135)).toEqual([135, -45]);   // 东北已在船首一侧，保留
    expect(craftYaws("north")).toEqual([135, -45]);
    expect(craftYaws("north", 45)).toEqual([135, -45]);   // 东南对船首朝北是船尾 → 东北
    expect(craftYaws("west", 90)[0]).toBe(-90);            // 船首朝西时正东是正船尾 → 翻到正西
  });
});
