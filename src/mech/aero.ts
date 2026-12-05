// Create Aeronautics 适配（可插拔）：用这局游戏的真实方块和物理数据核算飞艇，而不是 VoxelCraft 自己的气体模型。
// 质量来自游戏数据包（Sable physics_block_properties，单位 kpg，无规则 = 默认 1），悬浮材料（levitite）的 lift_strength
// 来自 floating_materials，见 mod 的 GameCatalog。公式按 Aeronautics 1.3.x / Sable 2.0.x 的代码行为（社区计算器的整理）：
//   重力 11；levitite 托举 = min(Σlift_strength, 自重)：只能悬停在组装高度，不能爬升；
//   热气：燃烧器每台最多 500 m³、蒸汽口 5000 m³，不超过气囊封闭的空气体积；托举 = 1.5 × 热气体积 × p(y)；
//   螺旋桨推力 = RPM × (1 − v / (0.1·RPM)) × p(y)；桨叶轴承 = 0.2·帆数^1.5·RPM，气流上限 0.05·√帆数·RPM；
//   气囊 / 羊毛阻力 = 0.33 × 块数 × p(y) × v；气压 p：y63 = 1、y150 = 0.71、y263 = 0.45、y320 = 0。
// 版本不同数值可能变：报告里写明假设。不依赖 node。
import { unkey, type VoxelWorld } from "../core/world.js";
import { DIR_VEC, type Dir } from "../core/state.js";
import { gameBlock, gameCatalog, hasMod, moddedBlocks, sableMass } from "../core/game.js";
import type { CraftConfig } from "./parts.js";

export const AERO = {
  gravity: 11, liftPerM3: 1.5, burnerM3: 500, ventM3: 5000, envelopeDrag: 0.33, propAirflow: 0.1,
  bearingThrust: 0.2, bearingAirflow: 0.05, defaultRpm: 64, version: "Create Aeronautics 1.3.x / Sable 2.0.x",
};
const P_TABLE: [number, number][] = [[63, 1], [150, 0.71], [263, 0.45], [320, 0]];
/** 气压系数 p(y)：海平面 y63 = 1，y320 = 0，中间分段线性；y63 以下按 1 */
export function airPressure(y: number): number {
  if (y <= P_TABLE[0][0]) return 1;
  for (let i = 1; i < P_TABLE.length; i++) {
    const [y1, p1] = P_TABLE[i];
    if (y <= y1) { const [y0, p0] = P_TABLE[i - 1]; return p0 + ((p1 - p0) * (y - y0)) / (y1 - y0); }
  }
  return 0;
}
/** p(y) = p 的最高 y（上升到这里浮力就只剩 p 倍）；p ≥ 1 返回 63 */
export function altitudeFor(p: number): number {
  if (p >= 1) return P_TABLE[0][0];
  if (p <= 0) return P_TABLE[P_TABLE.length - 1][0];
  for (let i = 1; i < P_TABLE.length; i++) {
    const [y0, p0] = P_TABLE[i - 1], [y1, p1] = P_TABLE[i];
    if (p >= p1) return y0 + ((p0 - p) * (y1 - y0)) / (p0 - p1);
  }
  return P_TABLE[P_TABLE.length - 1][0];
}

