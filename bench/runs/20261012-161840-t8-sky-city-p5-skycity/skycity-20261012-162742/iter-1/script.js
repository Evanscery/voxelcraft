// 天穹城邦「云港号」：双舷外挂气囊托起的空中城邦（1 格 = 1 m，船首朝东 +x）
const DECK = 100, W = DECK + 1;
const R = (x1, z1, x2, z2) => [[x1, z1], [x2, z2]];
const N = (x1, x2) => R(x1, -40, x2, -3), S = (x1, x2) => R(x1, 3, x2, 40);
const TIMBER = "stripped_dark_oak_log";
b.style("steampunk");

// ── 可复用构件 ──
const COLORS = ["red", "yellow", "blue", "green", "orange", "cyan", "purple"];
const shop = b.prefab("shop", (b, v) => {
  const ht = v.pick([7, 8]), wall = v.pick(["white_terracotta", "smooth_sandstone", "bricks", "light_gray_terracotta", "mud_bricks"]);
  const col = v.pick(COLORS), mat = v.pick(["spruce", "dark_oak", "deepslate_tile", "mud_brick"]);
  b.room({ rect:[[-3, -6], [3, 0]], y:0, height:ht, wall, floor:"spruce_planks", doors:[{ side:"south", at:0 }] });
  for (const x of [-3, 3]) for (const z of [-6, 0]) b.fill([x, 0, z], [x, ht - 1, z], "stripped_spruce_log");
  b.beam([-3, 3, 0], [3, 3, 0], "stripped_spruce_log");
  for (const x of [-2, 2]) b.fill([x, 1, 0], [x, 2, 0], "glass_pane");
  for (const x of [-2, 0, 2]) b.fill([x, 5, 0], [x, 6, 0], "glass_pane");
  for (const x of [-3, 3]) { b.fill([x, 1, -3], [x, 2, -3], "glass_pane"); b.fill([x, 5, -3], [x, 6, -3], "glass_pane"); }
  b.fill([-2, 4, -5], [2, 4, -1], "spruce_planks");
  for (let x = -3; x <= 3; x++) for (const z of [1, 2]) b.set([x, 3, z], (x & 1) ? `${col}_wool` : "white_wool");
  for (const x of [-3, 3]) b.fill([x, 0, 2], [x, 2, 2], "spruce_fence");
  b.set([-2, 0, 1], "barrel"); b.set([2, 0, 1], v.pick(["melon", "pumpkin", "hay_block", "barrel"])); b.set([-2, 1, 1], "lantern");
  b.set([0, 2, 2], "lantern[hanging=true]");
  b.roof({ rect:[[-3, -6], [3, 0]], y:ht, type:"gable", ridge:v.pick(["x", "z"]), overhang:1, material:mat });
  b.furnish({ rect:[[-2, -5], [2, -1]], y:0, use:"shop", height:4 });
  if (v.rand() < 0.4) b.chimney({ at:[2, -5], y:ht, top:ht + 6, block:"bricks" });
});
const lamp = b.prefab("lamp", (b) => {
  b.set([0, 0, 0], "polished_blackstone"); b.fill([0, 1, 0], [0, 2, 0], "dark_oak_fence"); b.set([0, 3, 0], "lantern");
});
const mkTree = (name, log, leaf, planter) => b.prefab(name, (b, v) => {
  const ht = v.int(3, 5), y0 = planter ? 1 : 0;
  if (planter) { b.fill([-1, 0, -1], [1, 0, 1], "stone_bricks"); b.set([0, 0, 0], "moss_block"); }
  b.fill([0, y0, 0], [0, y0 + ht, 0], log);
  b.ellipsoid({ center:[0, y0 + ht + 1, 0], radii:[3, 2, 3], block:leaf });
});
const sakura = mkTree("sakura", "cherry_log", "cherry_leaves", false);
const plazaTree = mkTree("plaza_tree", "oak_log", "flowering_azalea_leaves", true);
const toro = b.prefab("toro", (b) => {
  b.set([0, 0, 0], "polished_andesite"); b.set([0, 1, 0], "stone_brick_wall"); b.set([0, 2, 0], "lantern"); b.set([0, 3, 0], "smooth_stone_slab");
});

