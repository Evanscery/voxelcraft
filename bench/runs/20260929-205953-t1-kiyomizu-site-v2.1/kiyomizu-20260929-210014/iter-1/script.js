const b = build();

// ---- 选址：本堂 40×26（面阔 20m × 进深 13m），舞台 36×22，前沿净空目标 ~26 格 ----
const cands = b.scanSite({ main: [40, 26], front: [36, 22], drop: [24, 32] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, hover: c.hover, gully: c.gully }));

// 清除建筑占地内整棵树（不留半截树）
b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂：hall 自动台基/懸造柱网、开间立面、斗栱、桧皮葺入母屋 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 12, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify(h));

// ---- 舞台：柱网与本堂对齐，沿坡落地，多层贯，木板地板 + 栏杆 ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone", nukiBlock: "spruce_slab",
  deck: { open: [c.back], accent: "red_terracotta", railing: "spruce_fence" },
});
log("stilts", JSON.stringify(s));

// ---- 舞台四角与正面入口的灯笼 ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
for (const [x, z] of [[fx1, fz1], [fx2, fz1], [fx1, fz2], [fx2, fz2]]) {
  const top = b.get([x, c.y, z]);
  if (top) b.set([x, c.y + 1, z], "lantern");
}

// ---- 石基风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 6, c.y - 40, bz1 - 6], to: [bx2 + 6, c.y + 2, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.12, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// ---- 近景地被（建筑周边） ----
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.16, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1 },
  avoid: [c.bounds],
});
