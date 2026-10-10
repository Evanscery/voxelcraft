// 哥特式修道院礼拜堂 + 回廊中庭（mountain-1）
// 1 格 = 0.5 m。中殿 x 12..76 × z 70..100（65×31 格 ≈ 32.5 m × 15.5 m），正立面朝西。
// 钟楼在西北角（x 12..23, z 58..69），回廊在中殿北侧（x 44..76, z 38..70），比中殿低 3 格，台阶相连。
b.style("gothic");
b.style({ roof: "deepslate_tile", glass: "glass_pane" });

const FL = 110;            // 中殿室内地面
const WT = 129;            // 中殿墙顶
const CF = 107;            // 回廊地面
const STONE = "stone_bricks", TRIM = "polished_deepslate", DARK = "deepslate_bricks";
const glassMix = mix({ blue_stained_glass_pane: 4, light_blue_stained_glass_pane: 2, purple_stained_glass_pane: 1, red_stained_glass_pane: 1 });

// ---------- 场地 ----------
b.clearVegetation({ rect: [[0, 28], [92, 112]], margin: 3 });
b.excavate({ rect: [[9, 55], [81, 103]], y: FL - 2, blend: 1 });
b.excavate({ rect: [[43, 37], [77, 69]], y: CF - 2, blend: 2 });

// 南侧与回廊西侧的挡土墙：只在原地面明显高于台面的段落砌
function retain(points, floorTop) {
  let seg = [];
  const flush = () => { if (seg.length >= 2) b.retainingWall({ path: [seg[0], seg[seg.length - 1]], top: (x, z) => Math.max(floorTop + 1, siteY(x, z)), block: STONE, cap: "stone_brick_slab" }); seg = []; };
  for (const p of points) { if (siteY(p[0], p[1]) >= floorTop + 3) seg.push(p); else flush(); }
  flush();
}
retain(range(9, 81).map(x => [x, 104]), FL - 1);
retain(range(38, 65).map(z => [42, z]), CF - 1);

// 台基：中殿台地、钟楼台基、回廊台地（石垣收分）
b.foundation({ rect: [[9, 66], [81, 103]], top: FL - 1, block: STONE, batter: true });
b.foundation({ rect: [[9, 55], [26, 69]], top: FL - 1, block: STONE });
b.foundation({ rect: [[43, 37], [77, 69]], top: CF - 1, block: STONE });
b.band({ from: [43, 37], to: [77, 37], y: CF - 1, out: "north", block: "stone_brick_stairs", kind: "cornice" });
b.clear([45, CF, 65], [75, FL - 1, 69]);   // 回廊南廊比中殿台地低 3 格
// 台地边缘矮墙
b.railing({ path: [[81, 66], [81, 103], [9, 103], [9, 92]], y: FL, style: "parapet", block: "stone_brick_wall", cap: "stone_brick_slab" });
b.railing({ path: [[9, 78], [9, 70]], y: FL, style: "parapet", block: "stone_brick_wall", cap: "stone_brick_slab" });
b.railing({ path: [[27, 66], [43, 66]], y: FL, style: "parapet", block: "stone_brick_wall", cap: "stone_brick_slab" });
b.railing({ path: [[77, 66], [81, 66]], y: FL, style: "parapet", block: "stone_brick_wall", cap: "stone_brick_slab" });

// 西侧大台阶：从前庭升到正门
{
  const g = siteY(6, 85), steps = FL - 1 - g;
  b.stairs({ from: [9 - steps, g + 1, 81], dir: "east", steps, width: 9, block: "stone_brick_stairs", solid: STONE, railing: true });
  log("west stair steps", steps, "ground", g);
}

