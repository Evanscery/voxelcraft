// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// ---- 选址 ----
const cands = b.scanSite({ main: [40, 24], front: [36, 26], drop: [24, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, hover: c.hover, gully: c.gully }));

// ---- 清理占地内的树（整棵） ----
b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 12, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  // 正面：中间两间板门，两端白壁，次间连子窗，其余蔀戸 → 白壁占比提高
  infill: {
    front: (i, n) => (i === 0 || i === n - 1) ? "plaster"
      : (i === 1 || i === n - 2) ? "window"
      : (i === Math.floor((n - 1) / 2) || i === Math.ceil((n - 1) / 2)) ? "door"
      : "shitomi",
  },
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof.peakY }));

// ---- 舞台 ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta", railing: "spruce_fence" },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// ---- 舞台上的灯笼（栏杆角上的望柱顶） ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
const deckY = c.y - 1;
// 舞台四个外角（远离殿堂一侧）挂灯笼
const farCorners = {
  north: [[fx1, fz1], [fx2, fz1]],
  south: [[fx1, fz2], [fx2, fz2]],
  east: [[fx2, fz1], [fx2, fz2]],
  west: [[fx1, fz1], [fx1, fz2]],
}[c.facing];
for (const [x, z] of farCorners) {
  if (b.get([x, deckY + 2, z]) == null) b.set([x, deckY + 2, z], "lantern");
}

// 回廊四角檐下吊灯笼（链 + 灯笼）
{
  const [[mx1, mz1], [mx2, mz2]] = c.main;
  const v = 2;
  for (const [x, z] of [[mx1 - v, mz1 - v], [mx2 + v, mz1 - v], [mx1 - v, mz2 + v], [mx2 + v, mz2 + v]]) {
    // 链从檐下一直挂到灯笼，保证连到屋檐不悬空
    const y = c.y + 5;
    let top = y + 1;
    while (top < c.y + 24 && b.get([x, top, z]) == null) top++;
    if (top < c.y + 24 && b.get([x, y, z]) == null) {
      for (let yy = y + 1; yy < top; yy++) b.set([x, yy, z], "chain");
      b.set([x, y, z], "lantern", { hanging: "true" });
    }
  }
}

// ---- 石材风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 4, c.y - 40, bz1 - 4], to: [bx2 + 4, c.y + 1, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: 0.12, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// ---- 近景地被 & 周边补植（成簇，避开建筑与视线方向） ----
const W = 127;
const gRect = [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(W, bx2 + 14), Math.min(W, bz2 + 14)]];
b.groundCover({ rect: gRect, density: 0.2, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1, poppy: 0.4 }, avoid: [c.bounds] });

// 殿堂背后与两侧的樱花、松（不在舞台前方）
const back = c.back;
const behindRect = {
  north: [[bx1 - 6, Math.max(0, bz1 - 16)], [bx2 + 6, bz1 - 4]],
  south: [[bx1 - 6, bz2 + 4], [bx2 + 6, Math.min(W, bz2 + 16)]],
  east: [[bx2 + 4, bz1 - 6], [Math.min(W, bx2 + 16), bz2 + 6]],
  west: [[Math.max(0, bx1 - 16), bz1 - 6], [bx1 - 4, bz2 + 6]],
}[back];
const clampR = ([[a, b2], [c2, d]]) => [[Math.max(0, a), Math.max(0, b2)], [Math.min(W, c2), Math.min(W, d)]];
b.forest({ rect: clampR(behindRect), count: 6, kinds: { cherry: 2, pine: 1 }, minDist: 7, avoid: [c.bounds] });
