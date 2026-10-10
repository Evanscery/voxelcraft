// 清水寺 本堂 + 清水の舞台（mountain-1 场地）
const b = build();

// ---- 选址 ----
// 缺省扫描的首选（东坡）净空只有 ~15 格；再扫西、北两个朝向，
// 在不埋山、不跨沟、不压水的候选里取净空最接近 26 格的。
const cands = [
  ...b.scanSite({ main: [40, 28], front: [34, 24], drop: [24, 34] }),
  ...b.scanSite({ main: [40, 28], front: [34, 24], drop: [24, 34], facing: "west" }),
  ...b.scanSite({ main: [40, 28], front: [34, 24], drop: [24, 34], facing: "north" }),
];
const best = cands.reduce((a, x) => (x.score > a.score ? x : a));
const ok = cands.filter((x) => !x.water && x.buried <= 20 && x.gully <= 8 && x.hover <= 0.65 && x.score >= best.score - 20);
const dropScore = (x) => Math.min(x.drop, 28) * 3 + x.score * 0.5 + Math.min(x.view, 6);
const c = ok.length ? ok.reduce((a, x) => (dropScore(x) > dropScore(a) ? x : a)) : best;
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

const [[bx1, bz1], [bx2, bz2]] = c.bounds;
const W = 127;
const cl = (v) => Math.max(0, Math.min(W, v));

// 清掉占地内的整棵树（不留半截）
b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 12, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", plaster: "white_concrete",
  // 朝舞台一面：中间三间敞开的板门接舞台，两侧蔀戸与白壁板相间，不再是整片暗格子
  infill: {
    front: (i, n) => (Math.abs(i - (n - 1) / 2) <= 1.5 ? "door" : i % 2 ? "panel" : "shitomi"),
    sides: (i) => (i % 2 ? "window" : "plaster"),
    back: "plaster",
  },
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof.peakY }));

// ---- 舞台（懸造） ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// ---- 舞台前沿两角的石灯笼式吊灯：栏杆望柱上放灯笼 ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
const deckY = c.y - 1;
const frontEdge = { north: [[fx1, fz1], [fx2, fz1]], south: [[fx1, fz2], [fx2, fz2]], west: [[fx1, fz1], [fx1, fz2]], east: [[fx2, fz1], [fx2, fz2]] }[c.facing];
for (const [x, z] of frontEdge) {
  if (b.get([x, deckY + 3, z]) == null) b.set([x, deckY + 3, z], "lantern");
}

// ---- 石材风化 ----
b.weather({
  from: [bx1 - 4, 20, bz1 - 4], to: [bx2 + 4, c.y + 2, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// ---- 环境：周边补植成簇的樱与枫，地被 ----
const around = [[cl(bx1 - 22), cl(bz1 - 22)], [cl(bx2 + 22), cl(bz2 + 22)]];
const keepOut = [[cl(bx1 - 6), cl(bz1 - 6)], [cl(bx2 + 6), cl(bz2 + 6)]];
// 舞台前方视线走廊不种树
const viewLane = {
  north: [[cl(fx1 - 4), 0], [cl(fx2 + 4), fz1]],
  south: [[cl(fx1 - 4), fz2], [cl(fx2 + 4), W]],
  west: [[0, cl(fz1 - 4)], [fx1, cl(fz2 + 4)]],
  east: [[fx2, cl(fz1 - 4)], [W, cl(fz2 + 4)]],
}[c.facing];
b.forest({ rect: around, count: 14, kinds: { cherry: 3, maple: 2, pine: 1 }, minDist: 7, avoid: [keepOut, viewLane], seed: 7 });
b.groundCover({ rect: [[cl(bx1 - 16), cl(bz1 - 16)], [cl(bx2 + 16), cl(bz2 + 16)]], density: 0.2, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_tulip: 0.4, poppy: 0.3 } });