// ---------- 回廊 ----------
b.floor({ rect: [[45, 39], [75, 69]], y: CF - 1, block: STONE, pattern: "border", alt: "polished_andesite" });
b.floor({ rect: [[51, 45], [69, 63]], y: CF - 1, block: "grass_block" });
// 十字小径通往喷泉
b.fill([59, CF - 1, 45], [61, CF - 1, 63], "polished_andesite");
b.fill([51, CF - 1, 53], [69, CF - 1, 55], "polished_andesite");
// 外墙（北、西、东），南面即中殿北墙
const CW_TOP = 116;
b.fill([44, CF, 38], [76, CW_TOP, 38], STONE);
b.fill([44, CF, 38], [44, CW_TOP, 69], STONE);
b.fill([76, CF, 38], [76, CW_TOP, 69], STONE);
for (const x of [52, 56, 64, 68]) b.window({ at: [x, CF + 2, 38], out: "north", kind: "glass", width: 1, height: 3 });
for (const z of [46, 50, 58, 62]) { b.window({ at: [44, CF + 2, z], out: "west", kind: "glass", width: 1, height: 3 }); b.window({ at: [76, CF + 2, z], out: "east", kind: "glass", width: 1, height: 3 }); }
b.window({ at: [60, CF + 2, 38], out: "north", kind: "glass", width: 1, height: 3 });
b.window({ at: [76, CF + 2, 54], out: "east", kind: "glass", width: 1, height: 3 });
// 西门：从外面进回廊
b.arch({ from: [44, 53], to: [44, 55], out: "west", y: CF, height: 3, kind: "pointed", trim: TRIM });
b.band({ from: [44, 38], to: [76, 38], y: CW_TOP, out: "north", block: "stone_brick_stairs", kind: "cornice" });
// 四面连拱廊（每边 5 跨，深色墩柱），中跨通向中庭
const arc = [
  { from: [50, 44], to: [70, 44], out: "south" },
  { from: [50, 64], to: [70, 64], out: "north" },
  { from: [50, 44], to: [50, 64], out: "east" },
  { from: [70, 44], to: [70, 64], out: "west" },
];
for (const a of arc) {
  b.arcade({ ...a, y: CF, height: 4, bay: 4, kind: "pointed", block: STONE, pier: TRIM, above: 0 });
  // 矮墙：除中跨外，拱下砌一道矮栏
  const horiz = a.from[1] === a.to[1];
  for (let t = 1; t < 20; t++) {
    if (t % 4 === 0 || (t >= 9 && t <= 11)) continue;
    const x = horiz ? a.from[0] + t : a.from[0], z = horiz ? a.from[1] : a.from[1] + t;
    b.set([x, CF, z], "stone_brick_wall");
  }
}
// 廊顶：四面单坡顶向中庭倾斜
b.roof({ rect: [[44, 38], [76, 44]], y: 114, type: "shed", rise: "north", overhang: 1, pitch: 0.5, material: "deepslate_tile" });
b.roof({ rect: [[44, 64], [76, 69]], y: 114, type: "shed", rise: "south", overhang: 1, pitch: 0.5, material: "deepslate_tile" });
b.roof({ rect: [[44, 45], [50, 63]], y: 114, type: "shed", rise: "west", overhang: 0, pitch: 0.5, material: "deepslate_tile" });
b.roof({ rect: [[70, 45], [76, 63]], y: 114, type: "shed", rise: "east", overhang: 0, pitch: 0.5, material: "deepslate_tile" });
// 中央喷泉
b.fountain({ center: [60, 54], r: 4, sides: 8, tiers: 2, y: CF - 1, block: STONE, trim: "polished_andesite" });
// 花木：四角杜鹃丛 + 零星花草
for (const [x, z] of [[54, 48], [66, 48], [54, 60], [66, 60]]) b.set([x, CF, z], "flowering_azalea");
const flowers = ["poppy", "cornflower", "lily_of_the_valley", "oxeye_daisy", "allium", "short_grass", "short_grass", "fern"];
for (let x = 51; x <= 69; x++) for (let z = 45; z <= 63; z++) {
  if (b.get([x, CF - 1, z]) !== "grass_block" || !b.isEmpty([x, CF, z])) continue;
  if (Math.hypot(x - 60, z - 54) < 6) continue;
  const r = rand(x, 7, z);
  if (r < 0.16) b.set([x, CF, z], flowers[Math.floor(rand(z, 3, x) * flowers.length)]);
}
// 回廊南廊 → 中殿：三级台阶 + 尖拱门
b.stairs({ from: [61, CF, 67], dir: "south", steps: 3, width: 3, block: "stone_brick_stairs", solid: STONE });