b.craft({ kind:"airship", gas:"arcane", name:"云港号" }, () => {

// ── 船身：3 层舱 ──
const h = b.hull({ at:[0, 0], deck:DECK, facing:"east", length:176, beam:44, depth:20, levels:3, levelHeight:5,
  bow:"pointed", block:"dark_oak_planks", deckBlock:"spruce_planks", floorBlock:"spruce_planks",
  wale:"waxed_cut_copper", portholes:{ every:4, block:"glass" } });
const [LA, LB, LC] = [...h.levels].sort((a, c) => c.y - a.y);
const hw = (x, y = DECK) => Math.floor((h.width(x, y) - 1) / 2);
log("levels", [LA, LB, LC].map(l => [l.y, l.floor, l.height]), "s", h.sMin, h.sMax, "at", h.at(10, 5, DECK));
log("hw@deck", [-86, -80, -60, -30, 0, 30, 50, 60, 70, 75, 80].map(x => [x, hw(x)]));

// ── 双舷气囊 + 桁架 ──
const EX = 0, EY = 118, EZ = 52, ER = 20, EL = 190;
const envs = [-1, 1].map(sd => b.envelope({ center:[EX, EY, sd * EZ], length:EL, radius:ER, facing:"east",
  block:"white_wool", alt:"brown_wool", gores:12, ribs:{ every:12, block:TIMBER }, fins:{ size:18, count:4 } }));
const envIn = (env, x, y) => {      // 站位 x、高 y 处气囊内侧表面的 |z|
  const r = EY - env.bottomAt(x - EX);
  return EZ - Math.floor(Math.sqrt(Math.max(0, r * r - (EY - y) ** 2)));
};
[-1, 1].forEach((sd, k) => {
  const env = envs[k];
  for (const s of [-66, -36, -6, 24, 54]) {
    const zp = sd * (hw(s) + 1), yl = DECK + 6;
    b.beam([s, DECK, sd * hw(s)], [s, DECK, zp], TIMBER);
    b.beam([s, DECK, zp], [s, EY + 4, zp], TIMBER);                                   // 立柱
    b.beam([s, EY, zp], [s, EY, sd * (envIn(env, s, EY) + 2)], TIMBER);                // 上弦插进气囊腹肋
    b.beam([s, yl, zp], [s, yl, sd * (envIn(env, s, yl) + 2)], TIMBER);                // 下弦
    b.rope({ from:[s, EY + 4, zp], to:[s, EY + 12, sd * (envIn(env, s, EY + 12) + 2)] });
    b.rope({ from:[s, EY - 1, zp], to:[s, yl + 1, sd * (envIn(env, s, yl) + 1)] });
    b.beam([s, EY + 1, zp], [s, EY + 1, zp], "waxed_copper_bulb[lit=true]");
  }
});

// ── 动力：魔导核心（浮升）+ 4 台蒸汽机 → 传动轴 → 推进器 ──
b.engine({ at:[-40, LB.y, 0], facing:"east", kind:"arcane", name:"魔导核心" });
let sx = h.sMin; while (hw(sx, LB.y + 1) < 12 && sx < 0) sx++;
for (const sd of [-1, 1]) {                                                          // 尾部推进器
  const e = b.engine({ at:[sx + 7, LB.y, sd * 8], facing:"west", kind:"steam", name:"尾机" });
  const [, oy, oz] = e.output;
  b.shaft({ path:[e.output, [sx - 2, oy, oz]] });
  b.propeller({ at:[sx - 3, oy, oz], facing:"east", r:5 });
  b.fill([sx + 14, LB.y, sd * 12], [sx + 15, LB.y + 1, sd * 13], "coal_block");
}
const yP = LB.y + 1;
for (const sd of [-1, 1]) {                                                          // 两舷外伸机舱
  const hwp = hw(-26, yP - 1), zc = sd * (hwp + 6);
  b.fill([-31, yP - 1, sd * hwp], [-20, yP - 1, sd * (hwp + 10)], "spruce_planks");
  b.railing({ path:[[-31, sd * (hwp + 10)], [-20, sd * (hwp + 10)]], y:yP });
  for (const x of [-30, -21]) b.rope({ from:[x, DECK, sd * (hw(x) + 1)], to:[x, yP, sd * (hwp + 9)] });
  const e = b.engine({ at:[-24, yP, zc], facing:"west", kind:"steam", name:"舷机" });
  const [ox, oy, oz] = e.output, px = Math.min(ox - 3, -34);
  b.shaft({ path:[e.output, [px + 1, oy, oz]] });
  b.propeller({ at:[px, oy, oz], facing:"east", r:5 });
  b.fill([-21, yP, sd * (hwp + 2)], [-20, yP, sd * (hwp + 3)], "coal_block");
}

// ── 楼梯：甲板 ↔ 上层 ↔ 中层 ↔ 底层 ──
b.stairwell({ from:[-18, LA.y, -2], dir:"east", to:W });
b.stairwell({ from:[20, LB.y, -2], dir:"east", to:LA.y });
b.stairwell({ from:[40, LC.y, -2], dir:"east", to:LB.y });

// ── 舱室 ──
b.floorplan({ clip:LA.cells, y:LA.y, height:LA.height, rooms:[
  { name:"上层主廊", use:"corridor", rect:R(-100, -3, 100, 3) },
  { name:"厨房", use:"kitchen", rect:N(-100, -55), back:"north" },
  { name:"餐厅", use:"dining", rect:N(-55, -20), back:"north" },
  { name:"北船员舱", use:"bunks", rect:N(-20, 20), back:"north" },
  { name:"图书馆", use:"library", rect:N(20, 50), back:"north" },
  { name:"舰长室", use:"cabin", rect:N(50, 100), back:"north" },
  { name:"云端酒馆", use:"tavern", rect:S(-100, -40), back:"south" },
  { name:"南船员舱", use:"bunks", rect:S(-40, 5), back:"south" },
  { name:"海图室", use:"study", rect:S(5, 50), back:"south" },
  { name:"前观景廊", use:"observation", rect:S(50, 100), back:"west" },
]});
b.floorplan({ clip:LB.cells, y:LB.y, height:LB.height, rooms:[
  { name:"中层走廊", use:"corridor", rect:R(-20, -3, 100, 3) },
  { name:"轮机舱", use:"engine", rect:R(-100, -40, -60, 40), back:"west" },
  { name:"魔导核心舱", use:"arcane", rect:R(-60, -40, -20, 40), back:"north" },
  { name:"机械工坊", use:"workshop", rect:N(-20, 30), back:"north" },
  { name:"补给库", use:"storage", rect:N(30, 100), back:"north" },
  { name:"锻造间", use:"smithy", rect:S(-20, 30), back:"south" },
  { name:"军械库", use:"storage", rect:S(30, 100), back:"south" },
]});
b.floorplan({ clip:LC.cells, y:LC.y, height:LC.height, rooms:[
  { name:"压舱货舱", use:"storage", rect:R(-100, -40, 0, 40), back:"west" },
  { name:"主货舱", use:"cargo", rect:R(0, -40, 100, 40), back:"east" },
]});

// ── 船尾：蒸汽工业区（轮机舱正上方）──
const IX0 = h.sMin + 3;
b.room({ rect:R(IX0, -16, -64, -4), y:W, height:9, wall:"bricks", doors:[{ side:"south", at:-74 }],
  windows:{ every:4, width:2, height:3, sill:2 } });
b.roof({ rect:R(IX0, -16, -64, -4), y:W + 9, type:"gable", ridge:"x", overhang:1 });
b.furnish({ rect:R(IX0 + 1, -15, -65, -5), y:W, use:"workshop", height:8 });
for (const x of [-82, -76, -70]) b.chimney({ at:[x, -11], y:W + 9, top:W + 28, block:"bricks", size:2 });
b.cylinder({ base:[IX0 + 1, W + 3, 10], radius:3, height:16, block:"waxed_copper_block", axis:"x", hollow:true });
for (const x of range(IX0 + 2, IX0 + 15, 4)) b.cylinder({ base:[x, W + 3, 10], radius:3, height:1, block:"polished_blackstone", axis:"x", hollow:true });
for (const x of [IX0 + 3, IX0 + 13]) b.fill([x, W, 8], [x, W, 12], "polished_blackstone");
b.chimney({ at:[-72, 10], y:W + 6, top:W + 18, block:"waxed_copper_block" });
b.pipe({ path:[[-78, W + 7, 10], [-78, W + 11, 10], [-78, W + 11, -3]], block:"waxed_copper_block", carries:false });
b.pipe({ path:[[-68, W + 4, 7], [-68, W + 4, 1], [-68, W, 1]], carries:false });
b.gear({ at:[IX0 + 17, W + 3, 10], axis:"x", r:3 });
b.gear({ at:[-63, W + 5, -10], axis:"x", r:4 });
b.gear({ at:[-63, W + 4, -14], axis:"x", r:2, block:"iron_block" });

// ── 市集街 + 街心喷泉广场 + 礼拜堂前广场 ──
b.floor({ rect:R(-62, -7, 6, 7), y:DECK, block:"polished_andesite", pattern:"border", alt:"stone_bricks" });
b.floor({ fp:b.circle([-31, 0], 12), y:DECK, block:"smooth_stone", pattern:"checker", alt:"polished_andesite" });
b.floor({ rect:R(-9, -15, 7, 15), y:DECK, block:"polished_andesite", pattern:"checker", alt:"smooth_stone" });
b.fountain({ center:[-31, 0], r:5, sides:8, tiers:2 });
const spots = b.layout({ path:{ points:[[-58, 0], [-4, 0]], every:9, offset:9 }, y:W })
  .filter(p => Math.abs(p.x + 31) > 5 && p.x < -6);
shop.placeAll(spots);
lamp.placeAll(b.layout({ path:{ points:[[-54, 0], [-8, 0]], every:9, offset:6 }, y:W }));
plazaTree.placeAll([[-38, -9], [-24, -9], [-38, 9], [-24, 9]].map(([x, z]) => ({ at:[x, W, z] })));
lamp.placeAll([[-8, -12], [6, -12], [-8, 12], [6, 12]].map(([x, z]) => ({ at:[x, W, z] })));

// ── 哥特礼拜堂 + 八角钟楼 ──
b.style("gothic");
const C0 = 8, C1 = 38, CW = 8, cfp = R(C0, -CW, C1, CW);
b.fill([C0 - 1, W, -CW - 3], [C1, W, CW + 3], "stone_bricks");                      // 台基
b.stairs({ from:[C0 - 2, W, -3], dir:"east", steps:1, width:7, block:"stone_brick_stairs" });
b.walls({ fp:cfp, y:W + 1, height:15, block:"stone_bricks" });
b.portal({ from:[C0, -1], to:[C0, 1], out:"west", y:W + 1, height:6, kind:"pointed", orders:2 });
b.window({ at:[C0, W + 10, 0], out:"west", kind:"rose", width:5 });
b.window({ at:[C1, W + 9, 0], out:"east", kind:"pointed", width:3, height:5 });
for (const x of [12, 18, 24, 30, 35]) for (const [z, o] of [[-CW, "north"], [CW, "south"]])
  b.window({ at:[x, W + 4, z], out:o, kind:"pointed", width:3, height:7 });
for (const x of [C0, 15, 21, 27, 33, C1]) for (const [z, o] of [[-CW - 1, "north"], [CW + 1, "south"]])
  b.buttress({ at:[x, z], out:o, y:W + 1, height:13 });
b.roof({ rect:cfp, y:W + 16, type:"gable", ridge:"x", overhang:1, material:"deepslate_tile" });
b.weather({ from:[C0 - 3, W, -CW - 4], to:[C1 + 1, W + 30, CW + 4], replace:{ stone_bricks:{ mossy_stone_bricks:.08, cracked_stone_bricks:.06 } } });
b.floorplan({ rect:cfp, y:W + 1, height:14, rooms:[{ name:"天空礼拜堂", use:"chapel", rect:cfp, back:"east" }] });
const tfp = b.regular([44, 0], 5, 8);
const tEdge = b.footprint(tfp).edges.findIndex(e => e.out === "east");
b.tower({ fp:tfp, y:W, height:24, roof:"cone", windows:true, door:{ edge:tEdge }, balcony:{ y:W + 18 } });

// ── 东亚园林（月洞门、湖心亭、拱桥、樱花、石灯笼、竹）──
let HX1 = h.sMax; while (hw(HX1) < 8) HX1--; HX1 -= 1;
const HX0 = HX1 - 12, G0 = 51, G1 = HX0 - 2, gx = Math.round((G0 + G1) / 2);
b.style("chinese");
for (let x = G0; x <= G1; x++) b.fill([x, DECK, -hw(x) + 1], [x, DECK, hw(x) - 1], "grass_block");
const ghw = Math.min(hw(G0), hw(G1)) - 1;
const rx = Math.max(4, Math.floor((G1 - G0) / 2) - 3), rz = Math.min(ghw - 4, 8);
const ell = []; for (let a = 0; a < 360; a += 22.5) ell.push([gx + rx * Math.cos(a * Math.PI / 180), rz * Math.sin(a * Math.PI / 180)]);
b.pool({ fp:{ poly:ell }, y:W, depth:1, rim:"smooth_stone_slab" });
const hex = b.regular([gx, 0], 3, 6);
b.floor({ fp:hex, y:W, block:"smooth_stone" });
b.ringPillars({ fp:hex, top:W + 4, bottom:W + 1 });
b.roof({ footprint:hex, y:W + 5, type:"pyramid", overhang:2, finial:["gold_block", "lightning_rod"] });
b.bridge({ from:[gx - 1, rz + 2], to:[gx - 1, 3], y:W, width:3 });
b.wall({ from:[G0, -hw(G0) + 1], to:[G0, hw(G0) - 1], y:W, height:4, block:"white_terracotta" });
b.fill([G0, W + 4, -hw(G0) + 1], [G0, W + 4, hw(G0) - 1], "deepslate_tile_slab");
b.arch({ from:[G0, -2], to:[G0, 2], out:"west", y:W, height:4, kind:"round", fill:null });
sakura.placeAll([[G0 + 3, -ghw + 2], [G0 + 3, ghw - 2], [G1 - 2, -ghw + 3], [G1 - 2, ghw - 3]].map(([x, z]) => ({ at:[x, W, z] })));
toro.placeAll([[gx - rx - 1, -2], [gx - rx - 1, 2], [gx + 2, rz + 2], [gx + rx + 1, 0]].map(([x, z]) => ({ at:[x, W, z] })));
for (const [x, z] of [[G0 + 2, -4], [G0 + 2, 5], [G1, -1]]) for (let i = 0; i < 3; i++) b.fill([x + (i % 2), W, z + i], [x + (i % 2), W + 4 + i, z + i], "bamboo");
for (let x = G0 + 1; x <= G1; x++) for (let z = -ghw; z <= ghw; z++)
  if (b.isEmpty([x, W, z]) && b.get([x, DECK, z]) === "grass_block" && rand(x, 7, z) < .15)
    b.set([x, W, z], ["short_grass", "pink_tulip", "fern", "allium", "short_grass"][Math.floor(rand(z, 3, x) * 5)]);

// ── 船首舰桥塔：下层领航室，上层三面大窗的舰桥 ──
b.style("steampunk");
const BRr = R(HX0, -6, HX1, 6);
b.room({ rect:BRr, y:W, height:5, wall:"spruce_planks", frame:{ block:TIMBER, every:4 }, windows:{ every:3, width:1, height:2, sill:1 }, doors:[{ side:"west", at:0 }] });
b.room({ rect:BRr, y:W + 6, height:5, wall:"dark_oak_planks", floor:"spruce_planks", frame:{ block:TIMBER, every:4 } });
b.fill([HX1, W + 7, -5], [HX1, W + 9, 5], "glass_pane");
for (const z of [-6, 6]) b.fill([HX0 + 5, W + 7, z], [HX1 - 1, W + 9, z], "glass_pane");
b.roof({ rect:BRr, y:W + 11, type:"hip", overhang:1 });
b.stairwell({ from:[HX0 + 2, W, -5], dir:"east", to:W + 6 });
b.floorplan({ rect:BRr, y:W, height:5, rooms:[{ name:"领航室", use:"study", rect:BRr, back:"east" }] });
b.floorplan({ rect:BRr, y:W + 6, height:5, rooms:[{ name:"舰桥", use:"helm", rect:BRr, back:"west" }] });

focal("礼拜堂正立面与前广场", { at:[0, W + 10, 0], r:18 });
focal("湖心亭园林", { at:[gx, W + 3, 0], r:12 });
focal("蒸汽工业区", { at:[-74, W + 8, 0], r:14 });
});
