// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// 1. 选址：本堂 52×24（26×12 m），舞台 34×28，前沿净空目标 26 格
const cands = b.scanSite({ main: [52, 24], front: [34, 28], drop: [26, 34] });
const c = cands[0];
log("chosen", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully }));

// 2. 清掉占地内整棵树（不留半截树）
b.clearVegetation({ rect: c.bounds, margin: 4 });

// 3. 本堂：宽而浅，墙高 15，朱漆长押，两端翼廊（楽舎），正面接舞台不设栏杆
const h = b.hall({
  rect: c.main, y: c.y, height: 15, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks", podiumMax: 4,
  infill: { back: ["plaster", "window", "plaster", "window"] },
  wings: true,
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof && h.roof.peakY }));

// 4. 舞台：规整柱网沿坡落地，多层贯，木板地板 + 栏杆（朱漆望柱）
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid, base: "stone",
  deck: { open: [c.back] },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// 5. 舞台前角两盏灯笼（朱漆柱头上）
const [[fx1, fz1], [fx2, fz2]] = c.front;
const dirV = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[c.facing];
const deckY = c.y - 1;
// 前沿两角坐标
let corners;
if (c.facing === "north") corners = [[fx1, fz1], [fx2, fz1]];
else if (c.facing === "south") corners = [[fx1, fz2], [fx2, fz2]];
else if (c.facing === "east") corners = [[fx2, fz1], [fx2, fz2]];
else corners = [[fx1, fz1], [fx1, fz2]];
for (const [x, z] of corners) {
  const top = b.get([x, deckY + 3, z]) ? deckY + 4 : deckY + 3;
  if (!b.get([x, top, z])) b.set([x, top, z], "lantern");
}

// 6. 础石周围石材风化
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 6, 20, bz1 - 6], to: [bx2 + 6, c.y + 1, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// 7. 周边近景地被（原有树木保留，不另外种树挡住舞台）
const pad = 14;
b.groundCover({
  rect: [[Math.max(0, bx1 - pad), Math.max(0, bz1 - pad)], [Math.min(127, bx2 + pad), Math.min(127, bz2 + pad)]],
  density: 0.16,
  kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1, poppy: 0.4 },
});
