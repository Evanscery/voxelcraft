// 湖畔法师塔：西北小湾。塔坐在临水的八角石台上，台上一圈水渠；
// 石阶下到湾中的六角水亭，水亭南面接木栈桥码头。
b.style("fantasy");
b.style({ glass: "light_blue_stained_glass_pane" });

const C = [22, 16];          // 塔中心
const TY = 76;               // 塔首层地面（站立高度），台基顶块 = 75
const PT = TY - 1;
const PC = [49, 16];         // 凉亭中心
const PF = 65;               // 凉亭地板块（站立 66）
const ROOF = "dark_prismarine";

// ---------- 场地：清树、开挖台基上坡一侧 ----------
b.clearVegetation({ rect: [[0, 0], [60, 42]], margin: 2 });
b.excavate({
  rect: [[0, 0], [40, 34]], blend: 0,
  y: (x, z) => Math.round(PT + Math.max(0, Math.hypot(x - C[0], z - C[1]) - 12.5) * 2.5),
});

// ---------- 八角台基 + 水渠 + 矮墙 ----------
const fpPlinth = b.regular(C, 12, 8);
const fpT = b.regular(C, 8, 8);
b.foundation({ fp: fpPlinth, top: PT, block: "stone_bricks", batter: 4 });
const towerCells = new Set(b.footprint(fpT).cells.map(([x, z]) => x + "," + z));
const chanCells = b.footprint(b.regular(C, 9.7, 8)).cells.filter(([x, z]) => !towerCells.has(x + "," + z));
const isDoorBridge = (x, z) => x > C[0] + 5 && Math.abs(z - C[1]) <= 1;
b.floor({ fp: b.regular(C, 11.2, 8), y: PT, block: "polished_andesite" });  // 走道铺面
for (const [x, z] of chanCells) {
  if (isDoorBridge(x, z)) { b.set([x, PT, z], "polished_diorite"); continue; }
  b.set([x, PT, z], null);
  b.set([x, PT - 1, z], "water");
}
// 台基外缘矮墙（东面留出石阶口），八个角上放灯
const pr = b.footprint(fpPlinth);
for (const [x, z] of pr.ring) {
  if (x >= C[0] + 10 && Math.abs(z - C[1]) <= 1) continue;
  b.set([x, PT + 1, z], "stone_brick_wall");
}
for (let k = 0; k < 8; k++) {
  const a = (22.5 + 45 * k) * Math.PI / 180, px = C[0] + 11.5 * Math.cos(a), pz = C[1] + 11.5 * Math.sin(a);
  const [x, z] = pr.ring.reduce((m, c) => (Math.hypot(c[0] - px, c[1] - pz) < Math.hypot(m[0] - px, m[1] - pz) ? c : m));
  b.set([x, PT + 2, z], "lantern");
}

// ---------- 八角塔 ----------
const edges = b.footprint(fpT).edges;
const doorEdge = edges.reduce((bi, e, i) => (e.mid[0] > edges[bi].mid[0] ? i : bi), 0);
log("tower edges", JSON.stringify(edges.map(e => [e.out, e.mid.map(v => Math.round(v))])), "door", doorEdge);
b.floor({ fp: fpT, y: PT, block: "polished_diorite", pattern: "border", alt: "calcite" });
const T = b.tower({
  fp: fpT, y: TY, height: 32, block: "calcite", floor: 8,
  roof: "cone", roofMaterial: ROOF, pitch: 1.8, overhang: 1,
  finial: ["amethyst_block", "end_rod"], windows: true, door: { edge: doorEdge },
});
log("tower", JSON.stringify(T && { top: T.top, peak: T.peakY }));
// 楼层线脚 + 檐下挑口
const bandCells = b.footprint(b.regular(C, 9, 8)).cells.filter(([x, z]) => !towerCells.has(x + "," + z));
for (const y of [TY + 7, TY + 15, TY + 23]) for (const [x, z] of bandCells) b.set([x, y, z], "polished_diorite");
for (const [x, z] of bandCells) b.set([x, TY + 30, z], "smooth_quartz_slab[type=top]");
b.weather({ from: [C[0] - 9, TY, C[1] - 9], to: [C[0] + 9, TY + 31, C[1] + 9], replace: { calcite: { polished_diorite: 0.07 } }, scale: 3 });
// 门两侧挂灯
b.set([C[0] + 8, TY, C[1] - 1], "lantern");
b.set([C[0] + 8, TY, C[1] + 1], "lantern");

// 螺旋楼梯：首层 → 顶层（站立 TY+24）
b.spiralStair({ center: C, y: TY, to: TY + 24, r: 2, block: "warped_stairs", core: "stripped_warped_stem" });

