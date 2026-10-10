// 哥特式修道院礼拜堂 + 回廊中庭（mountain-1 东侧台地，地面自西 ~104 向东 ~86 下降）
b.style("gothic");
b.style({ masonry: "stone_bricks", roof: "deepslate_tile", accent: "polished_andesite" });

const F = 100;                       // 室内地面（地板块在 F-1）
const NX1 = 54, NX2 = 120, NZ1 = 32, NZ2 = 62;   // 中殿外墙 67×31 格 ≈ 33.5×15.5 m
const WALL_H = 24, WTOP = F + WALL_H - 1;       // 墙顶 y=123（12 m）
const CZ = 47;                                    // 中殿轴线
// 回廊：外墙 x87..117, z63..92；拱廊线 x=92/112, z=67/87；中庭 x93..111, z68..86
const CX1 = 87, CX2 = 117, CZ1 = 63, CZ2 = 92, AX1 = 92, AX2 = 112, AZ1 = 67, AZ2 = 87;
const GC = [102, 77];
// 钟楼：12×12，西南角，向西凸出正立面 4 格
const TX1 = 50, TX2 = 61, TZ1 = 63, TZ2 = 74, TOP = F + 45;

// ---------- 场地 ----------
b.clearVegetation({ rect: [[38, 22], [127, 98]], margin: 3 });
b.excavate({ rect: [[42, 28], [118, 93]], y: F - 1, blend: 2 });
// 台基（坡下一侧最高约 13 格，石垣收分）
b.foundation({ rect: [[49, 28], [123, 62]], top: F - 1, block: "stone_bricks", batter: 4 });
b.foundation({ rect: [[49, 63], [62, 75]], top: F - 1, block: "stone_bricks", batter: 4 });
b.foundation({ rect: [[86, 63], [118, 93]], top: F - 1, block: "stone_bricks", batter: 4 });
// 西侧前庭铺地
b.floor({ rect: [[42, 34], [53, 60]], y: F - 1, block: "stone_bricks", pattern: "border", alt: "polished_andesite" });

// ---------- 回廊（先建，中殿南墙随后覆盖其屋面收头） ----------
b.floor({ rect: [[CX1, CZ1], [CX2, CZ2]], y: F - 1, block: "smooth_stone" });
b.floor({ rect: [[AX1 + 1, AZ1 + 1], [AX2 - 1, AZ2 - 1]], y: F - 1, block: "grass_block" });
// 十字石径
b.floor({ rect: [[101, AZ1 + 1], [103, AZ2 - 1]], y: F - 1, block: "stone_bricks" });
b.floor({ rect: [[AX1 + 1, 76], [AX2 - 1, 78]], y: F - 1, block: "stone_bricks" });
const arc = { y: F, height: 4, bay: 4, kind: "pointed", block: "stone_bricks", pier: "polished_andesite", above: 1 };
const a1 = b.arcade({ ...arc, from: [AX1, AZ1], to: [AX2, AZ1], out: "south" });
b.arcade({ ...arc, from: [AX1, AZ2], to: [AX2, AZ2], out: "north" });
b.arcade({ ...arc, from: [AX1, AZ1], to: [AX1, AZ2], out: "east" });
b.arcade({ ...arc, from: [AX2, AZ1], to: [AX2, AZ2], out: "west" });
const Y = a1.top + 1;                 // 单坡屋面在拱廊线上的高度
log("arcade top", a1.top);
// 拱廊下的矮槛墙压顶（拱洞间开敞）+ 拱廊线压顶线脚
b.band({ from: [AX1, AZ1], to: [AX2, AZ1], y: a1.top, out: "south", block: "stone_brick_slab", kind: "slab" });
b.band({ from: [AX1, AZ2], to: [AX2, AZ2], y: a1.top, out: "north", block: "stone_brick_slab", kind: "slab" });
b.band({ from: [AX1, AZ1], to: [AX1, AZ2], y: a1.top, out: "east", block: "stone_brick_slab", kind: "slab" });
b.band({ from: [AX2, AZ1], to: [AX2, AZ2], y: a1.top, out: "west", block: "stone_brick_slab", kind: "slab" });
// 外墙（东、南、西），每开间一扇小尖窗
const OH = Y + 1 - F + 1;
b.wall({ from: [CX1, CZ1], to: [CX1, CZ2], y: F, height: OH, block: "stone_bricks", windows: { every: 4, width: 1, height: 3, sill: 3, offset: 2 } });
b.wall({ from: [CX2, CZ1], to: [CX2, CZ2], y: F, height: OH, block: "stone_bricks", windows: { every: 4, width: 1, height: 3, sill: 3, offset: 2 } });
b.wall({ from: [CX1, CZ2], to: [CX2, CZ2], y: F, height: OH, block: "stone_bricks", windows: { every: 4, width: 1, height: 3, sill: 3, offset: 3 } });
for (const z of [71, 79, 87]) b.buttress({ at: [CX2, z], out: "east", y: F, height: OH - 2, depth: 2 });
// 单坡廊顶：高边靠外墙 / 中殿，低边朝中庭
const shed = { type: "shed", pitch: 0.5, overhang: 1, material: "deepslate_tile", y: Y };
b.roof({ ...shed, rect: [[CX1, CZ1], [AX1, CZ2]], rise: "west" });
b.roof({ ...shed, rect: [[AX2, CZ1], [CX2, CZ2]], rise: "east" });
b.roof({ ...shed, rect: [[AX1 + 1, CZ1], [AX2 - 1, AZ1]], rise: "north" });
b.roof({ ...shed, rect: [[AX1 + 1, AZ2], [AX2 - 1, CZ2]], rise: "south" });
// 中庭喷泉 + 角上花木
b.fountain({ center: GC, r: 4, sides: 8, tiers: 2, y: F - 1, block: "stone_bricks", trim: "polished_andesite" });
for (const [x, z] of [[95, 70], [109, 70], [95, 84], [109, 84]]) {
  b.set([x, F, z], "flowering_azalea_leaves"); b.set([x, F + 1, z], "azalea_leaves");
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) b.set([x + dx, F, z + dz], ["poppy", "oxeye_daisy", "cornflower", "allium"][(x + z + dx * 2 + dz) & 3]);
}
for (const [x, z] of [[98, 73], [106, 73], [98, 81], [106, 81]]) b.set([x, F, z], "rose_bush");
for (const [x, z] of [[98, 73], [106, 73], [98, 81], [106, 81]]) b.set([x, F + 1, z], "rose_bush[half=upper]");

