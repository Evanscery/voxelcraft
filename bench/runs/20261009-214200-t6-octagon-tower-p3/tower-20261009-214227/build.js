// 湖畔法师塔：西北小湾。塔坐在临水的八角石台上，台上一圈水渠；
// 东面木梯桥下到湾中的六角水亭，水亭南面接木栈桥码头；南面石阶下到水面。
b.style("fantasy");
b.style({ glass: "light_blue_stained_glass_pane" });

const C = [23, 17];          // 塔中心
const R = 9;                 // 塔外接半径（4.5 m）
const PR = R + 4.5;          // 台基外接半径
const TY = 76;               // 塔首层站立高度，台基顶块 = 75
const PT = TY - 1;
const PF = 64;               // 凉亭地板块（站立 65，水面 62）
const ROOF = "dark_prismarine";
const WATER = 62;

// ---------- 场地：清树、开挖台基上坡一侧（顺坡放坡） ----------
b.clearVegetation({ rect: [[0, 0], [64, 46]], margin: 2 });
b.excavate({
  rect: [[0, 0], [42, 36]], blend: 0,
  y: (x, z) => Math.round(PT + Math.max(0, Math.hypot(x - C[0], z - C[1]) - PR - 0.5) * 1.8),
});

// ---------- 八角台基（浅色石，收分）+ 两格宽水渠 + 压顶 ----------
const fpPlinth = b.regular(C, PR, 8);
const fpT = b.regular(C, R, 8);
const apo = R * Math.cos(Math.PI / 8);
b.foundation({ fp: fpPlinth, top: PT, block: "polished_diorite", batter: 3 });
b.floor({ fp: fpPlinth, y: PT, block: "polished_andesite" });
const towerCells = new Set(b.footprint(fpT).cells.map(([x, z]) => x + "," + z));
const chanCells = b.footprint(b.regular(C, R + 2.4, 8)).cells.filter(([x, z]) => !towerCells.has(x + "," + z));
const isDoorBridge = (x, z) => x > C[0] + 5 && Math.abs(z - C[1]) <= 1;
for (const [x, z] of chanCells) {
  if (isDoorBridge(x, z)) { b.set([x, PT, z], "polished_diorite"); continue; }
  b.set([x, PT, z], null);
  b.set([x, PT - 1, z], "water");
  if (b.rand(x, 7, z) < 0.07) b.set([x, PT, z], "lily_pad");
}
// 台基外缘：半砖压顶（东口、南口留出），八个角上放灯
const pr = b.footprint(fpPlinth);
const plinthEast = Math.max(...pr.cells.filter(([x, z]) => z === C[1]).map(([x]) => x));
const plinthSouth = Math.max(...pr.cells.filter(([x, z]) => x === C[0]).map(([x, z]) => z));
const eastGap = (x, z) => x >= plinthEast - 1 && Math.abs(z - C[1]) <= 1;
const southGap = (x, z) => z >= plinthSouth - 1 && Math.abs(x - C[0]) <= 1;
for (const [x, z] of pr.ring) if (!eastGap(x, z) && !southGap(x, z)) b.set([x, PT + 1, z], "polished_diorite_slab");
for (let k = 0; k < 8; k++) {
  const a = (22.5 + 45 * k) * Math.PI / 180, px = C[0] + PR * Math.cos(a), pz = C[1] + PR * Math.sin(a);
  const [x, z] = pr.ring.reduce((m, c) => (Math.hypot(c[0] - px, c[1] - pz) < Math.hypot(m[0] - px, m[1] - pz) ? c : m));
  b.set([x, PT + 1, z], "polished_diorite");
  b.set([x, PT + 2, z], "lantern");
}