// 室内：二、三层沿墙书架（避开窗口），顶层附魔台；各层灯
const interior = b.footprint(fpT).cells.filter(([x, z]) => !b.footprint(fpT).ring.some(([a, c]) => a === x && c === z));
const ringSet = new Set(b.footprint(fpT).ring.map(([x, z]) => x + "," + z));
const innerRing = interior.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => ringSet.has((x + dx) + "," + (z + dz))));
const nearWindow = (x, z) => { const a = (Math.atan2(z - C[1], x - C[0]) * 180 / Math.PI + 360) % 45; return a < 10 || a > 35; };
for (const fy of [TY + 8, TY + 16, TY + 24]) {
  for (const [x, z] of innerRing) if (!nearWindow(x, z) && b.isEmpty([x, fy, z])) {
    b.set([x, fy, z], "bookshelf");
    if (fy !== TY + 24) b.set([x, fy + 1, z], "bookshelf");
  }
}
b.set([C[0] + 4, TY + 24, C[1]], "enchanting_table");
b.set([C[0] - 4, TY + 24, C[1]], "lectern", { facing: "east" });
b.set([C[0], TY + 24, C[1] + 4], "brewing_stand");
for (const fy of [TY, TY + 8, TY + 16, TY + 24]) for (const [dx, dz] of [[3, 3], [-3, 3], [3, -3], [-3, -3]]) if (b.isEmpty([C[0] + dx, fy, C[1] + dz])) b.set([C[0] + dx, fy, C[1] + dz], "lantern");

// ---------- 石阶：台基东口 → 水亭 ----------
b.foundation({ rect: [[33, 15], [33, 17]], top: PT, block: "stone_bricks" });
b.stairs({ from: [PC[0] - 7, PF + 1, C[1] + 1], dir: "west", steps: PT - PF - 1, width: 3, block: "stone_brick_stairs", solid: "stone_bricks", railing: true });
b.foundation({ rect: [[PC[0] - 6, 15], [PC[0] - 5, 17]], top: PF, block: "stone_bricks" });

// ---------- 六角水亭 ----------
const fpPavBase = b.regular(PC, 6, 6);
const fpPav = b.regular(PC, 5, 6);
b.foundation({ fp: fpPavBase, top: PF, block: "stone_bricks", batter: 4 });
b.floor({ fp: fpPavBase, y: PF, block: "calcite", pattern: "border", alt: "polished_diorite" });
b.floor({ rect: [[PC[0] - 6, 15], [PC[0] - 5, 17]], y: PF, block: "calcite" });
b.ringPillars({ fp: fpPav, top: PF + 6, bottom: PF + 1, block: "stripped_warped_stem", every: 99, base: "polished_diorite" });
for (const [x, z] of b.footprint(fpPav).ring) b.set([x, PF + 6, z], "stripped_warped_stem", { axis: "y" });
for (const [x, z] of b.footprint(fpPav).ring) {
  const westGap = x <= PC[0] - 3 && Math.abs(z - PC[1]) <= 1;
  const southGap = z >= PC[1] + 3 && Math.abs(x - PC[0]) <= 1;
  if (!westGap && !southGap && b.isEmpty([x, PF + 1, z])) b.set([x, PF + 1, z], "warped_fence");
}
b.roof({ footprint: fpPav, y: PF + 7, type: "pyramid", overhang: 2, material: ROOF, finial: ["amethyst_block", "end_rod"] });
b.set([PC[0], PF + 6, PC[1]], "chain");
b.set([PC[0], PF + 5, PC[1]], "lantern[hanging=true]");
// 亭中石桌凳
b.set([PC[0], PF + 1, PC[1]], "polished_diorite_wall");
b.set([PC[0], PF + 2, PC[1]], "smooth_quartz_slab");
for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) b.set([PC[0] + dx, PF + 1, PC[1] + dz], "polished_diorite_slab");

// ---------- 码头 + 小船 ----------
const P = b.pier({ from: [PC[0], 22], to: [PC[0], 38], width: 3, y: PF - 1, block: "spruce_planks", pilings: "spruce_log", railing: "spruce_fence" });
for (const x of [PC[0] - 2, PC[0] + 2]) b.set([x, PF + 1, 38], "lantern");
b.boat({ at: [PC[0] - 4, 31], wood: "oak", yaw: 0 });
b.boat({ at: [PC[0] + 4, 35], wood: "cherry", yaw: 180 });

// ---------- 地被 ----------
b.groundCover({ rect: [[0, 0], [60, 34]], density: 0.2 });
b.weather({ from: [8, 40, 2], to: [56, PT, 32], replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.06 } }, low: 6 });