// ---------- 中殿 ----------
b.walls({ fp: [[12, 70], [76, 100]], y: FL, height: WT - FL + 1, block: STONE });
b.floor({ rect: [[13, 71], [75, 99]], y: FL - 1, block: "polished_andesite", pattern: "checker", alt: "polished_deepslate" });
b.arch({ from: [59, 70], to: [61, 70], out: "north", y: FL, height: 3, kind: "pointed", trim: TRIM });
// 勒脚、腰线、檐口
for (const [from, to, out] of [[[12, 100], [76, 100], "south"], [[12, 70], [76, 70], "north"], [[76, 70], [76, 100], "east"]]) {
  b.band({ from, to, y: FL, out, block: "deepslate_brick_stairs", kind: "base" });
  b.band({ from, to, y: WT, out, block: "deepslate_brick_stairs", kind: "cornice" });
}
b.band({ from: [12, 100], to: [76, 100], y: FL + 3, out: "south", block: "stone_brick_slab", kind: "slab" });
// 侧窗（8 开间，柱距 8）与扶壁
const bays = range(16, 72, 8);
for (const x of bays) {
  b.window({ at: [x, FL + 4, 100], out: "south", kind: "pointed", width: 5, height: 12, glass: glassMix, frame: "polished_andesite" });
  for (let y = FL + 4; y < FL + 4 + 9; y++) b.set([x, y, 100], "polished_andesite");          // 中梃
  if (x >= 32) {
    const cl = x >= 48;                                                                   // 回廊一侧窗台抬高
    const sill = cl ? FL + 8 : FL + 4, h = cl ? 8 : 12;
    b.window({ at: [x, sill, 70], out: "north", kind: "pointed", width: 5, height: h, glass: glassMix, frame: "polished_andesite" });
    for (let y = sill; y < sill + h - 3; y++) b.set([x, y, 70], "polished_andesite");
  }
}
for (const x of range(20, 68, 8)) {
  b.buttress({ at: [x, 100], out: "south", y: FL, height: 17, depth: 3 });
  if (x === 28 || x === 36) b.buttress({ at: [x, 70], out: "north", y: FL, height: 17, depth: 3 });
}
// 角部扶壁
b.buttress({ at: [12, 100], out: "south", y: FL, height: 18, depth: 3 });
b.buttress({ at: [12, 100], out: "west", y: FL, height: 18, depth: 3 });
b.buttress({ at: [76, 100], out: "south", y: FL, height: 18, depth: 3 });
b.buttress({ at: [76, 100], out: "east", y: FL, height: 18, depth: 3 });
// 东立面：大尖拱窗 + 两道扶壁
b.window({ at: [76, FL + 3, 85], out: "east", kind: "pointed", width: 7, height: 16, glass: glassMix, frame: "polished_andesite" });
for (let y = FL + 3; y < FL + 3 + 11; y++) { b.set([76, y, 83], "polished_andesite"); b.set([76, y, 87], "polished_andesite"); }
b.buttress({ at: [76, 78], out: "east", y: FL, height: 18, depth: 3, width: 2 });
b.buttress({ at: [76, 91], out: "east", y: FL, height: 18, depth: 3, width: 2 });