// ---------- 八角塔 ----------
const edges = b.footprint(fpT).edges;
const doorEdge = edges.reduce((bi, e, i) => (e.mid[0] > edges[bi].mid[0] ? i : bi), 0);
b.floor({ fp: fpT, y: PT, block: "polished_diorite", pattern: "border", alt: "calcite" });
const T = b.tower({
  fp: fpT, y: TY, height: 32, block: "calcite", floor: 8,
  roof: "cone", roofMaterial: ROOF, pitch: 1.6, overhang: 1,
  finial: ["amethyst_block", "end_rod"], windows: true, door: { edge: doorEdge },
});
log("tower", JSON.stringify({ top: T.top, peak: T.peakY }));
// 四个正面每层一扇 3×4 拱窗（暗绿框），东面首层为 3×5 拱门
const W = Math.floor(apo);
const faces = [["south", [0, W]], ["north", [0, -W]], ["west", [-W, 0]], ["east", [W, 0]]];
for (const fy of [TY, TY + 8, TY + 16, TY + 24]) for (const [out, [dx, dz]] of faces) {
  if (out === "east" && fy === TY) continue;
  b.window({ at: [C[0] + dx, fy + 2, C[1] + dz], out, width: 3, height: 4, kind: "arched", frame: ROOF });
}
b.arch({ from: [C[0] + W, C[1] - 1], to: [C[0] + W, C[1] + 1], out: "east", y: TY, height: 5, kind: "round", fill: null, trim: ROOF });
// 楼层线脚 + 檐下挑口
const bandCells = b.footprint(b.regular(C, R + 1, 8)).cells.filter(([x, z]) => !towerCells.has(x + "," + z));
for (const y of [TY + 7, TY + 15, TY + 23]) for (const [x, z] of bandCells) b.set([x, y, z], "polished_diorite");
for (const [x, z] of bandCells) b.set([x, TY + 30, z], "smooth_quartz_slab[type=top]");
b.weather({ from: [C[0] - R, TY, C[1] - R], to: [C[0] + R, TY + 31, C[1] + R], replace: { calcite: { polished_diorite: 0.06 } }, scale: 3 });

// 螺旋楼梯：首层 → 顶层（站立 TY+24）；转角踏步下垫半砖
b.spiralStair({ center: C, y: TY, to: TY + 24, r: 2, block: "warped_stairs", core: "stripped_warped_stem" });
for (let y = TY + 1; y < TY + 24; y++) for (const [dx, dz] of [[2, 2], [-2, 2], [2, -2], [-2, -2]]) {
  const p = [C[0] + dx, y, C[1] + dz];
  if ((b.get(p) || "").includes("stairs") && b.isEmpty([p[0], y - 1, p[2]])) b.set([p[0], y - 1, p[2]], "warped_slab[type=top]");
}

// 室内：二、三层沿墙书架（避开窗口），顶层附魔台；各层灯
const ringSet = new Set(b.footprint(fpT).ring.map(([x, z]) => x + "," + z));
const interior = b.footprint(fpT).cells.filter(([x, z]) => !ringSet.has(x + "," + z));
const innerRing = interior.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => ringSet.has((x + dx) + "," + (z + dz))));
const nearWindow = (x, z) => { const a = (Math.atan2(z - C[1], x - C[0]) * 180 / Math.PI + 360) % 45; return a < 12 || a > 33; };
for (const fy of [TY + 8, TY + 16, TY + 24]) for (const [x, z] of innerRing) if (!nearWindow(x, z) && b.isEmpty([x, fy, z])) {
  b.set([x, fy, z], "bookshelf");
  if (fy !== TY + 24) b.set([x, fy + 1, z], "bookshelf");
}
b.set([C[0] + 5, TY + 24, C[1]], "enchanting_table");
b.set([C[0] - 5, TY + 24, C[1]], "lectern", { facing: "east" });
b.set([C[0], TY + 24, C[1] + 5], "brewing_stand");
for (const fy of [TY, TY + 8, TY + 16, TY + 24]) for (const [dx, dz] of [[4, 4], [-4, 4], [4, -4], [-4, -4]]) if (b.isEmpty([C[0] + dx, fy, C[1] + dz])) b.set([C[0] + dx, fy, C[1] + dz], "lantern");

// ---------- 南面石阶：台基 → 水面小平台 ----------
const sSteps = PT - WATER - 1;                     // 站立 76 → 64
const sz0 = plinthSouth + sSteps;                  // 最下一级的 z
b.foundation({ rect: [[C[0] - 1, plinthSouth], [C[0] + 1, sz0 + 3]], top: WATER, block: "polished_diorite" });
b.stairs({ from: [C[0] - 1, WATER + 1, sz0], dir: "north", steps: sSteps, width: 3, block: "polished_diorite_stairs", solid: "polished_diorite", railing: true });
b.foundation({ rect: [[C[0] - 2, sz0 + 1], [C[0] + 2, sz0 + 3]], top: WATER, block: "polished_diorite" });
b.floor({ rect: [[C[0] - 2, sz0 + 1], [C[0] + 2, sz0 + 3]], y: WATER + 1, block: "polished_diorite" });
for (const dx of [-2, 2]) b.set([C[0] + dx, WATER + 2, sz0 + 3], "lantern");