// ---------- 中殿 ----------
b.floor({ rect: [[NX1, NZ1], [NX2, NZ2]], y: F - 1, block: "polished_andesite", pattern: "border", alt: "polished_deepslate" });
b.walls({ fp: [[NX1, NZ1], [NX2, NZ2]], y: F, height: WALL_H, block: "stone_bricks" });
b.walls({ fp: [[NX1, NZ1], [NX2, NZ2]], y: F, height: 1, block: "polished_deepslate" });   // 勒脚
// 窗下束带线
b.band({ from: [NX1, NZ1], to: [NX2, NZ1], y: F + 11, out: "north", block: "stone_brick_slab", kind: "slab" });
b.band({ from: [TX2 + 1, NZ2], to: [CX1 - 1, NZ2], y: F + 11, out: "south", block: "stone_brick_slab", kind: "slab" });
// 开间：扶壁中心 x=55,63,…,119（8 开间 × 4 m），尖拱窗在开间中
const BX = range(55, 119, 8), WX = range(59, 115, 8);
const glassAt = i => (i % 2 ? "blue_stained_glass_pane" : "light_blue_stained_glass_pane");
WX.forEach((x, i) => {
  b.window({ at: [x, F + 12, NZ1], out: "north", kind: "pointed", width: 3, height: 11, glass: glassAt(i), frame: "polished_andesite" });
  if (x > TX2 + 1) b.window({ at: [x, F + 12, NZ2], out: "south", kind: "pointed", width: 3, height: 11, glass: glassAt(i + 1), frame: "polished_andesite" });
});
for (const x of BX) {
  b.buttress({ at: [x, NZ1], out: "north", y: F, height: 20, depth: 3, width: 3, block: "stone_bricks" });
  const inCloister = x >= CX1 - 1 && x <= CX2 + 1, inTower = x <= TX2;
  if (!inCloister && !inTower) b.buttress({ at: [x, NZ2], out: "south", y: F, height: 20, depth: 3, width: 3, block: "stone_bricks" });
}
// 东端：转角扶壁 + 大尖窗（祭坛后）
for (const z of [33, 40, 54, 61]) b.buttress({ at: [NX2, z], out: "east", y: F, height: 20, depth: 3, width: 3, block: "stone_bricks" });
b.window({ at: [NX2, F + 5, CZ], out: "east", kind: "pointed", width: 7, height: 17, glass: "blue_stained_glass_pane", frame: "polished_andesite" });
// 南墙通回廊的门
b.arch({ from: [101, NZ2], to: [103, NZ2], out: "south", y: F, height: 4, kind: "pointed", fill: null, trim: "polished_andesite" });

