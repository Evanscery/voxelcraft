const b = build();

// ---- 选址：本堂 40×26（20m×13m），舞台 32×22，前沿净空目标 ~26 格 ----
const cands = b.scanSite({ main: [40, 26], front: [32, 22], drop: [22, 30] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂：木构殿堂 + 巨大的桧皮葺入母屋 ----
const RED = "red_terracotta";
const h = b.hall({
  rect: c.main, y: c.y, height: 10, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: RED, wood: "spruce", post: "stripped_spruce_log",
  plaster: "white_concrete",
  roof: {
    type: "irimoya", style: "japanese", material: "hiwada", overhang: 5, cornerLift: 2,
    fascia: "stripped_spruce_log", rafters: true,
  },
});
log("hall", JSON.stringify(h));

// ---- 舞台：懸造柱网 + 多层贯 + 木栏杆 ----
const st = b.stilts({
  rect: c.front, top: c.y - 1, every: 8, size: 2, base: "stone",
  block: "stripped_spruce_log",
  deck: { open: [c.back], accent: RED },
});
log("stilts", JSON.stringify(st));

// 舞台木地板：沿伸出方向的条纹铺板
const [[fx1, fz1], [fx2, fz2]] = c.front;
const alongZ = c.facing === "north" || c.facing === "south";
b.floor({
  rect: [[fx1 + 1, fz1 + 1], [fx2 - 1, fz2 - 1]], y: c.y - 1, block: "spruce_planks",
  pattern: alongZ ? "stripes-x" : "stripes-z", alt: "stripped_spruce_wood", every: 1,
});

// 舞台前沿两角的灯笼
const cornerPts = [[fx1, fz1], [fx2, fz1], [fx1, fz2], [fx2, fz2]];
for (const [x, z] of cornerPts) {
  if (b.get([x, c.y + 2, z]) && !b.get([x, c.y + 3, z])) b.set([x, c.y + 3, z], "lantern");
}

// ---- 石台基风化 ----
b.weather({
  from: [bx1 - 4, c.y - 16, bz1 - 4], to: [bx2 + 4, c.y + 1, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: 0.12, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.18 } },
  low: 3,
});

// ---- 近景地被 ----
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.2, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_tulip: 0.3 },
  avoid: [c.main],
});
