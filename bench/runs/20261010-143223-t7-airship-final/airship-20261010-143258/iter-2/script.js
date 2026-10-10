// 蒸汽朋克魔法飞艇「紫晶号」：悬停在 lakeside-1 湖面上空，船首朝东，艇首系在东岸的系泊塔上。
// 1 格 = 0.5 m。气囊长 62（31 m）、半径 10；吊舱（船身）长 46、宽 13、深 13，甲板下两层舱。
b.style("steampunk");

const D = 96;                 // 主甲板 y（水面 62，龙骨约 82 → 离水约 10 m）
const HX = 45, HZ = 29;       // 船身中心（湖心一侧，离南岸山坡远一些）
const x = s => HX + s, z = w => HZ + w;
const ENV = { center: [HX + 4, D + 19, HZ], length: 62, radius: 10 };

let h, e;
b.aloft(() => {
  // ---------- 气囊 ----------
  e = b.envelope({ ...ENV, facing: "east", block: "white_terracotta", alt: "light_gray_terracotta", gores: 12,
    ribs: { every: 6, block: "waxed_cut_copper" },
    fins: { size: 5, count: 4, block: "waxed_copper_grate", edge: "waxed_cut_copper" },
    nose: "waxed_copper_block", tail: "waxed_copper_block" });

  // ---------- 船身 ----------
  h = b.hull({ at: [HX, HZ], deck: D, facing: "east", length: 46, beam: 13, depth: 13, levels: 2, levelHeight: 5,
    bow: "pointed", portholes: { every: 2, block: "glass" } });
  // 船底包铜
  b.replace([10, 70, 15], [75, D - 11, 45], "dark_oak_planks", "waxed_cut_copper");
  h.levels.forEach((L, i) => log("level", i, L.y, L.height, JSON.stringify(L.rect)));
  const [L1, L2] = h.levels;
  const zr = L => [L.rect[0][1] - 1, L.rect[1][1] + 1];
  const roomsOf = (L, defs) => {
    const [z0, z1] = zr(L), lo = L.rect[0][0] - 1, hi = L.rect[1][0] + 1;
    return defs.map(([name, use, s0, s1, back]) => ({ name, use, back, rect: [[s0 == null ? lo : x(s0), z0], [s1 == null ? hi : x(s1), z1]] }));
  };
  // 上层舱：船尾轮机 → 厨房 → 魔法核心 → 船长室 → 海图室
  b.floorplan({ clip: L1.cells, y: L1.y, height: L1.height, rooms: roomsOf(L1, [
    ["Engine Room", "engine", null, -9, "west"],
    ["Galley", "kitchen", -9, -3, "south"],
    ["Arcane Core", "arcane", -3, 7, "north"],
    ["Captain", "cabin", 7, 14, "east"],
    ["Chart Room", "study", 14, null, "east"],
  ]) });
  // 下层舱：货舱 → 餐厅 → 船员舱
  b.floorplan({ clip: L2.cells, y: L2.y, height: L2.height, rooms: roomsOf(L2, [
    ["Cargo Hold", "storage", null, -6, "west"],
    ["Mess Hall", "dining", -6, 4, "north"],
    ["Crew Bunks", "bunks", 4, null, "east"],
  ]) });

  // ---------- 楼梯：甲板 → 核心舱（左舷），核心舱 → 餐厅（右舷） ----------
  b.stairwell({ from: [x(5), L1.y, z(-4)], dir: "west", to: D + 1, width: 2 });
  b.stairwell({ from: [x(-2), L2.y, z(4)], dir: "east", to: L1.y, width: 2 });

  // ---------- 魔法核心：晶体反应炉，贯穿核心舱、甲板，直通气囊底部 ----------
  const CX = x(2), CZ = z(0);
  // 舱内：符文地坛 + 黑石炉座 + 四角铜灯
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    const r = Math.max(Math.abs(dx), Math.abs(dz));
    b.set([CX + dx, L1.y - 1, CZ + dz], r === 2 ? ((dx + dz) % 2 ? "chiseled_polished_blackstone" : "amethyst_block") : "polished_blackstone_bricks");
  }
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let y = L1.y; y < D; y++) b.set([CX + dx, y, CZ + dz], null);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    b.set([CX + dx, L1.y, CZ + dz], "waxed_copper_block");
    b.set([CX + dx, L1.y + 1, CZ + dz], "waxed_copper_bulb[lit=true]");
    b.set([CX + dx, L1.y + 2, CZ + dz], "waxed_copper_grate");
    b.set([CX + dx, L1.y + 3, CZ + dz], "waxed_cut_copper");
  }
  // 晶柱：从炉座一直升到气囊底
  let topY = D + 1; while (topY < 135 && b.isEmpty([CX, topY, CZ])) topY++;
  for (let y = L1.y; y < topY; y++) b.set([CX, y, CZ], (y - L1.y) % 4 === 2 ? "sea_lantern" : "amethyst_block");
  for (const [dx, dz, f] of [[1, 0, "east"], [-1, 0, "west"], [0, 1, "south"], [0, -1, "north"]]) b.set([CX + dx, L1.y + 1, CZ + dz], "end_rod", { facing: f });
  // 甲板上：铜格栅笼 + 两圈齿轮（晶轴即齿轮轴心）+ 悬浮晶石
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let y = D + 1; y <= D + 6; y++) b.set([CX + dx, y, CZ + dz], y === D + 1 ? "polished_blackstone" : "waxed_copper_grate");
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) b.set([CX + dx, D + 1, CZ + dz], "polished_blackstone");
  b.gear({ at: [CX, D + 3, CZ], axis: "y", r: 3, block: "waxed_copper_block", hub: "amethyst_block" });
  b.gear({ at: [CX, D + 7, CZ], axis: "y", r: 2, block: "waxed_cut_copper", hub: "amethyst_block" });
  for (const [dx, dz, f] of [[2, 0, "east"], [-2, 0, "west"], [0, 2, "south"], [0, -2, "north"]]) {
    b.set([CX + dx / 2, D + 5, CZ + dz / 2], "end_rod", { facing: f });
    b.set([CX + dx, D + 5, CZ + dz], "end_rod", { facing: f });
    b.set([CX + dx * 1.5, D + 5, CZ + dz * 1.5], "amethyst_cluster", { facing: f });
  }

  // ---------- 甲板室：船首舰桥（大窗）、船尾观景廊（三面通窗） ----------
  const house = (s0, s1, w, door, name, use, back, glazeEnd) => {
    const rect = [[x(s0), z(-w)], [x(s1), z(w)]];
    b.room({ rect, y: D + 1, height: 4, wall: "dark_oak_planks", frame: { block: "stripped_dark_oak_log", every: 4 }, doors: [{ side: door, at: HZ }] });
    // 两侧通长窗带（3 格高，保留框柱）
    for (const zz of [z(-w), z(w)]) for (let xx = x(s0) + 1; xx < x(s1); xx++) if ((xx - x(s0)) % 4) b.fill([xx, D + 2, zz], [xx, D + 4, zz], "glass_pane");
    // 端头整面大窗
    b.fill([glazeEnd, D + 2, z(-w + 1)], [glazeEnd, D + 4, z(w - 1)], "glass_pane");
    b.fill([x(s0), D + 5, z(-w)], [x(s1), D + 5, z(w)], "dark_oak_planks");
    // 出檐一圈铜半砖 + 檐下吊灯
    for (let xx = x(s0) - 1; xx <= x(s1) + 1; xx++) for (const zz of [z(-w) - 1, z(w) + 1]) b.set([xx, D + 5, zz], "waxed_cut_copper_slab[type=top]");
    for (let zz = z(-w); zz <= z(w); zz++) for (const xx of [x(s0) - 1, x(s1) + 1]) b.set([xx, D + 5, zz], "waxed_cut_copper_slab[type=top]");
    for (const [xx, zz] of [[x(s0) - 1, z(-w) - 1], [x(s1) + 1, z(-w) - 1], [x(s0) - 1, z(w) + 1], [x(s1) + 1, z(w) + 1]]) b.set([xx, D + 4, zz], "lantern[hanging=true]");
    b.railing({ path: [[x(s0), z(-w)], [x(s1), z(-w)], [x(s1), z(w)], [x(s0), z(w)]], y: D + 6, closed: true, block: "dark_oak_fence" });
    b.floorplan({ rect, y: D + 1, height: 4, rooms: [{ name, use, rect, back }] });
    return rect;
  };
  const helm = house(7, 15, 4, "west", "Bridge", "helm", "west", x(15));
  const lounge = house(-20, -12, 4, "east", "Observation Lounge", "observation", "east", x(-20));
  // 舰桥顶：探照灯 + 汽笛
  b.set([x(13), D + 6, z(0)], "polished_blackstone"); b.set([x(13), D + 7, z(0)], "redstone_lamp[lit=true]");
  b.set([x(9), D + 6, z(0)], "waxed_copper_block"); b.set([x(9), D + 7, z(0)], "lightning_rod");

  // ---------- 烟囱（轮机舱锅炉）：砖烟道出甲板后折向船尾，排气管伸出艇尾外；架空铜管通到反应炉 ----------
  const SX = h.sMin - 3;
  for (const w of [-3, 3]) {
    b.fill([x(-10), L1.y, z(w)], [x(-10), D + 7, z(w)], "bricks");
    b.set([x(-10), D + 1, z(w)], "polished_blackstone");
    b.set([x(-10), D + 4, z(w)], "waxed_copper_block");
    b.fill([x(SX), D + 8, z(w)], [x(-10), D + 8, z(w)], "waxed_cut_copper");
    b.fill([x(SX), D + 9, z(w)], [x(SX), D + 10, z(w)], "waxed_copper_block");
    b.set([x(SX), D + 11, z(w)], "campfire[lit=true]");
    const sw = Math.sign(w);
    b.pipe({ path: [[x(-9), D + 4, z(w)], [x(-9), D + 4, z(2 * sw)], [x(1), D + 4, z(2 * sw)]], block: "lightning_rod" });
    b.set([x(-4), D + 5, z(2 * sw)], "waxed_copper_bulb[lit=true]");  // 压力表
  }

  // ---------- 推进器：船尾主桨 + 两舷短翼上的发动机舱 ----------
  b.propeller({ at: [x(h.sMin - 2), D - 3, z(0)], facing: "west", r: 4, shaft: 1, block: "dark_oak_planks", hub: "waxed_copper_block" });
  for (const sw of [-1, 1]) {
    const nz = z(11 * sw);
    b.cylinder({ base: [x(-12), D - 3, nz], radius: 2, height: 8, block: "waxed_cut_copper", axis: "x" });
    b.fill([x(-4), D - 3, nz], [x(-3), D - 3, nz], "waxed_copper_block");
    for (const s of [-10, -6]) { const w0 = h.width(s, D - 3); b.fill([x(s), D - 3, z((w0 + 1) * sw)], [x(s), D - 3, z(9 * sw)], "polished_blackstone_wall"); }
    b.propeller({ at: [x(-14), D - 3, nz], facing: "west", r: 4, shaft: 1, block: "dark_oak_planks", hub: "waxed_copper_block" });
    for (const s of [-10, -8, -6]) { b.set([x(s), D, nz], "piston", { facing: "up" }); b.set([x(s), D + 1, nz], "lightning_rod"); }
    // 船尾两舷的大齿轮 + 沿舷外侧的铜蒸汽管与压力表
    const gw = h.width(-17, D - 5) + 1;
    b.gear({ at: [x(-17), D - 5, z(gw * sw)], axis: "z", r: 3, block: "waxed_copper_block", hub: "iron_block" });
    b.pipe({ path: [[x(-12), D - 2, z(7 * sw)], [x(5), D - 2, z(7 * sw)]], block: "lightning_rod" });
    for (const s of [-8, -2, 4]) b.set([x(s), D - 2, z(7 * sw)], "waxed_copper_bulb[lit=true]");
  }

  // ---------- 船首：首斜桁 + 铜撞角、钟、甲板灯 ----------
  b.beam([x(h.sMax + 1), D + 1, z(0)], [x(h.sMax + 3), D + 1, z(0)], "stripped_dark_oak_log");
  b.set([x(h.sMax + 4), D + 1, z(0)], "lightning_rod", { facing: "east" });
  b.set([x(17), D + 1, z(0)], "bell");
  for (const s of [-9, -2, 17]) for (const sw of [-1, 1]) b.set([x(s), D + 2, z(h.width(s, D) * sw)], "lantern");
  // 货舱舱口
  b.fill([x(-7), D, z(-1)], [x(-6), D, z(0)], "spruce_trapdoor[half=top]");
  b.set([x(-8), D + 1, z(3)], "barrel"); b.set([x(-8), D + 1, z(4)], "barrel"); b.set([x(-7), D + 1, z(4)], "chest", { facing: "north" });

  // ---------- 吊挂：两舷铜桁架支柱（4 组）+ 锁链吊索 → 气囊 ----------
  const upTo = (px, py, pz) => { let y = py + 1; while (y < 135 && b.isEmpty([px, y, pz])) y++; return y; };
  for (const s of [-7, 3]) for (const sw of [-1, 1]) {
    const zz = z(h.width(s, D) * sw);
    const tops = [s, s + 2].map(ss => upTo(x(ss), D + 1, zz));
    [s, s + 2].forEach((ss, i) => b.fill([x(ss), D + 1, zz], [x(ss), tops[i] - 1, zz], "waxed_cut_copper"));
    for (let y = D + 3; y < Math.min(...tops) - 1; y += 3) b.set([x(s + 1), y, zz], "waxed_copper_block");
    for (let y = D + 4; y < Math.min(...tops) - 1; y += 3) b.set([x(s + 1), y, zz], "iron_bars");
  }
  const hang = (px, py, pz) => { const y = upTo(px, py, pz); if (y < 135 && y - py > 1) b.rope({ from: [px, py, pz], to: [px, y - 1, pz] }); };
  for (const s of [-11, -1, 10, 17]) for (const sw of [-1, 1]) hang(x(s), D + 1, z(h.width(s, D) * sw));
  for (const r of [helm, lounge]) for (const [xx, zz] of [[r[0][0], r[0][1]], [r[1][0], r[0][1]], [r[0][0], r[1][1]], [r[1][0], r[1][1]]]) hang(xx, D + 6, zz);
  log("envelope", e.top, e.bottom, JSON.stringify(e.nose), "keel", h.keel);
});

