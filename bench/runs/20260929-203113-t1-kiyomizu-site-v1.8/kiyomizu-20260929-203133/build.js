const b = build();

// 1. 选址：本堂 42×24（面阔×进深），舞台 32×26，前沿净空目标 26 格
const cands = b.scanSite({ main: [42, 24], front: [32, 26], drop: [26, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

// 2. 清掉占地内的整棵树（不留半截）
b.clearVegetation({ rect: c.bounds, margin: 2 });

// 3. 本堂：入母屋桧皮葺，朱漆点缀，正面向舞台开敞
const h = b.hall({
  rect: c.main, y: c.y, height: 10, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof && h.roof.peakY }));

// 4. 舞台：懸造柱网对齐本堂柱列，多层贯，木板地 + 栏杆
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "polished_andesite",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// 5. 石台基风化
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 4, c.y - 30, bz1 - 4], to: [bx2 + 4, c.y + 1, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: 0.14, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// 6. 环境：周边补种成簇的樱花与松，避开建筑与舞台前方视线；近景地被
const W = 128;
const dirVec = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[c.facing];
// 舞台前方的视线走廊（不种树）
const [[fx1, fz1], [fx2, fz2]] = c.front;
const view = dirVec[1] !== 0
  ? [[fx1 - 4, dirVec[1] < 0 ? Math.max(0, fz1 - 30) : fz2], [fx2 + 4, dirVec[1] < 0 ? fz1 : Math.min(W - 1, fz2 + 30)]]
  : [[dirVec[0] < 0 ? Math.max(0, fx1 - 30) : fx2, fz1 - 4], [dirVec[0] < 0 ? fx1 : Math.min(W - 1, fx2 + 30), fz2 + 4]];
const avoid = [[[bx1 - 6, bz1 - 6], [bx2 + 6, bz2 + 6]], view];
b.forest({
  rect: [[Math.max(0, bx1 - 26), Math.max(0, bz1 - 26)], [Math.min(W - 1, bx2 + 26), Math.min(W - 1, bz2 + 26)]],
  count: 14, kinds: { cherry: 3, pine: 2, maple: 1 }, minDist: 7, avoid, seed: 7,
  mask: (x, z) => (slopeAt(x, z) < 1.5 ? 1 : 0.3),
});
b.groundCover({
  rect: [[Math.max(0, bx1 - 20), Math.max(0, bz1 - 20)], [Math.min(W - 1, bx2 + 20), Math.min(W - 1, bz2 + 20)]],
  density: 0.16, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_tulip: 0.4 },
  avoid: [[[bx1 - 1, bz1 - 1], [bx2 + 1, bz2 + 1]]],
});