// ---------------------------------------------------------------- 部件角色（按游戏目录里的真实 id 识别）
export type AeroRole = "assembler" | "levitite" | "burner" | "vent" | "envelope" | "propeller" | "bearing" | "sail" | "source" | "kinetic" | "helm" | "sensor";
const KIN_NS = /^(create|aeronautics|simulated|create_[a-z_]+|sable)$/;
const ROLE_RE: Record<Exclude<AeroRole, "levitite">, RegExp> = {
  assembler: /physics_assembler$/,
  burner: /(hot_air_burner|adjustable_burner|(?<!blaze)_burner)$/,
  vent: /steam_vent$/,
  envelope: /envelope/,
  bearing: /propeller_bearing$/,
  propeller: /propeller$/,
  sail: /sail/,
  source: /(creative_motor|steam_engine|water_wheel|windmill_bearing|portable_engine|_engine$|_motor$|hand_crank)/,
  kinetic: /(shaft|cogwheel|gearbox|clutch|gearshift|encased_chain_drive|chain_drive|belt|speed_controller|_bearing$)/,
  helm: /(steering_wheel|helm|throttle|navigation_table|flight_control|controller)/,
  sensor: /(gimbal_sensor|altitude_sensor|velocity_sensor)/,
};
const nsOf = (id: string) => (id.includes(":") ? id.slice(0, id.indexOf(":")) : "minecraft");

/** 这个方块在 Aeronautics 飞艇里扮演什么（null = 普通结构） */
export function aeroRole(name: string): AeroRole | null {
  if (gameBlock(name)?.f) return "levitite";
  const ns = nsOf(name);
  if (ns === "minecraft") return null;
  if (!KIN_NS.test(ns)) return null;
  for (const r of ["assembler", "burner", "vent", "envelope", "bearing", "propeller", "sail", "source", "helm", "sensor", "kinetic"] as const)
    if (ROLE_RE[r].test(name)) return r;
  return null;
}

/** 游戏目录里每个角色有哪些方块（给 builder 看：用哪个 id） */
export function aeroCatalog(): Partial<Record<AeroRole, string[]>> {
  const out: Partial<Record<AeroRole, string[]>> = {};
  for (const id of moddedBlocks()) { const r = aeroRole(id); if (r) (out[r] ??= []).push(id); }
  const cat = gameCatalog();
  if (cat) for (const [id, b] of Object.entries(cat.blocks)) if (b.f && !(out.levitite ?? []).includes(id)) (out.levitite ??= []).push(id);
  return out;
}

/** 这局游戏能不能用 Aeronautics 适配（装了 aeronautics 且有游戏目录） */
export const aeroAvailable = () => !!gameCatalog() && (hasMod("aeronautics") || Object.values(gameCatalog()!.blocks).some(b => b.f));

export function wantsAero(craft: CraftConfig): boolean {
  if (craft.physics === "generic") return false;
  if (craft.physics === "aeronautics") return true;
  return craft.kind === "airship" && aeroAvailable();
}

// ---------------------------------------------------------------- 核算
export interface AeroIssue { type: string; message: string; samples?: [number, number, number][] }
type V3 = [number, number, number];
const r1 = (x: number) => Math.round(x * 10) / 10;
const pt = (p: V3) => `[${p.map(v => Math.round(v)).join(",")}]`;
const N6: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const k3 = (x: number, y: number, z: number) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);

export interface AeroInput {
  world: VoxelWorld; craft: CraftConfig; cells: number[]; facing: Dir;
  /** 世界 y = 局部 y + yOffset（有场地时为 0） */
  yOffset?: number;
}