// ---------- 西立面 ----------
b.band({ from: [NX1, NZ1], to: [NX1, 41], y: F + 8, out: "west", block: "stone_brick_slab", kind: "slab" });
b.band({ from: [NX1, 53], to: [NX1, NZ2], y: F + 8, out: "west", block: "stone_brick_slab", kind: "slab" });
for (const z of [33, 40, 54, 61]) b.buttress({ at: [NX1, z], out: "west", y: F, height: z === 40 || z === 54 ? 24 : 22, depth: 3, width: 3, block: "stone_bricks" });
// 扶壁顶小尖塔
for (const z of [40, 54]) { b.set([NX1 - 1, F + 24, z], "chiseled_stone_bricks"); b.set([NX1 - 1, F + 25, z], "stone_brick_wall"); b.set([NX1 - 1, F + 26, z], "stone_brick_wall"); b.set([NX1 - 1, F + 27, z], "lightning_rod"); }
// 门廊凸出体（x52–53）+ 三重退进的尖拱门（archivolt）
b.fill([NX1 - 2, F, 42], [NX1 - 1, F + 10, 52], "stone_bricks");
for (let k = 0; k <= 2; k++) {           // 门上山花（wimperg）
  b.fill([NX1 - 2, F + 11 + k, 42 + k], [NX1 - 1, F + 11 + k, 52 - k], "stone_bricks");
  b.set([NX1 - 2, F + 11 + k, 42 + k], "stone_brick_stairs[facing=south]");
  b.set([NX1 - 2, F + 11 + k, 52 - k], "stone_brick_stairs[facing=north]");
}
b.arch({ from: [NX1 - 2, 43], to: [NX1 - 2, 51], out: "west", y: F, height: 4, kind: "pointed", fill: null, trim: "polished_andesite" });
b.arch({ from: [NX1 - 1, 44], to: [NX1 - 1, 50], out: "west", y: F, height: 4, kind: "pointed", fill: null, trim: "polished_deepslate" });
b.arch({ from: [NX1, 45], to: [NX1, 49], out: "west", y: F, height: 4, kind: "pointed", fill: null });
// 门楣：上部实心鼓膜，下部 5 格高的门洞，深色木门扇敞开
for (let y = F + 5; y <= F + 8; y++) for (let z = 45; z <= 49; z++) if (b.isEmpty([NX1, y, z])) b.set([NX1, y, z], "polished_deepslate");
b.set([NX1, F + 6, CZ], "chiseled_polished_blackstone");
for (let y = F; y < F + 5; y++) { b.set([NX1 + 1, y, 45], "dark_oak_planks"); b.set([NX1 + 1, y, 49], "dark_oak_planks"); }
// 侧窗 + 玫瑰窗
for (const z of [36, 58]) b.window({ at: [NX1, F + 9, z], out: "west", kind: "pointed", width: 3, height: 9, glass: "light_blue_stained_glass_pane", frame: "polished_andesite" });
b.window({ at: [NX1, F + 14, CZ], out: "west", kind: "rose", width: 9, glass: "red_stained_glass_pane", frame: "polished_andesite" });

// ---------- 屋顶（陡双坡，深板岩瓦，石砌山墙） ----------
b.corbels({ rect: [[NX1, NZ1], [NX2, NZ2]], y: WTOP - 2, block: "stone_brick_stairs", depth: 1, every: 2 });
const roof = b.roof({ rect: [[NX1, NZ1], [NX2, NZ2]], y: WTOP + 1, type: "gable", ridge: "x", overhang: 1, material: "deepslate_tile", gableBlock: "stone_bricks" });
log("nave roof peak", roof.peakY);
// 山墙顶十字
b.set([NX1 - 1, roof.peakY + 1, CZ], "stone_brick_wall"); b.set([NX1 - 1, roof.peakY + 2, CZ], "stone_brick_wall");
b.set([NX1 - 1, roof.peakY + 2, CZ - 1], "stone_brick_wall"); b.set([NX1 - 1, roof.peakY + 2, CZ + 1], "stone_brick_wall"); b.set([NX1 - 1, roof.peakY + 3, CZ], "stone_brick_wall");

