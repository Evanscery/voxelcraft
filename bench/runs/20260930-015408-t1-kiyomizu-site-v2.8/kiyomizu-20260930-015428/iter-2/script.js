const b = build();

// 选址：本堂 40×28（面阔 20 m × 进深 14 m），舞台 34×24，前沿净空目标 ~26 格
const cands = b.scanSite({ main: [40, 28], front: [34, 24], drop: [24, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, buried: c.buried }));

// 舞台向下坡再伸 4 格（北向），加大净空与伸出深度
let front = c.front;
if (c.facing === "north") {
  const [[a1, z1], [a2, z2]] = c.front;
  const yNow = siteY((a1 + a2) >> 1, z1), yExt = siteY((a1 + a2) >> 1, z1 - 4);
  log("front edge ground", yNow, "extended", yExt);
  if (yExt <= yNow) front = [[a1, z1 - 4], [a2, z2]];
}
const bounds = [[Math.min(c.bounds[0][0], front[0][0]), Math.min(c.bounds[0][1], front[0][1])], [Math.max(c.bounds[1][0], front[1][0]), Math.max(c.bounds[1][1], front[1][1])]];

// 清除占地内整棵树（不留半截树）
b.clearVegetation({ rect: bounds, margin: 4 });

// 本堂：木构殿堂 + 桧皮葺入母屋，朱漆长押，正面接舞台
const h = b.hall({
  rect: c.main, y: c.y, height: 14, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify(h));

// 清水の舞台：柱网与本堂对齐，沿坡落地，多层贯，木板地板 + 栏杆
const s = b.stilts({
  rect: front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify(s.legs), "levels", s.levels);

// 舞台四角的灯笼
const [[fx1, fz1], [fx2, fz2]] = front;
const deckY = c.y;
for (const [x, z] of [[fx1 + 1, fz1 + 1], [fx2 - 1, fz1 + 1], [fx1 + 1, fz2 - 1], [fx2 - 1, fz2 - 1]]) {
  // 只放在地板上方空处
  if (b.isEmpty([x, deckY, z])) b.set([x, deckY, z], "lantern");
}

// 台基石材风化
const [[bx1, bz1], [bx2, bz2]] = bounds;
b.weather({
  from: [bx1 - 6, 40, bz1 - 6], to: [bx2 + 6, c.y, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// 近景地被（避开建筑）
b.groundCover({
  rect: [[Math.max(0, bx1 - 20), Math.max(0, bz1 - 20)], [Math.min(127, bx2 + 20), Math.min(127, bz2 + 20)]],
  density: 0.2,
  kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, poppy: 0.3 },
  avoid: [bounds],
});

// 侧后方成簇的樱与松，舞台正前方视线留空
const fwd = [[fx1 - 4, 0], [fx2 + 4, fz1 - 1]];
b.forest({
  rect: [[Math.max(0, bx1 - 22), Math.max(0, bz1 - 12)], [Math.min(127, bx2 + 22), Math.min(127, bz2 + 18)]],
  count: 14, kinds: { cherry: 2, pine: 1, oak: 1 }, minDist: 7,
  avoid: [[[bx1 - 5, bz1 - 5], [bx2 + 5, bz2 + 5]], fwd],
});
