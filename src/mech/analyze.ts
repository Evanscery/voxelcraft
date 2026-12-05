// 机械分析（可插拔）：b.craft() 声明了整机时，构建结束后按模块依次计算，产出报告与问题。
// 模块顺序：质量 → 动力链 → 推进 → 浮力（飞艇）/ 浮性（船）→ 配平 → 操纵。新模块用 registerMechModule 加入。
// 只依赖 core（不依赖 node、不依赖 Builder），1 格 = 1 m。
import { unkey, type VoxelWorld } from "../core/world.js";
import { DIR_VEC, OPPOSITE, CW, type Dir } from "../core/state.js";
import { blockMass, massClass, type MassGrade } from "./mass.js";
import { GAS_LIFT, type CraftConfig, type CraftKind, type MechPart } from "./parts.js";
import { analyzeAero, wantsAero } from "./aero.js";

export interface MechIssue { type: string; message: string; samples?: [number, number, number][] }
export interface MechRoom { name: string; use: string; rect: [[number, number], [number, number]]; y: number; height: number }
export interface MechInput {
  world: VoxelWorld; craft: CraftConfig; parts: MechPart[];
  /** 整机的格（世界键）；null = 世界里所有非地形方块 */
  cells: ReadonlySet<number> | null; terrain: ReadonlySet<number>;
  rooms?: MechRoom[];
}
type V3 = [number, number, number];

export interface MechCtx {
  in: MechInput; kind: CraftKind; facing: Dir; grade: MassGrade;
  /** 沿船首（s）、向右舷（w）的坐标 */
  s(p: V3): number; w(p: V3): number;
  cells: number[];
  mass: { total: number; com: V3; byClass: Record<string, number> };
  /** 各模块往里写自己的段落 */
  report: Record<string, any>;
  issues: MechIssue[];
  /** 推进模块算出的竖直推力（kg 力），浮力模块计入 */
  vertKg: number;
  /** 浮心 / 浮力作用点（浮力或浮性模块写入） */
  cob?: V3;
  length: number;
}
export interface MechModule { id: string; kinds: CraftKind[]; run(ctx: MechCtx): void }

const r1 = (x: number) => Math.round(x * 10) / 10, t1 = (kg: number) => r1(kg / 1000);
const pt = (p: V3) => `[${p.map(v => Math.round(v)).join(",")}]`;
const N6: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const k3 = (x: number, y: number, z: number) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);
const centroid = (keys: Iterable<number>): V3 | null => {
  let n = 0; const c: V3 = [0, 0, 0];
  for (const k of keys) { const p = unkey(k); c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; n++; }
  return n ? [c[0] / n, c[1] / n, c[2] / n] : null;
};
const deg = (rad: number) => (rad * 180) / Math.PI;
/** 气囊里实际是空气（没被别的方块占掉）的格 */
const liftAir = (c: MechCtx) => {
  const air: number[] = [];
  for (const p of c.in.parts) if (p.kind === "lift") for (const k of p.cells) if (!c.in.world.blocks.has(k)) air.push(k);
  return air;
};