// 西立面：凸出的门框 + 两重尖拱 + 门 + 玫瑰窗 + 扶壁
b.fill([10, FL, 80], [11, FL + 10, 90], STONE);
for (let z = 80; z <= 90; z++) { b.set([10, FL + 11, z], "deepslate_brick_stairs", { facing: "east" }); b.set([11, FL + 11, z], "deepslate_brick_slab"); }
b.arch({ from: [10, 82], to: [10, 88], out: "west", y: FL, height: 5, kind: "pointed", trim: TRIM });
b.arch({ from: [11, 83], to: [11, 87], out: "west", y: FL, height: 4, kind: "pointed", depth: 2 });
b.arch({ from: [12, 83], to: [12, 87], out: "west", y: FL, height: 4, kind: "pointed", fill: "dark_oak_planks" });
for (let y = FL + 2; y <= FL + 8; y++) for (let z = 83; z <= 87; z++) if (b.get([12, y, z]) === "dark_oak_planks" && y >= FL + 3) b.set([12, y, z], "chiseled_stone_bricks");
for (const z of [84, 85, 86]) b.door({ at: [12, FL, z], facing: "west", block: "dark_oak_door", hinge: z === 84 ? "left" : "right" });
b.buttress({ at: [12, 79], out: "west", y: FL, height: 18, depth: 3, width: 2 });
b.buttress({ at: [12, 92], out: "west", y: FL, height: 18, depth: 3, width: 2 });

// 屋顶：陡双坡，深板岩瓦，石砌山墙
const nr = b.roof({ rect: [[12, 70], [76, 100]], y: WT + 1, type: "gable", ridge: "x", overhang: 1, material: "deepslate_tile", gableBlock: STONE });
log("nave roof peak", nr.peakY);
b.window({ at: [12, FL + 12, 85], out: "west", kind: "rose", width: 11, frame: "polished_andesite", glass: "purple_stained_glass_pane" });
b.window({ at: [12, WT + 8, 85], out: "west", kind: "pointed", width: 1, height: 4 });       // 山墙通风小窗
// 山墙顶十字
for (const x of [12, 76]) {
  for (let y = nr.peakY + 1; y <= nr.peakY + 4; y++) b.set([x, y, 85], "stone_brick_wall");
  b.set([x, nr.peakY + 3, 84], "stone_brick_wall"); b.set([x, nr.peakY + 3, 86], "stone_brick_wall");
}

// 室内：两排长椅 + 中央通道 + 东端祭坛
b.floorplan({ rect: [[12, 70], [76, 100]], y: FL, height: WT - FL, rooms: [{ name: "中殿", use: "chapel", rect: [[12, 70], [76, 100]], back: "east" }] });

