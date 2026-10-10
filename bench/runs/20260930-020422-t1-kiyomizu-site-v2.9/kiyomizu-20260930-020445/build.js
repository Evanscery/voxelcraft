// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// ---- 选址 ----
const cands = b.scanSite({ main: [48, 26], front: [32, 22], drop: [26, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, behind: c.behind }));

// 清除占地内的整棵树
b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 14, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", plaster: "white_concrete", baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true, cornerLift: 3, ridgeEnds: 2 },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof.peakY }));

// ---- 舞台（懸造） ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid, base: "polished_andesite",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify({ legs: s.legs, levels: s.levels }));

// ---- 舞台上的灯笼（望柱端头之外，栏杆内侧四角） ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
const deckY = c.y;
for (const [x, z] of [[fx1 + 1, fz1 + 1], [fx2 - 1, fz1 + 1], [fx1 + 1, fz2 - 1], [fx2 - 1, fz2 - 1]]) {
  // 只在非接殿一侧放
  if (b.isEmpty([x, deckY, z])) b.set([x, deckY, z], "lantern");
}

// ---- 本堂背后（上坡参道一侧）一对石灯笼 ----
const [[mx1, mz1], [mx2, mz2]] = c.main;
const midX = Math.round((mx1 + mx2) / 2);
for (const dx of [-8, 8]) {
  const x = midX + dx, z = Math.min(126, mz2 + 11);
  const g = b.groundY(x, z);
  if (g == null) continue;
  b.set([x, g + 1, z], "chiseled_stone_bricks");
  b.set([x, g + 2, z], "andesite_wall");
  b.set([x, g + 3, z], "stone_bricks");
  b.set([x, g + 4, z], "lantern");
  b.set([x, g + 5, z], "stone_brick_slab");
}

// ---- 石础周边：础石旁少量苔石 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 2, 40, bz1 - 2], to: [bx2 + 2, c.y, bz2 + 2],
  replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.05 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// ---- 近景地被 ----
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.15, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1 },
  avoid: [c.bounds],
});
