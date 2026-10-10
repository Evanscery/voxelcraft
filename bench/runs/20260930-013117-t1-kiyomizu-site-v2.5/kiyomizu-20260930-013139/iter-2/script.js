const b = build();

// 1. 选址：本堂 40×28（面阔 20 m × 进深 14 m），舞台 34×24，前沿净空目标 26 格
const cands = b.scanSite({ main: [40, 28], front: [34, 24], drop: [26, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

// 2. 清除占地内的整棵树
b.clearVegetation({ rect: c.bounds, margin: 4 });

// 3. 本堂：入母屋桧皮葺，朱漆长押，白壁
const h = b.hall({
  rect: c.main, y: c.y, height: 12, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta",
  wood: "spruce", plaster: "white_concrete", baseBlock: "stone_bricks",
  // 正面：中两间板门，两侧蔀戸，外侧连子窗与白壁交替（白壁约 1/3）
  infill: {
    front: (i, n) => {
      const d = Math.min(Math.abs(i - (n - 1) / 2), 99);
      if (d < 1) return "door";
      if (d < 2) return "shitomi";
      return i % 2 ? "window" : "plaster";
    },
  },
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof.peakY }));

// 4. 舞台：懸造柱网 + 多层贯 + 木板地面 + 栏杆（朱漆望柱）
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid, base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// 5. 舞台四角与前沿灯笼（立在栏杆望柱位置之上一格处的地板上，靠内侧）
const [[fx1, fz1], [fx2, fz2]] = c.front;
const ly = c.y;
const inset = 2;
const corners = [[fx1 + inset, fz1 + inset], [fx2 - inset, fz1 + inset], [fx1 + inset, fz2 - inset], [fx2 - inset, fz2 - inset]];
// 只在舞台远端（非接殿堂一侧）两角放石灯笼式的木柱灯
const farSide = { north: (p) => p[1] === fz1 + inset, south: (p) => p[1] === fz2 - inset, west: (p) => p[0] === fx1 + inset, east: (p) => p[0] === fx2 - inset }[c.facing];
for (const p of corners.filter(farSide)) {
  b.set([p[0], ly, p[1]], "spruce_fence");
  b.set([p[0], ly + 1, p[1]], "lantern");
}

// 6. 周边：地被与少量补植（成簇，避开建筑与正前方视线）
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
const W = 128;
const around = [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(W - 1, bx2 + 14), Math.min(W - 1, bz2 + 14)]];
b.groundCover({ rect: around, density: 0.14, avoid: [[[bx1 - 3, bz1 - 3], [bx2 + 3, bz2 + 3]]] });

// 7. 两侧与背后补成簇的树林，舞台正前方（下坡视线）留空
const pad = 5;
const viewCorridor = { north: [[bx1 - 2, 0], [bx2 + 2, bz1]], south: [[bx1 - 2, bz2], [bx2 + 2, W - 1]], west: [[0, bz1 - 2], [bx1, bz2 + 2]], east: [[bx2, bz1 - 2], [W - 1, bz2 + 2]] }[c.facing];
const planted = b.forest({
  rect: around, count: 14, kinds: { cherry: 2, oak: 1, spruce: 1 }, minDist: 6, seed: 7,
  avoid: [[[bx1 - pad, bz1 - pad], [bx2 + pad, bz2 + pad]], viewCorridor],
});
log("forest", planted.length);
