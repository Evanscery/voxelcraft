// ===== 空中城邦「云海方舟」：船首朝东(+x)，甲板 y=100 =====
const deck = 100;
const AW = ["red", "yellow", "blue", "green", "orange", "cyan", "purple", "lime"];

b.craft({ kind:"airship", gas:"arcane", name:"云海方舟" }, () => {

// ---------- 船身：3 层舱 ----------
b.style("steampunk");
const h = b.hull({ at:[0,0], deck, facing:"east", length:180, beam:56, depth:16, levels:3, levelHeight:4, bow:"pointed", portholes:{ every:4 } });
const hw = s => Math.floor(h.width(s, deck));   // width() 返回半宽
log("hw", JSON.stringify([-88,-76,-60,-54,-30,0,14,20,30,40,54,64,72,80].map(s => [s, hw(s)])));
log("levels", JSON.stringify(h.levels.map(L => ({ y:L.y, floor:L.floor, height:L.height, n:L.cells.length }))), "s", h.sMin, h.sMax);
const Ls = [...h.levels].sort((a, c) => c.y - a.y);
const [L0, L1, L2] = Ls;

// ---------- 可复用构件 ----------
b.style("medieval");
const shop = b.prefab("shop", (b, v) => {
  const r = [[-3,-7],[3,0]], hg = v.pick([6, 7]);
  b.room({ rect:r, y:0, height:hg, wall:v.pick(["white_terracotta", "white_terracotta", "smooth_sandstone"]), floor:"spruce_planks",
    frame:{ block:"dark_oak_log", every:3 }, windows:{ every:3, width:1, height:2, sill:1 }, doors:[{ side:"south", at:0 }] });
  b.roof({ rect:r, y:hg, type:"gable", ridge:"z", overhang:1, material:v.pick(["spruce", "dark_oak", "deepslate_tile", "mud_brick"]) });
  const c = v.pick(AW);
  for (const x of range(-3, 3)) b.set([x, 3, 1], (x & 1) ? "white_wool" : c + "_wool");
  for (const x of [-3, 3]) b.fill([x, 0, 1], [x, 2, 1], "dark_oak_fence");
  b.set([-2, 0, 1], "barrel"); b.set([2, 0, 1], "barrel");
  b.set([-2, 1, 1], v.pick(["melon", "pumpkin", "hay_block", "bookshelf"]));
  b.set([2, 1, 1], v.pick(["flower_pot", "lantern", "cake"]));
  b.furnish({ rect:[[-2,-6],[2,-1]], y:0, use:"shop", back:"north", height:hg - 1 });
  b.adorn({ rect:r, y0:0, y1:hg - 1, items:["window_boxes", "shutters", "lamps"] });
  if (v.rand() < 0.5) b.chimney({ at:[2,-6], y:hg, top:hg + 5 });
});
const house = b.prefab("house", (b, v) => {
  const r = [[-4,-8],[4,0]], up = [[-4,-8],[4,1]], h2 = v.int(4, 5);
  b.room({ rect:r, y:0, height:5, wall:v.pick(["cobblestone", "stone_bricks", "bricks"]), floor:"spruce_planks",
    windows:{ every:3, width:1, height:2, sill:1 }, doors:[{ side:"south", at:0 }] });
  b.room({ rect:up, y:6, height:h2, wall:v.pick(["white_terracotta", "white_terracotta", "smooth_sandstone"]), floor:"spruce_planks",
    frame:{ block:"dark_oak_log", every:2 }, windows:{ every:4, width:2, height:2, sill:1 } });
  b.roof({ rect:up, y:6 + h2, type:"gable", ridge:"x", overhang:1, material:v.pick(["spruce", "dark_oak", "deepslate_tile"]) });
  if (v.rand() < 0.6) b.chimney({ at:[3,-6], y:6 + h2, top:12 + h2 });
  b.furnish({ rect:[[-3,-7],[3,-1]], y:0, use:"living", back:"north", height:5 });
  b.adorn({ rect:r, y0:0, y1:5 + h2, items:["window_boxes", "shutters", "lamps", "ivy"] });
});
const stall = b.prefab("stall", (b, v) => {
  const c = v.pick(AW);
  for (const [x, z] of [[-1,-1],[1,-1],[-1,1],[1,1]]) b.fill([x,0,z], [x,2,z], "spruce_fence");
  b.fill([-1,3,-1], [1,3,1], c + "_wool"); b.set([0,3,0], "white_wool");
  b.set([0,0,-1], "barrel"); b.set([0,1,-1], v.pick(["melon", "pumpkin", "hay_block"]));
  b.set([-1,0,0], "composter"); b.set([1,0,0], "barrel");
});
const lamp = b.prefab("lamp", (b) => {
  b.set([0,0,0], "polished_blackstone_wall"); b.fill([0,1,0], [0,3,0], "dark_oak_fence"); b.set([0,4,0], "lantern");
});
const toro = b.prefab("toro", (b) => {
  b.set([0,0,0], "stone_brick_wall"); b.set([0,1,0], "lantern"); b.set([0,2,0], "stone_brick_slab");
});

// ---------- 市集主街 + 喷泉广场（中轴） ----------
b.floor({ rect:[[-59,-3],[18,3]], y:deck, block:"stone_bricks", pattern:"border", alt:"polished_andesite" });
b.floor({ rect:[[-31,-11],[-11,11]], y:deck, block:"polished_andesite", pattern:"checker", alt:"stone_bricks" });
b.fountain({ center:[-21,0], r:4, sides:8, tiers:2, y:deck + 1 });
stall.placeAll(b.layout({ ring:{ center:[-21,0], r:8, count:6, inward:true }, y:deck + 1 }));
const XS = [-55, -45, -36, -6, 4, 14];
const row = b.variants([shop, house], { weights:[1, 1] });
row.placeAll(XS.map(x => ({ x, y:deck + 1, z:-4, facing:"south" })).concat(XS.map(x => ({ x, y:deck + 1, z:4, facing:"north" }))));
house.placeAll(XS.filter(x => x > -50 && hw(x - 5) >= 25 && hw(x + 5) >= 25).map(x => ({ x, y:deck + 1, z:20, facing:"south" })));
const lamps = [];
for (const x of [-50, -41, -1, 17]) for (const z of [-3, 3]) lamps.push({ x, y:deck + 1, z, facing:"south" });
for (const x of [-31, -11]) for (const z of [-11, 11]) lamps.push({ x, y:deck + 1, z, facing:"south" });
for (const z of [-10, 11]) lamps.push({ x:19, y:deck + 1, z, facing:"south" });
lamp.placeAll(lamps);

// ---------- 礼拜堂前广场 + 哥特礼拜堂 + 钟楼 ----------
b.style("gothic");
b.floor({ rect:[[19,-11],[25,12]], y:deck, block:"smooth_stone", pattern:"border", alt:"polished_andesite" });
for (const z of [-6, 6]) { b.set([22, deck + 1, z], "moss_block"); b.set([22, deck + 2, z], "flowering_azalea"); }
const C = [[26,-9],[54,9]];
b.floor({ rect:C, y:deck, block:"polished_deepslate", pattern:"checker", alt:"smooth_stone" });
b.walls({ fp:C, y:deck + 1, height:15, block:"stone_bricks" });
b.portal({ from:[26,-1], to:[26,1], out:"west", y:deck + 1, height:6, orders:3 });
b.window({ at:[26, deck + 9, 0], out:"west", kind:"rose", width:7 });
for (const x of [31, 36, 41, 46, 51]) for (const [z, o] of [[-9, "north"], [9, "south"]]) b.window({ at:[x, deck + 4, z], out:o, kind:"pointed", width:3, height:7 });
for (const x of [28, 33, 38, 43, 48, 53]) for (const [z, o] of [[-10, "north"], [10, "south"]]) b.buttress({ at:[x, z], out:o, y:deck + 1, height:13 });
b.window({ at:[54, deck + 5, 0], out:"east", kind:"pointed", width:5, height:8 });
const cr = b.roof({ rect:C, y:deck + 16, type:"gable", ridge:"x", overhang:1 });
b.weather({ from:[22, deck + 1, -14], to:[56, deck + 16, 14], replace:{ stone_bricks:{ mossy_stone_bricks:.08, cracked_stone_bricks:.06 } }, low:3 });
b.floorplan({ rect:C, y:deck + 1, height:15, rooms:[{ name:"礼拜堂中殿", use:"chapel", rect:C, back:"east" }] });
const tfp = b.regular([21,-17], 5, 8);
let ds = b.footprint(tfp).edges.findIndex(e => e.out === "south"); if (ds < 0) ds = 0;
const tw = b.tower({ fp:tfp, y:deck + 1, height:22, block:"stone_bricks", roof:"cone", windows:true, door:{ edge:ds }, balcony:{ y:deck + 16 } });

// ---------- 东亚园林（主街北侧） ----------
b.style("japanese");
const GR = [[-54,-25],[4,-13]];
b.terrain({ rect:GR, height:deck + 2, bottom:deck + 1, surface:"grass_block" });
b.railing({ path:[[-17,-13],[-54,-13],[-54,-25],[4,-25],[4,-13],[-12,-13]], y:deck + 3, style:"parapet", block:"mossy_stone_bricks", cap:"stone_brick_slab" });
for (const x of range(-16, -13)) b.set([x, deck + 1, -12], "stone_brick_stairs", { facing:"north" });
for (const x of [-17, -12]) b.fill([x, deck + 1, -12], [x, deck + 6, -12], "red_terracotta");
b.fill([-18, deck + 5, -12], [-11, deck + 5, -12], "red_terracotta");
b.fill([-19, deck + 7, -12], [-10, deck + 7, -12], "blackstone");
b.pool({ fp:{ poly:[[-42,-23],[-31,-23],[-28,-19],[-31,-15],[-40,-15],[-43,-19]] }, y:deck + 2, depth:1, natural:true });
b.bridge({ from:[-36,-24], to:[-36,-14], y:deck + 3, width:2 });
b.hall({ rect:[[-53,-23],[-45,-15]], y:deck + 4, height:5, front:"east", veranda:1, accent:"red_terracotta" });
// 池畔方亭：朱柱 + 入母屋顶、翼角起翘
const PV = [[-26,-23],[-18,-15]];
b.foundation({ rect:PV, top:deck + 3, block:"stone_bricks" });
b.floor({ rect:[[-25,-22],[-19,-16]], y:deck + 3, block:"spruce_planks", pattern:"stripes-x", alt:"stripped_spruce_log" });
const pvp = b.pillarGrid({ xs:[-26, -22, -18], zs:[-23, -19, -15], top:deck + 7, bottom:deck + 4, block:"red_terracotta", skip:[[-22,-19]] });
b.tieBeams({ pillars:pvp, levels:[deck + 7], block:"stripped_spruce_log" });
b.railing({ path:[[-26,-15],[-26,-23],[-18,-23],[-18,-15]], y:deck + 4, style:"balustrade", every:4 });
b.roof({ rect:PV, y:deck + 8, type:"irimoya", style:"japanese", overhang:3, cornerLift:2, material:"hiwada", fascia:"stripped_spruce_log", rafters:true });
toro.placeAll([[-17,-14],[-11,-15],[-29,-14],[-44,-14]].map(([x, z]) => ({ x, y:deck + 3, z, facing:"south" })));
for (const [x, z] of [[-30,-22],[-29,-21],[-43,-22],[-6,-15],[-5,-15],[2,-23]]) b.set([x, deck + 3, z], (x & 1) ? "mossy_cobblestone" : "andesite");
for (const [x, z, kind] of [[-9,-20,"cherry"], [-1,-18,"maple"], [-12,-23,"pine"]]) b.tree({ at:[x, z], kind, height:7, radius:3 });
b.groundCover({ rect:GR, density:0.2, kinds:{ short_grass:6, fern:3, azure_bluet:1, lily_of_the_valley:1 } });

// ---------- 蒸汽朋克工业区（船尾，下方是核心舱/轮机舱） ----------
b.style("steampunk");
// 铺装：黑石砖 + 铜格栅带
b.floor({ rect:[[-86,-20],[-60,20]], y:deck, block:(x, y, z) => !b.get([x, y, z]) ? null : ((x + z) % 4 === 0 ? "waxed_cut_copper" : "polished_blackstone_bricks") });
const fz = Math.min(20, hw(-82) - 2), F = [[-82,-fz],[-70,-8]];
b.room({ rect:F, y:deck + 1, height:8, wall:"bricks", floor:"polished_blackstone", windows:{ every:3, width:1, height:3, sill:2 }, doors:[{ side:"south", at:-76 }] });
b.band({ from:[-82, -7], to:[-70, -7], y:deck + 8, out:"south", block:"waxed_cut_copper_stairs", kind:"cornice" });
b.roof({ rect:F, y:deck + 9, type:"gable", ridge:"z", overhang:1 });
b.floorplan({ rect:F, y:deck + 1, height:8, rooms:[{ name:"锅炉工场", use:"engine", rect:F, back:"north" }] });
for (const x of [-80, -73]) b.chimney({ at:[x, -fz + 2], y:deck + 1, top:deck + 28, size:2 });
b.gear({ at:[-79, deck + 5, -7], axis:"z", r:4 }); b.gear({ at:[-73, deck + 3, -7], axis:"z", r:2 });
b.gear({ at:[-83, deck + 5, -14], axis:"x", r:3 });
// 两台卧式锅炉（铜壳 + 黑石鞍座 + 烟囱 + 检修走台）
const bzz = Math.min(14, hw(-80) - 4);
for (const [x0, z] of [[-82, bzz], [-70, bzz]]) {
  for (const x of [x0 + 1, x0 + 4, x0 + 7]) b.fill([x, deck + 1, z - 2], [x, deck + 2, z + 2], "polished_blackstone");
  b.cylinder({ base:[x0, deck + 5, z], radius:3, height:9, block:"waxed_copper_block", axis:"x", hollow:true });
  for (const x of [x0, x0 + 8]) b.cylinder({ base:[x, deck + 5, z], radius:3, height:1, block:"waxed_cut_copper", axis:"x" });
  b.chimney({ at:[x0 + 2, z], y:deck + 8, top:deck + 20 });
  b.fill([x0 + 4, deck + 9, z - 1], [x0 + 7, deck + 9, z + 1], "waxed_copper_grate");
  b.pipe({ path:[[x0 + 5, deck + 8, z - 2], [x0 + 5, deck + 11, z - 2], [x0 + 5, deck + 11, -6], [x0 + 5, deck + 1, -6]], block:"waxed_copper_block", carries:false });
}
b.fill([-86, deck + 1, 3], [-84, deck + 2, 5], "coal_block");
// 魔导核心：铜框玻璃笼 + 穹顶，远处可见
b.floor({ fp:b.circle([-70,0], 5), y:deck, block:"waxed_copper_grate" });
const core = b.engine({ at:[-70, deck + 1, 0], facing:"west", kind:"arcane", size:2, name:"魔导核心" });
for (const [dx, dz] of [[-5,-5],[5,-5],[-5,5],[5,5]]) {
  b.fill([-70 + dx, deck + 1, dz], [-70 + dx, deck + 12, dz], "waxed_cut_copper");
  b.set([-70 + dx, deck + 13, dz], "amethyst_block"); b.set([-70 + dx, deck + 14, dz], "end_rod");
}
for (const [a, c] of [[[-74,-5],[-66,-5]], [[-74,5],[-66,5]], [[-75,-4],[-75,4]], [[-65,-4],[-65,4]]])
  b.fill([a[0], deck + 4, a[1]], [c[0], deck + 11, c[1]], "light_blue_stained_glass_pane", { onlyEmpty:true });
b.fill([-75, deck + 12, -5], [-65, deck + 12, 5], "waxed_cut_copper", { hollow:true });
b.dome({ center:[-70, deck + 12, 0], r:5, block:"light_blue_stained_glass", finial:["amethyst_block", "end_rod"] });
b.fill([-71, deck + 8, -1], [-69, deck + 11, 1], "amethyst_block", { onlyEmpty:true });
b.set([-70, deck + 9, 0], "sea_lantern");
for (const [x, z] of [[-84,-6],[-62,-6],[-80,6],[-62,8]]) { b.fill([x, deck + 1, z], [x, deck + 4, z], "polished_blackstone_wall"); b.set([x, deck + 5, z], "waxed_copper_bulb[lit=true]"); }
// 尾桨：魔导核心 → 传动轴 → 船尾大桨
const sx = h.at(h.sMin, 0, deck)[0], hubY = deck - 6, co = core.output;
b.shaft({ path:[co, [sx - 2, co[1], co[2]], [sx - 2, hubY, co[2]]] });
b.propeller({ at:[sx - 3, hubY, co[2]], facing:"east", r:10 });

// ---------- 舰桥楼（船首，上层驾驶舱） ----------
const bz = Math.min(9, hw(72) - 1), BR = [[58,-bz],[72,bz]];
b.room({ rect:BR, y:deck + 1, height:6, wall:"dark_oak_planks", floor:"spruce_planks", frame:{ block:"stripped_dark_oak_log", every:4 },
  windows:{ every:3, width:2, height:2, sill:1 }, doors:[{ side:"west", at:0 }] });
b.room({ rect:BR, y:deck + 8, height:5, wall:"dark_oak_planks", floor:"spruce_planks", frame:{ block:"waxed_cut_copper", every:4 } });
b.fill([72, deck + 9, -bz + 1], [72, deck + 11, bz - 1], "glass_pane");
b.fill([60, deck + 9, -bz], [70, deck + 11, -bz], "glass_pane"); b.fill([60, deck + 9, bz], [70, deck + 11, bz], "glass_pane");
b.fill([72, deck + 2, -bz + 1], [72, deck + 4, bz - 1], "glass_pane");
b.roof({ rect:BR, y:deck + 13, type:"hip", overhang:1 });
b.fill([65, deck + 14, 0], [65, deck + 20, 0], "lightning_rod");
b.stairwell({ from:[60, deck + 1, -bz + 2], dir:"east", to:deck + 8 });
b.floorplan({ rect:BR, y:deck + 1, height:6, rooms:[{ name:"瞭望厅", use:"observation", rect:BR, back:"west" }] });
b.floorplan({ rect:BR, y:deck + 8, height:5, rooms:[{ name:"舰桥", use:"helm", rect:BR, back:"west" }] });

// ---------- 侧推进器：外伸支架 + 蒸汽机舱 ----------
for (const s of [36, -52]) for (const sg of [-1, 1]) {
  const e0 = hw(s), ze = sg * (e0 + 12);
  b.fill([s - 2, deck, sg * (e0 - 2)], [s + 2, deck, ze + sg * 3], "dark_oak_planks");
  b.fill([s - 2, deck - 1, sg * (e0 + 1)], [s + 2, deck - 1, ze + sg * 3], "stripped_dark_oak_log");
  for (const dx of [-2, 2]) b.rope({ from:[s + dx, deck - 9, sg * Math.floor(h.width(s, deck - 9))], to:[s + dx, deck - 2, ze], block:"dark_oak_fence" });
  const e = b.engine({ at:[s, deck + 1, ze], facing:"west", kind:"steam" });
  b.shaft({ path:[e.output, [e.output[0] - 1, e.output[1], e.output[2]]] });
  b.propeller({ at:[e.output[0] - 2, e.output[1], e.output[2]], facing:"east", r:9 });
}

// ---------- 楼梯：甲板 → 上层 → 中层 → 底舱 ----------
b.stairwell({ from:[-56, L0.y, -2], dir:"east", to:deck + 1 });
b.stairwell({ from:[12, L0.y, -1], dir:"west", to:deck + 1 });
b.stairwell({ from:[-86, L0.y, 8], dir:"east", to:deck + 1 });
b.stairwell({ from:[-44, L1.y, -1], dir:"west", to:L0.y });
b.stairwell({ from:[30, L1.y, -2], dir:"east", to:L0.y });
b.stairwell({ from:[-14, L2.y, -2], dir:"east", to:L1.y });

// ---------- 舱室 ----------
const N = [-30,-3], S = [3,30];
const R = (name, use, x0, x1, side, back) => ({ name, use, rect:[[x0, side[0]], [x1, side[1]]], back });
b.floorplan({ clip:L0.cells, y:L0.y, height:L0.height, rooms:[
  R("魔导核心舱", "arcane", -92, -62, [-30,30], "west"),
  { name:"上层中央廊道", use:"corridor", rect:[[-62,-3],[92,3]] },
  R("工坊", "workshop", -62, -36, N, "north"), R("货舱·甲", "storage", -62, -36, S, "south"),
  R("酒馆", "tavern", -36, -10, N, "north"), R("厨房", "kitchen", -36, -10, S, "south"),
  R("图书馆", "library", -10, 16, N, "north"), R("餐厅", "dining", -10, 16, S, "south"),
  R("船员舱·左舷", "bunks", 16, 42, N, "north"), R("船员舱·右舷", "bunks", 16, 42, S, "south"),
  R("舰长室", "cabin", 42, 92, N, "north"), R("海图室", "study", 42, 92, S, "south"),
] });
b.floorplan({ clip:L1.cells, y:L1.y, height:L1.height, rooms:[
  R("轮机舱", "engine", -92, -62, [-30,30], "west"),
  { name:"中层中央廊道", use:"corridor", rect:[[-62,-3],[92,3]] },
  R("煤仓", "storage", -62, -30, N, "north"), R("主货舱", "storage", -62, -30, S, "south"),
  R("医务室", "bedroom", -30, 10, N, "north"), R("酒窖", "storage", -30, 10, S, "south"),
  R("军械库", "storage", 10, 92, N, "north"), R("备件工坊", "workshop", 10, 92, S, "south"),
] });
b.floorplan({ clip:L2.cells, y:L2.y, height:L2.height, rooms:[ R("底舱压舱库", "storage", -92, 92, [-30,30], "west") ] });

// ---------- 称重 → 气囊 ----------
const cityTop = Math.max(cr.peakY || 0, tw.peakY || tw.top || 0, deck + 26);
const w = b.weigh();
log("weigh", JSON.stringify({ t:w.t, com:w.com, need:w.need, heaviest:w.heaviest, cityTop }));
const L = 180, V = w.need.arcane * 1.15;
const RR = Math.max(30, Math.round(Math.sqrt(V / (1.7 * L))));
// 钝头尖尾：浮心约在气囊中心前 8.6 m（第 1 轮实测），中心后移对准重心
const ecy = cityTop + 6 + RR, ecx = Math.round(w.com[0] - 8.6), ecz = Math.round(w.com[2]);
log("envelope", RR, ecx, ecy, ecz);
const env = b.envelope({ center:[ecx, ecy, ecz], length:L, radius:RR, facing:"east", block:"white_wool", alt:"brown_wool", gores:12,
  fins:{ size:Math.round(RR * 0.46), count:4 } });
// 气囊底部龙骨走道（3 宽木板 + 两侧栅栏）
const keelY = {};
for (let x = ecx - 72; x <= ecx + 66; x++) {
  const y = env.bottomAt(x - ecx) - 1; keelY[x] = y;
  b.fill([x, y, ecz - 1], [x, y, ecz + 1], "dark_oak_planks");
  b.set([x, y + 1, ecz - 2], "dark_oak_fence"); b.set([x, y + 1, ecz + 2], "dark_oak_fence");
  if (x % 8 === 0) b.set([x, y - 1, ecz], "lantern[hanging=true]");
}

// ---------- 桁架：船舷立柱 → 气囊 ----------
const struts = { "-1":[], "1":[] };
for (const s of range(-72, 72, 12)) for (const sg of [-1, 1]) {
  let z = sg * (hw(s) - 1);
  while (Math.abs(z) > 2 && !(b.get([s, deck, z]) && b.get([s + 1, deck, z]))) z -= sg;
  let top = null;
  for (let y = deck + 3; y < ecy; y++) if (b.get([s, y, z])) { top = y - 1; break; }
  if (top == null) continue;
  b.fill([s, deck + 1, z], [s + 1, top, z], "stripped_dark_oak_log");
  struts[sg].push({ x:s, z, top });
}
for (const sg of ["-1", "1"]) {
  const a = struts[sg];
  for (let i = 0; i + 1 < a.length; i++) {
    const p = a[i], q = a[i + 1];
    if (q.x - p.x > 13) continue;
    for (const y of [deck + 16, deck + 32]) if (p.top > y && q.top > y) b.line([p.x + 2, y, p.z], [q.x - 1, y, q.z], "stripped_dark_oak_log");
    if (p.top > deck + 16 && q.top > deck + 16 && p.z === q.z) {
      b.rope({ from:[p.x + 2, deck + 2, p.z], to:[q.x - 1, deck + 15, q.z], block:"dark_oak_fence" });
      b.rope({ from:[p.x + 2, deck + 15, p.z], to:[q.x - 1, deck + 2, q.z], block:"dark_oak_fence" });
    }
  }
  // 吊链：立柱中段 → 龙骨（避开钟楼）
  for (const p of a) if ((p.x < 10 || p.x > 32) && keelY[p.x] && p.top > deck + 16) b.rope({ from:[p.x, deck + 17, p.z + (p.z > 0 ? -1 : 1)], to:[p.x, keelY[p.x] - 1, ecz], block:"chain" });
}

// ---------- 特写 ----------
b.focal("哥特礼拜堂与钟楼", { at:[34, deck + 12, -3], r:22 });
b.focal("东亚园林", { at:[-30, deck + 4, -19], r:18 });
b.focal("市集喷泉广场", { at:[-21, deck + 3, 0], r:16 });
b.focal("工业区与魔导核心", { at:[-76, deck + 6, 4], r:16 });
});
