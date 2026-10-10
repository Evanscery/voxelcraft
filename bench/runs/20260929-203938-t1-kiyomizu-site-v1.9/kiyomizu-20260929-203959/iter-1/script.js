const b = build();

// ---- 选址：本堂 40×26（20m×13m），舞台 36×22 朝下坡伸出，前沿净空目标 26 格 ----
const cands = b.scanSite({ main:[40,26], front:[36,22], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, hover:c.hover }));

// 清掉占地内的整棵树（不留半截树）
b.clearVegetation({ rect:c.bounds, margin:4 });

// ---- 本堂：木构殿堂 + 巨大桧皮葺入母屋 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 12, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], wood: "spruce", post: "stripped_spruce_log",
  plaster: "white_concrete", accent: "red_terracotta",
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// ---- 舞台：懸造柱网 + 多层贯 + 木板地板 + 栏杆 ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// ---- 舞台前角灯笼（人尺度点缀） ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
const dy = c.y + 1;
const corners = { north:[[fx1,fz1],[fx2,fz1]], south:[[fx1,fz2],[fx2,fz2]], west:[[fx1,fz1],[fx1,fz2]], east:[[fx2,fz1],[fx2,fz2]] }[c.facing];
for (const [x, z] of corners) {
  const ix = x === fx1 ? x + 1 : x === fx2 ? x - 1 : x;
  const iz = z === fz1 ? z + 1 : z === fz2 ? z - 1 : z;
  if (b.isEmpty([ix, dy - 1, iz])) continue;
  b.set([ix, dy, iz], "stripped_spruce_log");
  b.set([ix, dy + 1, iz], "lantern");
}

// ---- 石台基风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 4, c.y - 40, bz1 - 4], to: [bx2 + 4, c.y, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: .14, cracked_stone_bricks: .06 }, cobblestone: { mossy_cobblestone: .2 } },
  low: 3,
});

// ---- 近景：周边补少量樱花/松（不挡正面）+ 地被 ----
const pad = 6;
const around = [[Math.max(0, bx1 - 26), Math.max(0, bz1 - 26)], [Math.min(127, bx2 + 26), Math.min(127, bz2 + 26)]];
b.forest({
  rect: around, count: 10, kinds: { cherry: 2, pine: 1, oak: 1 }, minDist: 8,
  avoid: [[[bx1 - pad, bz1 - pad], [bx2 + pad, bz2 + pad]]],
  mask: (x, z) => {
    // 不在舞台正前方（视线方向）种树
    const f = c.facing;
    if (f === "north" && z < bz1 && x > bx1 - 4 && x < bx2 + 4) return 0;
    if (f === "south" && z > bz2 && x > bx1 - 4 && x < bx2 + 4) return 0;
    if (f === "west" && x < bx1 && z > bz1 - 4 && z < bz2 + 4) return 0;
    if (f === "east" && x > bx2 && z > bz1 - 4 && z < bz2 + 4) return 0;
    return 0.6;
  },
  seed: 7,
});
b.groundCover({ rect: around, density: 0.16, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1 }, avoid: [c.bounds], seed: 3 });