export function aeroMass(world: VoxelWorld, cells: Iterable<number>) {
  let M = 0, mx = 0, my = 0, mz = 0, n = 0;
  const heavy = new Map<string, number>();
  for (const k of cells) {
    const id = world.blocks.get(k);
    if (id === undefined) continue;
    const [x, y, z] = unkey(k), name = world.get(x, y, z)!.name, m = sableMass(name);
    M += m; mx += m * x; my += m * y; mz += m * z; n++;
    heavy.set(name, (heavy.get(name) ?? 0) + m);
  }
  const top = [...heavy.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${r1(v)}`);
  return { M, com: (M ? [mx / M, my / M, mz / M] : [0, 0, 0]) as V3, blocks: n, heaviest: top };
}

export function analyzeAero(inp: AeroInput): { report: Record<string, any>; issues: AeroIssue[] } {
  const { world, craft, cells } = inp, dy = inp.yOffset ?? 0, issues: AeroIssue[] = [];
  const cellSet = new Set(cells);
  const at = (k: number) => world.get(...unkey(k))!;
  const byRole = new Map<AeroRole, number[]>();
  for (const k of cells) { const b = at(k); if (!b) continue; const r = aeroRole(b.name); if (r) { const l = byRole.get(r); if (l) l.push(k); else byRole.set(r, [k]); } }
  const role = (r: AeroRole) => byRole.get(r) ?? [];
  const mass = aeroMass(world, cells);
  const M = mass.M;
  let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const k of cells) { const p = unkey(k); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } }
  const baseY = craft.altitude ?? lo[1] + dy;
  const lift = (y: number) => y - lo[1] - dy + baseY; // 局部 y → 计算用的世界 y（altitude 给出时把整机平移到那里）

  // -------- levitite
  let levCap = 0;
  const levCells = role("levitite");
  for (const k of levCells) levCap += gameBlock(at(k).name)?.f?.lift ?? 0;
  const levHold = Math.min(levCap, M);

  // -------- 热气球：从每台燃烧器 / 蒸汽口往上找封闭空气
  const pad = 1, inBox = (x: number, y: number, z: number) => x >= lo[0] - pad && x <= hi[0] + pad && y >= lo[1] - pad && y <= hi[1] + pad && z >= lo[2] - pad && z <= hi[2] + pad;
  const regionOf = new Map<number, number>();
  const balloons: { volume: number; supply: number; burners: number; vents: number; cy: number; leak: boolean; at: V3; cells: number[] }[] = [];
  for (const k of [...role("burner"), ...role("vent")]) {
    const [x, y, z] = unkey(k), start = k3(x, y + 1, z);
    const isVent = role("vent").includes(k);
    if (world.blocks.has(start)) { issues.push({ type: "aero_burner_blocked", message: `燃烧器 ${pt([x, y, z])} 正上方被方块挡住，热气进不了气囊：燃烧器上方要直接是气囊内部的空气`, samples: [[x, y, z]] }); continue; }
    let id = regionOf.get(start);
    if (id === undefined) {
      id = balloons.length;
      const seen: number[] = [start], stack = [start]; regionOf.set(start, id);
      let leak = false, sy = 0;
      while (stack.length && seen.length < 400_000) {
        const c = stack.pop()!, [cx, cy, cz] = unkey(c); sy += cy;
        for (const [ax, ay, az] of N6) {
          const nx = cx + ax, ny = cy + ay, nz = cz + az;
          if (!inBox(nx, ny, nz)) { leak = true; continue; }
          const nk = k3(nx, ny, nz);
          if (world.blocks.has(nk) || regionOf.has(nk)) continue;
          regionOf.set(nk, id); seen.push(nk); stack.push(nk);
        }
      }
      balloons.push({ volume: leak ? 0 : seen.length, supply: 0, burners: 0, vents: 0, cy: sy / seen.length, leak, at: [x, y, z], cells: leak ? [] : seen });
    }
    const bl = balloons[id];
    if (isVent) { bl.vents++; bl.supply += AERO.ventM3; } else { bl.burners++; bl.supply += AERO.burnerM3; }
  }
  let hotAir = 0, liftAt = 0, lx = 0, ly = 0, lz = 0, liftW = 0;
  for (const b of balloons) {
    if (b.leak) { issues.push({ type: "aero_balloon_open", message: `燃烧器 ${pt(b.at)} 上方的气囊没有封口：热气会从包围盒外漏掉。气囊四周和顶部要完全封闭（用气囊 envelope 方块），只在燃烧器处开口`, samples: [b.at] }); continue; }
    const filled = Math.min(b.volume, b.supply);
    hotAir += filled;
    const L = AERO.liftPerM3 * filled * airPressure(lift(b.cy));
    liftAt += L;
    const c = centroid(b.cells); lx += c[0] * L; ly += c[1] * L; lz += c[2] * L; liftW += L;
    if (b.supply < b.volume * 0.9) issues.push({ type: "aero_burner_short", message: `气囊（${b.volume} m³）只有 ${b.burners} 台燃烧器${b.vents ? ` + ${b.vents} 个蒸汽口` : ""}，最多充 ${b.supply} m³ 热气：再加 ${Math.ceil((b.volume - b.supply) / AERO.burnerM3)} 台燃烧器才能充满（每台 ${AERO.burnerM3} m³，满红石）`, samples: [b.at] });
  }
  for (const k of levCells) { const p = unkey(k), w = (gameBlock(at(k).name)?.f?.lift ?? 0) * (levCap ? levHold / levCap : 0); lx += p[0] * w; ly += p[1] * w; lz += p[2] * w; liftW += w; }

  // -------- 推进：桨 / 桨叶轴承，要接到动力源（机械动力的转动网络）
  const rpm = craft.rpm ?? AERO.defaultRpm;
  const kin = new Set<number>([...role("source"), ...role("kinetic"), ...role("bearing"), ...role("propeller")]);
  const comp = new Map<number, number>();
  let nComp = 0;
  for (const k of kin) {
    if (comp.has(k)) continue;
    const id = nComp++, stack = [k]; comp.set(k, id);
    while (stack.length) {
      const [x, y, z] = unkey(stack.pop()!);
      for (const [ax, ay, az] of N6) { const nk = k3(x + ax, y + ay, z + az); if (kin.has(nk) && !comp.has(nk)) { comp.set(nk, id); stack.push(nk); } }
    }
  }
  const powered = new Set<number>(role("source").map(k => comp.get(k)!));
  const fwd = DIR_VEC[inp.facing];
  // 推力方向由转向决定（反转即反推），所以沿船轴的都算纵向推进，朝上 / 朝下的算竖直
  const thrusters: { kind: string; at: V3; T: number; air: number; axis: "axial" | "vertical" | "side"; powered: boolean }[] = [];
  const axisOf = (props: Record<string, string>): typeof thrusters[number]["axis"] => {
    const f = props.facing ?? props.axis;
    if (f === "up" || f === "down" || f === "y") return "vertical";
    const v = f === "x" ? [1, 0] : f === "z" ? [0, 1] : f && (DIR_VEC as any)[f];
    if (!v) return "axial";
    return v[0] * fwd[0] + v[1] * fwd[1] !== 0 ? "axial" : "side";
  };
  for (const k of role("propeller")) {
    const b = at(k), p = unkey(k);
    thrusters.push({ kind: b.name, at: p, T: rpm, air: AERO.propAirflow * rpm, axis: axisOf(b.props as any), powered: powered.has(comp.get(k)!) });
  }
  for (const k of role("bearing")) {
    // 桨叶轴承：帆数 = 与轴承同一转动组件相连的 sail 方块（近似：轴承 6 格内的帆）
    const b = at(k), p = unkey(k);
    let sails = 0;
    for (const s of role("sail")) { const q = unkey(s); if (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) <= 12) sails++; }
    if (!sails) continue;
    thrusters.push({ kind: b.name, at: p, T: AERO.bearingThrust * Math.pow(sails, 1.5) * rpm, air: AERO.bearingAirflow * Math.sqrt(sails) * rpm, axis: axisOf(b.props as any), powered: powered.has(comp.get(k)!) });
  }
  const unpowered = thrusters.filter(t => !t.powered);
  if (M > 0 && thrusters.length && !thrusters.some(t => t.axis === "axial")) issues.push({ type: "aero_no_axial", message: "螺旋桨都不沿船轴：没有前进推力。至少一个螺旋桨朝船首或船尾（转向决定前进还是倒退）" });
  if (unpowered.length) issues.push({ type: "aero_unpowered", message: `${unpowered.length} 个螺旋桨没接到动力源（如 ${pt(unpowered[0].at)}）：用机械动力的传动轴 / 齿轮把它和发动机（马达、蒸汽机、便携引擎）面相接连起来`, samples: unpowered.slice(0, 5).map(t => t.at) });
  const envBlocks = cells.filter(k => { const n = at(k)?.name ?? ""; return aeroRole(n) === "envelope" || /_wool$/.test(n); }).length;
  const cruiseP = airPressure(baseY + (hi[1] - lo[1]) / 2);
  const fw = thrusters.filter(t => t.powered && t.axis === "axial"), up = thrusters.filter(t => t.powered && t.axis === "vertical");
  const D = AERO.envelopeDrag * envBlocks;
  const sumT = fw.reduce((a, t) => a + t.T, 0), sumTa = fw.reduce((a, t) => a + t.T / t.air, 0);
  const vmax = sumT ? sumT / (D + sumTa) : 0;
  const vertT = up.reduce((a, t) => a + t.T, 0) * cruiseP;

  // -------- 静力：能不能离地、平衡高度
  const balloonNeed = Math.max(0, M - levHold);
  let equilibrium: number | null = null, canFly = false;
  if (M > 0) {
    if (levHold >= M) { canFly = true; equilibrium = null; }
    else if (hotAir > 0) {
      const p = balloonNeed / (AERO.liftPerM3 * hotAir);
      canFly = p <= 1 || vertT >= balloonNeed - AERO.liftPerM3 * hotAir;
      equilibrium = p <= 1 ? Math.round(altitudeFor(p)) : null;
    } else canFly = vertT >= balloonNeed;
  }
  const liftNow = liftAt + levHold + vertT;
  const lc: V3 | null = liftW ? [lx / liftW, ly / liftW, lz / liftW] : null;

  // -------- 组装、连通、操纵
  if (!role("assembler").length) issues.push({ type: "aero_no_assembler", message: "没有物理组装器（physics assembler）：不放它，整艘船只是一堆方块，不会变成能飞的物体。放在船体上，组装前所有部件要用胶粘在一起" });
  const conn = connectedParts(cells, cellSet);
  if (conn.parts > 1) issues.push({ type: "aero_disconnected", message: `整机分成 ${conn.parts} 块互不相连的部分（最大一块 ${conn.largest} 格）：物理组装器只带走面或棱相接的方块，悬空的部分会留在原地。把它们连到船体上`, samples: conn.samples });
  if (!role("helm").length) issues.push({ type: "aero_no_helm", message: "没有操纵台（方向舵轮 / 节流杆 / 导航桌之类）：驾驶舱放一个，否则只能靠红石控制推进" });
  if (M > 0 && !canFly) issues.push({ type: "aero_cannot_lift", message: `飞不起来：总质量 ${r1(M)}，levitite 托 ${r1(levHold)}，热气 ${hotAir} m³ 在当前高度托 ${r1(liftAt)}${vertT ? `，竖直桨 ${r1(vertT)}` : ""}。还差 ${r1(balloonNeed - liftAt - vertT)}：加 ${Math.ceil((balloonNeed - liftAt - vertT) / 10)} 块 levitite，或把气囊扩大约 ${Math.ceil((balloonNeed - liftAt - vertT) / (AERO.liftPerM3 * Math.max(0.3, cruiseP)))} m³ 并配足燃烧器` });
  if (M > 0 && levHold >= M && !hotAir && !vertT) issues.push({ type: "aero_hover_only", message: "只有 levitite：它最多托住自重，飞艇只能停在组装时的高度，升不上去也降不下来。要改变高度，加一个热气囊加燃烧器，或者朝上的螺旋桨" });
  if (lc && M > 0) {
    const L = Math.max(1, Math.abs((hi[0] - lo[0]) * fwd[0]) + Math.abs((hi[2] - lo[2]) * fwd[1]) + 1);
    const ds = (lc[0] - mass.com[0]) * fwd[0] + (lc[2] - mass.com[2]) * fwd[1];
    if (Math.abs(ds) > 0.08 * L) issues.push({ type: "aero_trim", message: `升力中心偏${ds > 0 ? "船首" : "船尾"} ${r1(Math.abs(ds))} 格（船长 ${L}）：Sable 按真实刚体计算，飞起来会${ds > 0 ? "抬头" : "低头"}。把 levitite / 气囊挪向重心，或把重物挪过去`, samples: [lc.map(Math.round) as V3] });
    if (lc[1] < mass.com[1]) issues.push({ type: "aero_top_heavy", message: `升力中心（y ${r1(lc[1])}）低于重心（y ${r1(mass.com[1])}）：头重脚轻，组装后会翻。升力（levitite、气囊）放在重物上方` });
  }
  const noItem = new Set<string>();
  for (const k of cells) { const n = at(k)?.name; if (n && gameBlock(n)?.noItem) noItem.add(n); }
  if (noItem.size) issues.push({ type: "aero_no_item", message: `这些方块在生存模式拿不到物品，建造机放不了：${[...noItem].slice(0, 5).join("、")}` });

  const report = {
    physics: "aeronautics", assumptions: `${AERO.version}；质量 = 游戏数据包里的 Sable 质量（kpg，无规则 = ${gameCatalog()?.physics?.defaultMass ?? 1}），重力 ${AERO.gravity}；转速按 ${rpm} RPM（craft({rpm}) 可改）`,
    mass: { kpg: r1(M), weight: r1(M * AERO.gravity), com: mass.com.map(r1), blocks: mass.blocks, heaviest: mass.heaviest },
    altitude: { base: Math.round(baseY), pressure: r1(cruiseP * 100) / 100, ...(equilibrium !== null ? { equilibriumY: equilibrium } : {}) },
    levitite: { blocks: levCells.length, capacity: r1(levCap), holds: r1(levHold) },
    balloons: balloons.map(b => ({ at: b.at, volumeM3: b.volume, burners: b.burners, vents: b.vents, hotAirM3: Math.min(b.volume, b.supply), open: b.leak })),
    lift: { total: r1(liftNow), ratio: M ? r1((liftNow / M) * 100) / 100 : 0, canFly, ...(lc ? { center: lc.map(r1) } : {}) },
    propulsion: { rpm, axial: fw.length, vertical: up.length, side: thrusters.filter(t => t.powered && t.axis === "side").length, unpowered: unpowered.length, envelopeBlocks: envBlocks, topSpeed: r1(vmax), staticThrust: r1(sumT * cruiseP) },
    parts: Object.fromEntries([...byRole.entries()].map(([r, l]) => [r, l.length])),
  };
  return { report, issues };
}

function centroid(cells: number[]): V3 {
  const c: V3 = [0, 0, 0];
  for (const k of cells) { const p = unkey(k); c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  const n = Math.max(1, cells.length);
  return [c[0] / n, c[1] / n, c[2] / n];
}

/** 面或棱相接（18 邻域）的连通块数：物理组装器只带走连在一起的方块 */
function connectedParts(cells: number[], set: Set<number>) {
  const seen = new Set<number>(), sizes: { n: number; at: V3 }[] = [];
  const N18: V3[] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) { const s = Math.abs(x) + Math.abs(y) + Math.abs(z); if (s >= 1 && s <= 2) N18.push([x, y, z]); }
  for (const k of cells) {
    if (seen.has(k)) continue;
    let n = 0; const stack = [k]; seen.add(k);
    while (stack.length) {
      const [x, y, z] = unkey(stack.pop()!); n++;
      for (const [a, b, c] of N18) { const nk = k3(x + a, y + b, z + c); if (set.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); } }
    }
    sizes.push({ n, at: unkey(k) as V3 });
  }
  sizes.sort((a, b) => b.n - a.n);
  return { parts: sizes.length, largest: sizes[0]?.n ?? 0, samples: sizes.slice(1, 6).map(s => s.at) };
}