// ---------------------------------------------------------------- 质量
const massModule: MechModule = {
  id: "mass", kinds: ["airship", "ship", "machine"],
  run(c) {
    const { world } = c.in, by: Record<string, number> = {};
    // 气囊蒙皮、尾翼：不论画成什么方块都按织物 + 骨架（1 kg/m²）
    const skin = new Set<number>();
    for (const p of c.in.parts) if (p.kind === "lift" && p.data.skin) for (const k of p.data.skin) skin.add(k);
    // 传动轴：画成整格方块也按空心钢管算（每米约 30 kg），不按石头 / 实心金属
    const tube = new Set<number>();
    for (const p of c.in.parts) if (p.kind === "transmission" && p.data.carries === "torque") for (const k of p.cells) tube.add(k);
    let M = 0, mx = 0, my = 0, mz = 0;
    for (const k of c.cells) {
      const st = world.blocks.get(k);
      if (st === undefined) continue;
      const [x, y, z] = unkey(k), b = world.get(x, y, z)!, sk = skin.has(k), tb = !sk && tube.has(k);
      const m = sk ? 1 : tb ? Math.min(30, blockMass(b.name, b.props as any, c.grade)) : blockMass(b.name, b.props as any, c.grade);
      M += m; mx += m * x; my += m * y; mz += m * z;
      const cl = sk ? "蒙皮/织物" : tb ? "金属" : massClass(b.name); by[cl] = (by[cl] ?? 0) + m;
    }
    c.mass = { total: M, com: M ? [mx / M, my / M, mz / M] : [0, 0, 0], byClass: by };
    const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${t1(v)} t`);
    c.report.mass = { t: t1(M), com: c.mass.com.map(r1), blocks: c.cells.length, heaviest: top, grade: c.grade };
  },
};

// ---------------------------------------------------------------- 动力链：发动机 → 轴/管/齿轮 → 推进器/机器
const powerModule: MechModule = {
  id: "power", kinds: ["airship", "ship", "machine"],
  run(c) {
    const net = c.in.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === "power" || p.kind === "transmission" || p.kind === "thruster" || p.kind === "machine");
    const parent = new Map<number, number>(), find = (i: number): number => { let r = i; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(i, r); return r; };
    const owner = new Map<number, number[]>();
    for (const { p, i } of net) {
      parent.set(i, i);
      for (const k of p.cells) { const o = owner.get(k); if (o) o.push(i); else owner.set(k, [i]); }
    }
    for (const { p, i } of net) for (const k of p.cells) {
      const [x, y, z] = unkey(k);
      for (const [dx, dy, dz] of [[0, 0, 0], ...N6]) for (const j of owner.get(k3(x + dx, y + dy, z + dz)) ?? []) if (j !== i) parent.set(find(i), find(j));
    }
    const comp = new Map<number, { kW: number; consumers: MechPart[]; sources: MechPart[] }>();
    for (const { p, i } of net) {
      const r = find(i); let e = comp.get(r);
      if (!e) comp.set(r, e = { kW: 0, consumers: [], sources: [] });
      if (p.kind === "power") { e.kW += p.data.kW ?? 0; e.sources.push(p); }
      if ((p.kind === "thruster" && !p.data.sail) || p.kind === "machine") e.consumers.push(p);
    }
    const unpowered: MechPart[] = [], idle: MechPart[] = [];
    for (const e of comp.values()) {
      const machineKW = e.consumers.filter(p => p.kind === "machine").reduce((a, p) => a + (p.data.kW ?? 5), 0);
      const thr = e.consumers.filter(p => p.kind === "thruster"), left = Math.max(0, e.kW - machineKW);
      for (const p of thr) {
        if (p.data.self) { p.data._kW = p.data.kW ?? 40; continue; }
        if (!e.sources.length) { unpowered.push(p); p.data._kW = 0; continue; }
        p.data._kW = left / thr.filter(q => !q.data.self).length;
      }
      for (const p of e.consumers) if (p.kind === "machine" && !e.sources.length && !p.data.self) unpowered.push(p);
      // 魔导核心在 arcane 气体下就是浮升核心，不算空转
      if (e.sources.length && !e.consumers.length) idle.push(...e.sources.filter(p => !(p.data.source === "arcane" && c.in.craft.gas === "arcane")));
    }
    // 燃料续航：蒸汽烧煤块（800 kg / 块，0.8 kg/kWh），内燃烧桶装油（160 kg / 桶，0.22 kg/kWh）
    const src = c.in.parts.filter(p => p.kind === "power");
    const kWOf = (s: string) => src.filter(p => p.data.source === s).reduce((a, p) => a + (p.data.kW ?? 0), 0);
    let coal = 0, barrels = 0;
    for (const k of c.cells) { const id = c.in.world.blocks.get(k); if (id === undefined) continue; const n = c.in.world.palette[id]; if (/coal_block/.test(n)) coal++; else if (/barrel/.test(n)) barrels++; }
    const hours: Record<string, number> = {};
    if (kWOf("steam")) hours.steam = r1((coal * 800) / (kWOf("steam") * 0.8));
    if (kWOf("diesel")) hours.diesel = r1((barrels * 160) / (kWOf("diesel") * 0.22));
    c.report.power = { sources: src.map(p => `${p.name ?? p.data.source} ${Math.round(p.data.kW)} kW`), kW: Math.round(src.reduce((a, p) => a + (p.data.kW ?? 0), 0)), unpowered: unpowered.length, ...(Object.keys(hours).length ? { enduranceH: hours } : {}) };
    if (unpowered.length) c.issues.push({ type: "mech_unpowered", message: `${unpowered.length} 个推进器 / 机器没接到动力源（如 ${pt(unpowered[0].at)}）：用 b.shaft({ path: [engine.output, …, 桨毂] }) 把 engine 接过去（轴与桨毂、发动机要面相接），或螺旋桨设 selfPowered:true（风车、魔法驱动）`, samples: unpowered.slice(0, 5).map(p => p.at) });
    if (idle.length) c.issues.push({ type: "mech_engine_idle", message: `发动机 ${idle.map(p => p.name ?? p.data.source).join("、")} 没有带动任何东西（${pt(idle[0].at)}）：接一根 shaft 到螺旋桨或机器`, samples: idle.slice(0, 5).map(p => p.at) });
    for (const [s, h] of Object.entries(hours)) if (h < 2) c.issues.push({ type: "mech_fuel", message: `${s === "steam" ? "蒸汽机" : "内燃机"}的燃料只够约 ${h} 小时：在机舱旁放${s === "steam" ? "煤块（coal_block）" : "油桶（barrel）"}当燃料舱（同时算进重量）` });
  },
};

// ---------------------------------------------------------------- 推进：动量理论静推力 + 功率受限的最高速度
const propulsionModule: MechModule = {
  id: "propulsion", kinds: ["airship", "ship"],
  run(c) {
    const thr = c.in.parts.filter(p => p.kind === "thruster");
    const fwd = c.facing, rows: any[] = [];
    let Tf = 0, Tlat = 0, Pf = 0, moment = 0, arm = 0, axial = 0;
    const waterY = c.report.hydro?.waterline ?? -Infinity;
    for (const p of thr) {
      let T: number;
      if (p.data.sail) T = 40 * p.data.sail; // 8 m/s 风，帆每 m² 约 40 N
      else {
        const P = (p.data._kW ?? 0) * 1000, r = p.data.r ?? 2, A = Math.PI * r * r, rho = p.at[1] < waterY ? 1025 : 1.225;
        T = Math.cbrt(2 * rho * A) * Math.pow(0.65 * P, 2 / 3);
      }
      // 推力方向取决于桨距（正反都推得动）：轴线沿船长的都算前进推力，竖直轴的算升力
      const f = p.data.facing as string;
      if (f === "up" || f === "down") c.vertKg += T / 9.81;
      else if (f === fwd || f === OPPOSITE[fwd as Dir]) { axial++; Tf += T; Pf += (p.data._kW ?? 0) * 1000; const w = c.w(p.at) - c.w(c.mass.com); moment += T * w; arm = Math.max(arm, Math.abs(w)); }
      else Tlat += T;
      rows.push({ at: p.at, facing: f, kN: r1(T / 1000), kW: Math.round(p.data._kW ?? 0) });
    }
    let vmax = 0;
    if (c.kind === "airship") {
      const V = Math.max(1, liftAir(c).length || c.cells.length), Aref = Math.pow(V, 2 / 3), Cd = 0.035, rho = 1.225;
      const vP = Pf ? Math.cbrt((2 * 0.7 * Pf) / (rho * Cd * Aref)) : Infinity, vT = Math.sqrt((2 * Tf) / (rho * Cd * Aref));
      vmax = Math.min(vP, vT);
    } else {
      const L = Math.max(4, c.length), S = c.report.hydro?.wetted ?? L * 4, rho = 1025, C = 0.006;
      const vP = Pf ? Math.cbrt((2 * 0.6 * Pf) / (rho * C * S)) : Infinity, vT = Math.sqrt((2 * Tf) / (rho * C * S));
      vmax = Math.min(vP, vT, 1.25 * Math.sqrt(L)); // 船速不超过船体速度
    }
    c.report.propulsion = { thrusters: thr.length, forwardKN: r1(Tf / 1000), lateralKN: r1(Tlat / 1000), liftKgFromRotors: Math.round(c.vertKg), vmaxKmh: Math.round(vmax * 3.6), list: rows.slice(0, 8) };
    if (!axial) c.issues.push({ type: "mech_no_thrust", message: c.kind === "airship" ? "没有沿船长方向的推进器：飞艇只能随风飘。b.propeller({ at, facing: 船首方向, r }) 放在艇尾或两舷吊架上，再用 shaft 接到 engine" : "没有沿船长方向的推进（螺旋桨或帆）：船走不动" });
    else if (Tf && arm >= 1 && Math.abs(moment) / (Tf * arm) > 0.2) c.issues.push({ type: "mech_thrust_asym", message: `前进推力左右不对称（偏航力矩约 ${r1(Math.abs(moment) / 1000)} kN·m，偏向${moment > 0 ? "右" : "左"}舷）：螺旋桨对称布置在中线两侧（可用 symmetric），或放在中线上` });
  },
};

// ---------------------------------------------------------------- 浮力（飞艇）
const liftModule: MechModule = {
  id: "lift", kinds: ["airship"],
  run(c) {
    const gas = c.in.craft.gas ?? "hydrogen", lifts = c.in.parts.filter(p => p.kind === "lift");
    const air = liftAir(c), V = air.length, kg = V * GAS_LIFT[gas] + c.vertKg, M = c.mass.total;
    c.cob = centroid(air) ?? undefined;
    c.report.lift = { gas, volume: V, liftT: t1(kg), ratio: M ? r1(kg / M) : 0, ...(kg > M ? { spareT: t1(kg - M) } : { deficitT: t1(M - kg) }) };
    const realism = c.in.craft.realism ?? "fantasy";
    const arcane = c.in.parts.some(p => (p.kind === "power" && p.data.source === "arcane") || (p.kind === "lift" && p.data.arcane));
    if (!lifts.length && !c.vertKg) { c.issues.push({ type: "mech_no_lift", message: "飞艇没有浮升部件：用 b.envelope()（自动登记气囊内的气体体积），或自建气囊后 b.part('lift', { at, cells: 囊内空格 })；也可以用朝上的旋翼 propeller({ facing: 'up' })" }); return; }
    if (gas === "arcane" && !arcane) c.issues.push({ type: "mech_arcane_core", message: "gas:'arcane' 要有看得见的魔导核心：b.engine({ kind: 'arcane' }) 放在吊舱或气囊下（发光晶体 + 玻璃罩），否则浮力无从解释" });
    if (kg < M) {
      const need = Math.ceil((M - c.vertKg) / GAS_LIFT[gas]), heavy = c.report.mass.heaviest.slice(0, 2).join("、");
      const fix = realism === "fantasy" && gas !== "arcane" ? `；奇幻设定可改 gas:'arcane'（6 倍浮力）并配一个看得见的魔导核心` : "";
      c.issues.push({ type: "mech_lift", message: `浮力不足：整机 ${t1(M)} t，气囊 ${V} m³ ${gas} 只托得起 ${t1(kg)} t（差 ${t1(M - kg)} t，需约 ${need} m³）。加大气囊（体积 ∝ 长 × 半径²；放气囊前用 b.weigh().need 读出要多大）或减重（最重：${heavy}；吊舱用木板、蒙皮少用砖石金属）${fix}` });
    }
  },
};

// ---------------------------------------------------------------- 浮性（船）：排水量、吃水、稳性高 GM
const hydroModule: MechModule = {
  id: "hydro", kinds: ["ship"],
  run(c) {
    const hullParts = c.in.parts.filter(p => p.kind === "hull");
    if (!hullParts.length) { c.issues.push({ type: "mech_no_hull", message: "船没有登记船体：用 b.hull() / b.ship()（自动登记排水体积），或 b.part('hull', { at, cells: 船壳包住的全部格 })" }); return; }
    const vol = new Set<number>(); for (const p of hullParts) for (const k of p.cells) vol.add(k);
    const layers = new Map<number, number[]>();
    for (const k of vol) { const y = unkey(k)[1]; const l = layers.get(y); if (l) l.push(k); else layers.set(y, [k]); }
    const ys = [...layers.keys()].sort((a, b) => a - b), keel = ys[0], deck = ys[ys.length - 1] + 1;
    const M = c.mass.total, need = M / 1025;
    // 实际水面：贴着船壳外侧的水
    const { world } = c.in;
    let wy = -Infinity;
    for (const k of vol) { const [x, y, z] = unkey(k); for (const [dx, dy, dz] of N6) { const q = k3(x + dx, y + dy, z + dz); if (vol.has(q)) continue; const b = world.get(x + dx, y + dy, z + dz); if (b && (b.name === "water" || b.props.waterlogged === "true")) wy = Math.max(wy, y + dy + 1); } }
    // 平衡水线（连续）：从龙骨往上累加体积
    let acc = 0, eq = Infinity;
    for (const y of ys) { const n = layers.get(y)!.length; if (acc + n >= need) { eq = y + (need - acc) / n; break; } acc += n; }
    const total = vol.size;
    const line = Number.isFinite(wy) ? wy : eq;
    const sub = [...vol].filter(k => unkey(k)[1] < Math.floor(line)), subPart = layers.get(Math.floor(line)) ?? [];
    const subVol = sub.length + subPart.length * (line - Math.floor(line));
    const B = centroid(sub.length ? sub : layers.get(keel)!)!;
    // 稳性：GM = KB + BM − KG，BM = 水线面惯性矩 / 排水体积
    const wpl = subPart.length ? subPart : layers.get(ys[Math.min(ys.length - 1, Math.max(0, Math.floor(line) - keel))]) ?? [];
    const cw = wpl.reduce((a, k) => a + c.w(unkey(k)), 0) / Math.max(1, wpl.length);
    const I = wpl.reduce((a, k) => a + (c.w(unkey(k)) - cw) ** 2 + 1 / 12, 0);
    const BM = I / Math.max(1, subVol), GM = B[1] + BM - c.mass.com[1];
    let wetted = 0;
    for (const k of sub) { const [x, y, z] = unkey(k); for (const [dx, dy, dz] of N6) if (!vol.has(k3(x + dx, y + dy, z + dz))) wetted++; }
    c.cob = B;
    c.report.hydro = { displacementT: t1(M), hullVolume: total, waterline: r1(line), eqWaterline: Number.isFinite(eq) ? r1(eq) : null, draft: r1(line - keel), freeboard: r1(deck - line), GM: r1(GM), wetted, ...(Number.isFinite(wy) ? { spareT: t1(subVol * 1025 - M) } : {}) };
    if (total < need) c.issues.push({ type: "mech_sinks", message: `船会沉：整机 ${t1(M)} t，船体全部浸没也只排开 ${t1(total * 1025)} t。减轻上层建筑（砖石最重）或加大船体` });
    else if (Number.isFinite(wy) && subVol * 1025 < M) c.issues.push({ type: "mech_sinks_deeper", message: `按重量船应吃水到 y≈${r1(eq)}，比现在的水面 y=${wy} 深 ${r1(eq - wy)} 格（干舷只剩 ${r1(deck - eq)}）：减重或把船体做深 / 做宽` });
    if (GM < 0.3) c.issues.push({ type: "mech_capsize", message: `稳性高 GM=${r1(GM)} m（< 0.3 会翻）：重心太高（桅杆、上层建筑太重）或船太窄。降低上层重量、加宽船体，或在舱底放压舱（iron_block 等）` });
  },
};

// ---------------------------------------------------------------- 配平：重心对浮心
const balanceModule: MechModule = {
  id: "balance", kinds: ["airship", "ship"],
  run(c) {
    if (!c.cob) return;
    const G = c.mass.com, B = c.cob, ds = c.s(G) - c.s(B), dw = c.w(G) - c.w(B);
    if (c.kind === "airship") {
      const h = B[1] - G[1];
      const pitch = h > 0 ? deg(Math.atan2(ds, h)) : 90 * Math.sign(ds || 1), roll = h > 0 ? deg(Math.atan2(dw, h)) : 90 * Math.sign(dw || 1);
      c.report.balance = { cob: B.map(r1), com: G.map(r1), pendulumM: r1(h), pitchDeg: r1(pitch), rollDeg: r1(roll) };
      if (h < 0.5) c.issues.push({ type: "mech_top_heavy", message: `重心 ${pt(G)} 不在浮心 ${pt(B)} 下方（差 ${r1(h)} m）：飞艇会翻。把吊舱、发动机等重物挂在气囊下方，气囊上方别放重东西` });
      const shift = Math.round((c.mass.total * Math.abs(ds)) / Math.max(2, c.length / 3));
      if (Math.abs(pitch) > 3) c.issues.push({ type: "mech_trim", message: `重心比浮心偏${ds > 0 ? "艇首" : "艇尾"} ${r1(Math.abs(ds))} m，静止时${ds > 0 ? "低头" : "抬头"}约 ${Math.round(Math.abs(pitch))}°：把约 ${shift} kg 往${ds > 0 ? "艇尾" : "艇首"}挪（发动机、货舱、燃料），或在${ds > 0 ? "艇尾" : "艇首"}约 1/3 艇长处加同等压舱；也可以在放气囊之前 const w = b.weigh()，把气囊中心沿船长方向对准 w.com` });
      if (Math.abs(roll) > 2) c.issues.push({ type: "mech_roll", message: `重心偏${dw > 0 ? "右" : "左"}舷 ${r1(Math.abs(dw))} m，侧倾约 ${Math.round(Math.abs(roll))}°：左右对称布置重物` });
    } else {
      const GM = c.report.hydro?.GM ?? 1, heel = GM > 0 ? deg(Math.atan2(dw, GM)) : 90;
      c.report.balance = { cob: B.map(r1), com: G.map(r1), heelDeg: r1(heel) };
      if (Math.abs(heel) > 3) c.issues.push({ type: "mech_roll", message: `重心偏${dw > 0 ? "右" : "左"}舷 ${r1(Math.abs(dw))} m，船会侧倾约 ${Math.round(Math.abs(heel))}°：左右对称布置重物，或在另一舷加压舱` });
    }
  },
};

// ---------------------------------------------------------------- 操纵：尾翼 / 舵、驾驶位
const controlModule: MechModule = {
  id: "control", kinds: ["airship", "ship"],
  run(c) {
    const cs = c.in.parts.filter(p => p.kind === "control_surface");
    const area = (pl: string) => cs.filter(p => (p.data.plane ?? "vertical") === pl).reduce((a, p) => a + p.cells.length, 0);
    const vert = area("vertical"), horiz = area("horizontal"), rep: any = { verticalM2: vert, horizontalM2: horiz };
    if (c.kind === "airship" && c.report.lift?.volume) {
      const need = Math.ceil(0.1 * Math.pow(c.report.lift.volume, 2 / 3));
      rep.needM2 = need;
      if (vert < need || horiz < need) c.issues.push({ type: "mech_fins", message: `尾翼面积不足：垂直 ${vert} m² / 水平 ${horiz} m²，这个气囊体积每个方向要 ≥ ${need} m²（0.1 × 体积^⅔）。envelope 的 fins.size 加大，或自建尾翼后 b.part('control_surface', { at, cells, data: { plane: 'vertical' | 'horizontal' } })` });
      if (cs.length && c.cob) {
        const fs = cs.flatMap(p => p.cells).map(k => c.s(unkey(k))), mean = fs.reduce((a, v) => a + v, 0) / fs.length, gap = c.s(c.cob) - mean;
        rep.finsAftM = r1(gap);
        if (gap < c.length * 0.25) c.issues.push({ type: "mech_fins_position", message: `尾翼离浮心只有 ${r1(gap)} m（艇长 ${Math.round(c.length)}）：尾翼要放在艇尾（浮心后至少 1/4 艇长）才有稳定作用` });
      }
    }
    if (c.kind === "ship" && !vert && c.report.propulsion?.thrusters) c.issues.push({ type: "mech_rudder", message: "船没有舵：在船尾中线水下装一片竖板，b.part('control_surface', { at, cells, data: { plane: 'vertical' } })" });
    const helm = (c.in.rooms ?? []).filter(r => r.use === "helm" || /helm|bridge|cockpit|wheelhouse|驾驶|舰桥/.test(r.name)).concat();
    const helmPart = c.in.parts.find(p => p.kind === "machine" && /helm|wheel|驾驶|舵/.test(p.name ?? ""));
    if (!helm.length && !helmPart) c.issues.push({ type: "mech_helm", message: "没有驾驶位：给驾驶舱一个 floorplan 房间 use:'helm'（前视窗、舵轮），或 b.part('machine', { name: 'helm', at })" });
    else if (helm.length) {
      const r = helm[0], hc: V3 = [(r.rect[0][0] + r.rect[1][0]) / 2, r.y, (r.rect[0][1] + r.rect[1][1]) / 2];
      rep.helmForwardM = r1(c.s(hc) - c.s(c.mass.com));
      if (rep.helmForwardM < -c.length * 0.1) c.issues.push({ type: "mech_helm_position", message: `驾驶舱 ${r.name} 在重心后方 ${-rep.helmForwardM} m：驾驶舱应在前部（前视窗看得到航向）` });
    }
    c.report.control = rep;
  },
};

export const MECH_MODULES: MechModule[] = [massModule, powerModule, hydroModule, propulsionModule, liftModule, balanceModule, controlModule];
/** 加一个分析模块（插在 before 之前，缺省放最后） */
export function registerMechModule(m: MechModule, before?: string) {
  const i = before ? MECH_MODULES.findIndex(x => x.id === before) : -1;
  if (i >= 0) MECH_MODULES.splice(i, 0, m); else MECH_MODULES.push(m);
}

function inferFacing(inp: MechInput, cells: number[]): Dir {
  if (inp.craft.facing) return inp.craft.facing;
  for (const kind of ["lift", "hull"] as const) { const p = inp.parts.find(q => q.kind === kind && q.data.facing); if (p) return p.data.facing; }
  const t = inp.parts.filter(p => p.kind === "thruster" && p.data.facing && p.data.facing !== "up" && p.data.facing !== "down");
  if (t.length) return t[0].data.facing;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const k of cells) { const [x, , z] = unkey(k); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return x1 - x0 > z1 - z0 ? "east" : "north";
}

/** 跑全部适用模块。返回报告（写进 build.json 的 analysis.mech）与问题 */
export function analyzeCraft(inp: MechInput, only?: string[]) {
  const cells = inp.cells ? [...inp.cells].filter(k => inp.world.blocks.has(k)) : [...inp.world.blocks.keys()].filter(k => !inp.terrain.has(k));
  const facing = inferFacing(inp, cells), [fx, fz] = DIR_VEC[facing], [rx, rz] = DIR_VEC[CW[facing]];
  const s = (p: V3) => p[0] * fx + p[2] * fz, w = (p: V3) => p[0] * rx + p[2] * rz;
  let lo = Infinity, hi = -Infinity;
  for (const k of cells) { const v = s(unkey(k)); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const ctx: MechCtx = {
    in: inp, kind: inp.craft.kind, facing, grade: inp.craft.kind === "airship" ? "light" : "normal", s, w, cells,
    mass: { total: 0, com: [0, 0, 0], byClass: {} }, report: { kind: inp.craft.kind, name: inp.craft.name, facing, lengthM: cells.length ? hi - lo + 1 : 0 },
    issues: [], vertKg: 0, length: cells.length ? hi - lo + 1 : 0,
  };
  // Create Aeronautics：整套换成游戏真实规则（质量、levitite / 热气囊、螺旋桨、组装）；舵面检查仍用通用模块
  if (inp.craft.kind === "airship" && wantsAero(inp.craft)) {
    try {
      const a = analyzeAero({ world: inp.world, craft: inp.craft, cells, facing });
      Object.assign(ctx.report, a.report); ctx.issues.push(...a.issues);
    } catch (e: any) { ctx.issues.push({ type: "mech_error", message: `Aeronautics 分析出错：${e?.message ?? e}` }); }
    return { report: ctx.report, issues: ctx.issues };
  }
  for (const m of MECH_MODULES) {
    if (!m.kinds.includes(ctx.kind) || (only && !only.includes(m.id))) continue;
    try { m.run(ctx); } catch (e: any) { ctx.issues.push({ type: "mech_error", message: `机械分析模块 ${m.id} 出错：${e?.message ?? e}` }); }
  }
  return { report: ctx.report, issues: ctx.issues };
}