// ---------- 钟楼（西北角，方塔 + 八角尖顶） ----------
const TX0 = 12, TX1 = 23, TZ0 = 58, TZ1 = 69, TT = 171;
b.walls({ fp: [[TX0, TZ0], [TX1, TZ1]], y: FL, height: TT - FL + 1, block: STONE });
b.door({ at: [TX0, FL, 64], facing: "west", block: "dark_oak_door" });
b.arch({ from: [TX0, 63], to: [TX0, 65], out: "west", y: FL, height: 3, kind: "pointed", trim: TRIM });
b.set([TX0, FL, 63], STONE); b.set([TX0, FL + 1, 63], STONE); b.set([TX0, FL, 65], STONE); b.set([TX0, FL + 1, 65], STONE);
for (const y of [130, 150]) b.fill([TX0 + 1, y - 1, TZ0 + 1], [TX1 - 1, y - 1, TZ1 - 1], "dark_oak_planks");
// 线脚
for (const y of [130, 150, TT]) {
  const kind = y === TT ? "cornice" : "slab", blk = y === TT ? "deepslate_brick_stairs" : "stone_brick_slab";
  b.band({ from: [TX0, TZ0], to: [TX1, TZ0], y, out: "north", block: blk, kind });
  b.band({ from: [TX0, TZ0], to: [TX0, TZ1], y, out: "west", block: blk, kind });
  b.band({ from: [TX1, TZ0], to: [TX1, TZ1], y, out: "east", block: blk, kind });
}
// 窗：下层成对小尖窗，钟室每面两道高尖拱开口
for (const y of [134, 142]) {
  b.window({ at: [TX0, y, 64], out: "west", kind: "pointed", width: 2, height: 5 });
  b.window({ at: [17, y, TZ0], out: "north", kind: "pointed", width: 2, height: 5 });
  b.window({ at: [TX1, y, 63], out: "east", kind: "pointed", width: 2, height: 5 });
}
for (const c of [61, 66]) {
  b.arch({ from: [TX0, c + 1], to: [TX0, c - 1], out: "west", y: 156, height: 9, kind: "pointed", trim: TRIM });
  b.arch({ from: [TX1, c - 1], to: [TX1, c + 1], out: "east", y: 156, height: 9, kind: "pointed", trim: TRIM });
}
for (const c of [15, 20]) {
  b.arch({ from: [c - 1, TZ0], to: [c + 1, TZ0], out: "north", y: 156, height: 9, kind: "pointed", trim: TRIM });
  b.arch({ from: [c - 1, TZ1], to: [c + 1, TZ1], out: "south", y: 156, height: 9, kind: "pointed", trim: TRIM });
}
for (const c of [61, 66]) for (const x of [TX0, TX1]) b.set([x, 156, c], "stone_brick_wall");
for (const c of [15, 20]) for (const z of [TZ0, TZ1]) b.set([c, 156, z], "stone_brick_wall");
// 钟
b.line([TX0 + 1, 166, 63], [TX1 - 1, 166, 63], "dark_oak_log");
b.set([17, 165, 63], "bell", { attachment: "ceiling" });
b.set([18, 165, 63], "bell", { attachment: "ceiling" });
b.fill([TX0 + 1, 155, TZ0 + 1], [TX1 - 1, 155, TZ1 - 1], "dark_oak_planks");
// 角扶壁
for (const [at, outs] of [[[TX0, TZ0], ["west", "north"]], [[TX1, TZ0], ["north", "east"]], [[TX1, TZ1], ["east"]], [[TX0, TZ1], ["west"]]]) {
  for (const out of outs) b.buttress({ at, out, y: FL, height: 42, depth: 2 });
}
// 女儿墙 + 角塔尖 + 八角石尖顶
b.fill([TX0 + 1, TT + 1, TZ0 + 1], [TX1 - 1, TT + 1, TZ1 - 1], STONE);
b.battlements({ fp: [[TX0, TZ0], [TX1, TZ1]], y: TT + 1, block: STONE });
for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) {
  b.set([x, TT + 2, z], "chiseled_stone_bricks");
  for (let y = TT + 3; y <= TT + 6; y++) b.set([x, y, z], "stone_brick_wall");
}
{
  const H = 28, cx = (TX0 + TX1) / 2, cz = (TZ0 + TZ1) / 2;
  for (let k = 0; k < H; k++) {
    const r = 5.6 * (1 - k / H) + 0.5;
    const fp = b.footprint(b.regular([cx, cz], r, 8, 22.5));
    for (const [x, z] of fp.cells) b.set([x, TT + 2 + k, z], "deepslate_tiles");
  }
  const top = TT + 2 + H;
  for (const [x, z] of [[17, 63], [18, 63], [17, 64], [18, 64]]) if (b.isEmpty([x, top - 1, z])) b.set([x, top - 1, z], "deepslate_tiles");
  b.set([17, top, 63], "polished_deepslate_wall"); b.set([17, top + 1, 63], "polished_deepslate_wall"); b.set([17, top + 2, 63], "lightning_rod");
  log("spire top", top + 2);
}

// ---------- 风化与地被 ----------
b.weather({ from: [8, 100, 36], to: [84, 210, 107], replace: { stone_bricks: { mossy_stone_bricks: 0.08, cracked_stone_bricks: 0.06 } }, low: 4 });
b.groundCover({ rect: [[0, 30], [92, 112]], density: 0.14, mask: (x, z) => (siteY(x, z) >= 98 ? 1 : 0) });