// ---------- 东岸系泊塔 ----------
const [NX, NY, NZ] = e.nose;
const MX = [90, 94], MZ = [NZ + 1, NZ + 5], MC = [92, NZ + 3];   // 塔身落在岸坡较缓处，塔顶平台北沿对准艇首
b.clearVegetation({ rect: [[MX[0] - 1, MZ[0] - 1], [MX[1] + 1, MZ[1] + 1]], margin: 2 });
let gmax = 0, gmin = 999;
for (let xx = MX[0]; xx <= MX[1]; xx++) for (let zz = MZ[0]; zz <= MZ[1]; zz++) { gmax = Math.max(gmax, siteY(xx, zz)); gmin = Math.min(gmin, siteY(xx, zz)); }
const PT = NY - 3;
for (const xx of MX) for (const zz of MZ) b.pillar({ at: [xx, zz], top: PT, block: "stripped_dark_oak_log", base: "polished_blackstone", baseHeight: 2 });
b.pillar({ at: MC, top: PT, block: "dark_oak_log", base: "polished_blackstone" });
// 环梁：从低处开始，碰到山坡的段自然埋进坡里
for (const y of range(gmin + 3, PT - 2, 4)) {
  const o = { onlyEmpty: true };
  b.fill([MX[0], y, MZ[0]], [MX[1], y, MZ[0]], "waxed_cut_copper", o); b.fill([MX[0], y, MZ[1]], [MX[1], y, MZ[1]], "waxed_cut_copper", o);
  b.fill([MX[0], y, MZ[0]], [MX[0], y, MZ[1]], "waxed_cut_copper", o); b.fill([MX[1], y, MZ[0]], [MX[1], y, MZ[1]], "waxed_cut_copper", o);
  b.fill([MC[0], y, MZ[0]], [MC[0], y, MZ[1]], "stripped_dark_oak_log", { onlyEmpty: true, props: { axis: "z" } });
}
for (let y = siteY(MC[0] - 1, MC[1]) + 1; y <= PT + 1; y++) b.set([MC[0] - 1, y, MC[1]], "ladder", { facing: "west" });
b.fill([MX[0] - 1, PT + 1, MZ[0] - 1], [MX[1] + 1, PT + 1, MZ[1] + 1], "dark_oak_planks");
b.set([MC[0] - 1, PT + 1, MC[1]], "ladder", { facing: "west" });
b.railing({ path: [[MX[0] - 1, MZ[0] - 1], [MX[1] + 1, MZ[0] - 1], [MX[1] + 1, MZ[1] + 1], [MX[0] - 1, MZ[1] + 1]], y: PT + 2, closed: true, block: "dark_oak_fence" });
for (const [xx, zz] of [[MX[0] - 1, MZ[0] - 1], [MX[1] + 1, MZ[0] - 1], [MX[0] - 1, MZ[1] + 1], [MX[1] + 1, MZ[1] + 1]]) b.set([xx, PT + 3, zz], "lantern");
// 系泊臂：从塔顶向西挑出，铜锥头顶住气囊艇首
b.beam([NX + 2, PT + 2, NZ], [MX[0] - 1, PT + 2, NZ], "stripped_dark_oak_log");
b.fill([NX + 2, NY, NZ], [MX[0] - 1, NY, NZ], "waxed_cut_copper");
b.set([NX + 1, NY, NZ], "lightning_rod", { facing: "west" });
b.gear({ at: [MC[0], PT - 2, MZ[0] - 1], axis: "z", r: 2, block: "waxed_copper_block", hub: "iron_block" });
b.groundCover({ rect: [[84, 24], [95, 42]], density: 0.15 });
log("mast ground", gmin, gmax, "nose", JSON.stringify(e.nose));