// ---------- 钟楼（西南角，方塔 + 雉堞 + 八角石板尖顶） ----------
b.tower({ fp: [[TX1, TZ1], [TX2, TZ2]], y: F, height: TOP - F + 1, block: "stone_bricks", roof: "none", windows: true });
b.walls({ fp: [[TX1, TZ1], [TX2, TZ2]], y: F, height: 1, block: "polished_deepslate" });
b.arch({ from: [TX1, 68], to: [TX1, 69], out: "west", y: F, height: 5, kind: "pointed", fill: null, trim: "polished_andesite" });
for (const [at, out] of [[[TX1, 64], "west"], [[TX1, 73], "west"], [[51, TZ2], "south"], [[60, TZ2], "south"], [[TX2, 73], "east"]])
  b.buttress({ at, out, y: F, height: 30, depth: 2, width: 1, block: "stone_bricks" });
// 钟室：去掉上两层楼板，四面双联尖拱开口，梁上挂钟
b.fill([TX1 + 1, F + 34, TZ1 + 1], [TX2 - 1, F + 39, TZ2 - 1], null);
const BEL = F + 31;
b.arch({ from: [54, TZ1], to: [57, TZ1], out: "north", y: BEL, height: 9, kind: "pointed", fill: null, trim: "polished_andesite" });
b.arch({ from: [54, TZ2], to: [57, TZ2], out: "south", y: BEL, height: 9, kind: "pointed", fill: null, trim: "polished_andesite" });
b.arch({ from: [TX1, 67], to: [TX1, 70], out: "west", y: BEL, height: 9, kind: "pointed", fill: null, trim: "polished_andesite" });
b.arch({ from: [TX2, 67], to: [TX2, 70], out: "east", y: BEL, height: 9, kind: "pointed", fill: null, trim: "polished_andesite" });
b.line([TX1 + 1, F + 40, 68], [TX2 - 1, F + 40, 68], "dark_oak_log");
b.set([55, F + 39, 68], "bell[attachment=ceiling,facing=north]");
// 塔顶：挑檐托架 + 外挑一圈 + 雉堞 + 屋顶平台
b.corbels({ rect: [[TX1, TZ1], [TX2, TZ2]], y: TOP - 1, block: "stone_brick_stairs", depth: 1 });
b.fill([TX1 - 1, TOP, TZ1 - 1], [TX2 + 1, TOP, TZ2 + 1], "stone_bricks");
b.battlements({ fp: [[TX1 - 1, TZ1 - 1], [TX2 + 1, TZ2 + 1]], y: TOP + 1, block: "stone_bricks" });
// 八角尖顶（约 15 m）
const SC = [(TX1 + TX2) / 2, (TZ1 + TZ2) / 2], SH = 30, SR = 5.2;
for (let k = 0; k < SH; k++) {
  const r = SR * (1 - k / SH);
  const cs = r < 1 ? [[55, 68], [56, 68], [55, 69], [56, 69]] : b.footprint(b.regular(SC, r, 8, 22.5)).ring;
  for (const [x, z] of cs) b.set([x, TOP + 1 + k, z], "deepslate_tiles");
}
b.set([55, TOP + 1 + SH, 68], "lightning_rod");
// 尖顶四角小尖塔
for (const [x, z] of [[TX1 - 1, TZ1 - 1], [TX2 + 1, TZ1 - 1], [TX1 - 1, TZ2 + 1], [TX2 + 1, TZ2 + 1]]) {
  b.set([x, TOP + 1, z], "stone_bricks"); b.set([x, TOP + 2, z], "stone_bricks"); b.set([x, TOP + 3, z], "stone_brick_wall"); b.set([x, TOP + 4, z], "lightning_rod");
}

// ---------- 室内 ----------
b.floorplan({ rect: [[NX1, NZ1], [NX2, NZ2]], y: F, height: WALL_H - 2, rooms: [{ name: "中殿", use: "chapel", rect: [[NX1, NZ1], [NX2, NZ2]], back: "east" }] });

// ---------- 风化与场地收尾 ----------
b.weather({ from: [40, 80, 24], to: [127, 190, 98], replace: { stone_bricks: { mossy_stone_bricks: 0.1, cracked_stone_bricks: 0.05 } }, low: 6 });
b.groundCover({ rect: [[30, 20], [127, 110]], density: 0.15 });