// ---------- 东面木梯桥：台基东口 → 水亭（梯梁 + 木桩） ----------
const eSteps = PT - PF - 1;                        // 站立 76 → 65
const ex0 = plinthEast + eSteps;                   // 最下一级的 x
const PC = [ex0 + 1 + 6, C[1]];                    // 凉亭中心
b.stairs({ from: [ex0, PF + 1, C[1] + 1], dir: "west", steps: eSteps, width: 3, block: "spruce_stairs", railing: true });
for (let i = 0; i < eSteps; i++) for (let w = -1; w <= 1; w++) b.set([ex0 - i, PF + i, C[1] + w], "spruce_slab[type=top]");
for (const i of [2, 6]) for (const w of [-1, 1]) b.pillar({ at: [ex0 - i, C[1] + w], top: PF + i - 1, bottom: "ground", block: "spruce_log" });
log("plinthEast", plinthEast, "plinthSouth", plinthSouth, "PC", PC);

// ---------- 六角水亭：木桩平台 + 六根白石柱 + 攒尖顶 ----------
const fpPavBase = b.regular(PC, 6, 6);
const fpPav = b.regular(PC, 5, 6);
const pavBase = b.footprint(fpPavBase);
for (const [x, z] of pavBase.cells) b.set([x, PF - 1, z], "spruce_planks");
for (const [x, z] of pavBase.ring) b.set([x, PF - 1, z], "stripped_spruce_log", { axis: "y" });
b.floor({ fp: fpPavBase, y: PF, block: "calcite", pattern: "border", alt: "polished_diorite" });
b.floor({ rect: [[PC[0] - 6, C[1] - 1], [PC[0] - 5, C[1] + 1]], y: PF, block: "calcite" });
b.fill([PC[0] - 6, PF - 1, C[1] - 1], [PC[0] - 5, PF - 1, C[1] + 1], "spruce_planks");
for (let k = 0; k < 6; k++) {          // 平台角桩 + 边中桩
  for (const [rr, a] of [[5.6, 60 * k], [4.9, 60 * k + 30]]) {
    const x = Math.round(PC[0] + rr * Math.cos(a * Math.PI / 180)), z = Math.round(PC[1] + rr * Math.sin(a * Math.PI / 180));
    b.pillar({ at: [x, z], top: PF - 2, bottom: "ground", block: "spruce_log" });
  }
}
b.pillar({ at: PC, top: PF - 2, bottom: "ground", block: "spruce_log" });
b.ringPillars({ fp: fpPav, top: PF + 6, bottom: PF + 1, block: "quartz_pillar", every: 99, base: "polished_diorite" });
for (const [x, z] of b.footprint(fpPav).ring) if (b.isEmpty([x, PF + 6, z])) b.set([x, PF + 6, z], "stripped_warped_stem", { axis: "y" });
// 坐凳（西、南口留空）
for (const [x, z] of b.footprint(fpPav).ring) {
  const wGap = x <= PC[0] - 3 && Math.abs(z - PC[1]) <= 1;
  const sGap = z >= PC[1] + 3 && Math.abs(x - PC[0]) <= 1;
  if (!wGap && !sGap && b.isEmpty([x, PF + 1, z])) b.set([x, PF + 1, z], "warped_slab");
}
b.roof({ footprint: fpPav, y: PF + 7, type: "pyramid", overhang: 1, material: ROOF, finial: ["amethyst_block", "end_rod"] });
// 亭中石桌
b.set([PC[0], PF + 1, PC[1]], "diorite_wall");
b.set([PC[0], PF + 2, PC[1]], "smooth_quartz_slab");
b.set([PC[0], PF + 3, PC[1]], "lantern");

// ---------- 码头 + 小船 ----------
const P = b.pier({ from: [PC[0], PC[1] + 6], to: [PC[0], PC[1] + 23], width: 3, block: "spruce_planks", pilings: "spruce_log", railing: "spruce_fence" });
log("pier", JSON.stringify(P));
for (const x of [PC[0] - 2, PC[0] + 2]) b.set([x, P.y + 2, PC[1] + 23], "lantern");
b.boat({ at: [PC[0] - 4, PC[1] + 17], wood: "oak", yaw: 0 });
b.boat({ at: [PC[0] - 4, PC[1] + 12], wood: "cherry", yaw: 180 });
b.ship({ at: [PC[0] + 5, PC[1] + 16], facing: "south", length: 9, beam: 5, masts: 1, wood: "spruce", sail: "white_wool" });

// ---------- 地被与风化 ----------
b.groundCover({ rect: [[0, 0], [64, 36]], density: 0.2 });
b.weather({ from: [8, 40, 2], to: [40, PT, 46], replace: { polished_diorite: { diorite: 0.12, calcite: 0.05 } }, scale: 4 });
