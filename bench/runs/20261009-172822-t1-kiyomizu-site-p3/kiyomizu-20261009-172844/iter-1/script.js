// 清水寺 本堂 + 清水の舞台（懸造）— mountain-1 场地
b.style("japanese");

// ---- 尺寸（1 格 = 0.5 m）
// 本堂 53×33（13×8 开间，面阔 26.5 m > 进深 16.5 m），舞台 37×20 从正面向下坡伸出
const HW = 53, HD = 33, SW = 37, SD = 20;

// ---- 选址：主体坐坡上，舞台朝下坡（北，湖面方向），舞台前沿净空目标 22–30 格
const cands = scanSite({ main: [HW, HD], front: [SW, SD], drop: [22, 30], terrain: "slope", facing: "north", step: 2, top: 5 });
const c = cands[0];
log("pick", JSON.stringify(c));
const [[x1, z1], [x2, z2]] = c.main;
const y = c.y;

// ---- 清树：只清建筑占地（含屋檐与舞台）内的整棵树
b.clearVegetation({ rect: c.bounds, margin: 5 });

// ---- 本堂：入母屋桧皮葺，深出檐，正面朝北；前部架空处自动出懸造柱网；两侧翼廊（楽舎）
const h = b.hall({
  rect: [[x1, z1], [x2, z2]], y, height: 11, front: "north", bay: 4,
  accent: "red_terracotta", open: ["north"], wings: { height: 6 },
  roof: { overhang: 5, cornerLift: 2 },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, veranda: h.veranda, stilts: h.stilts, roof: h.roof, grid: h.grid }));

// ---- 舞台：翼廊之间，向北伸出，贴回廊外沿，地板与本堂齐平
const vz1 = h.veranda[0][1];
const cx = Math.round((x1 + x2) / 2);
const sx1 = cx - Math.floor(SW / 2), sx2 = sx1 + SW - 1;
const stage = [[sx1, vz1 - SD], [sx2, vz1]];
const st = b.stilts({
  rect: stage, top: y - 1, align: h.grid, every: 6, size: 2, nuki: 5,
  base: "polished_andesite",
  deck: { open: ["south"], accent: "red_terracotta" },
});
log("stage", JSON.stringify(st.legs), "levels", st.levels);
log("stage front drop", y - 1 - siteY(cx, vz1 - SD), "ground under front edge", siteY(cx, vz1 - SD));

// ---- 舞台前沿：中央一对石灯笼式的灯（挂在栏杆望柱上）
for (const x of [sx1 + 1, sx2 - 1]) b.set([x, y + 2, vz1 - SD + 1], "lantern");

// ---- 本堂背后：山侧石阶参道（东侧），接回廊
const ez = Math.round((z1 + z2) / 2);
const gy = siteY(x2 + 8, ez);
log("east approach ground", gy, "floor", y);

// ---- 植被：舞台两侧下坡留出的林木（枫、樱），舞台正前方不种，近景地被
const bx1 = c.bounds[0][0], bz1 = c.bounds[0][1], bx2 = c.bounds[1][0], bz2 = c.bounds[1][1];
b.forest({
  rect: [[bx1 - 14, bz1 - 16], [bx2 + 14, bz1 + 6]], count: 10, kinds: { maple: 3, cherry: 2 }, minDist: 7,
  avoid: [[[sx1 - 4, bz1 - 30], [sx2 + 4, bz2]], [[x1 - 6, z1 - 12], [x2 + 6, z2 + 8]]], seed: 7,
});
b.groundCover({ rect: [[bx1 - 16, bz1 - 20], [bx2 + 16, bz2 + 12]], density: 0.15, kinds: { short_grass: 10, fern: 3, tall_grass: 1, bush: 1 } });
