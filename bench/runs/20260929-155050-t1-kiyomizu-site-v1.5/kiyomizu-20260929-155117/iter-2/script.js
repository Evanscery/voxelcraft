// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// ---- 选址 ----
const cands = b.scanSite({ main: [40, 26], front: [30, 18], drop: [22, 30] });
const c = cands[0];
log("site", c.facing, "main", JSON.stringify(c.main), "front", JSON.stringify(c.front), "y", c.y, "drop", c.drop, "view", c.view, "hover", c.hover);

b.clearVegetation({ rect: c.bounds, margin: 4 });

// ---- 本堂 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 11, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta", podiumMax: 3,
  wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  roof: { gableInset: 5, overhang: 5, cornerLift: 2, material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify(h));

// ---- 舞台（懸造）：在候选基础上向下坡加深 4 格、两侧各加宽 1 格 ----
let [[fx1, fz1], [fx2, fz2]] = c.front;
if (c.facing === "north") { fz1 -= 4; fx1 -= 1; fx2 += 1; }
else if (c.facing === "south") { fz2 += 4; fx1 -= 1; fx2 += 1; }
else if (c.facing === "west") { fx1 -= 4; fz1 -= 1; fz2 += 1; }
else { fx2 += 4; fz1 -= 1; fz2 += 1; }
const front = [[fx1, fz1], [fx2, fz2]];
b.clearVegetation({ rect: front, margin: 3 });
const s = b.stilts({
  rect: front, nuki: 5, top: c.y - 1, block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify(s.legs), "levels", s.levels);

// 舞台地板：沿进深方向铺木板条纹
const alongZ = c.facing === "north" || c.facing === "south";
b.floor({ rect: front, y: c.y - 1, block: "spruce_planks", pattern: alongZ ? "stripes-x" : "stripes-z", alt: "stripped_spruce_wood", every: 3 });

// 舞台两角的石灯笼 / 灯笼
const corners = [[fx1 + 1, fz1 + 1], [fx2 - 1, fz1 + 1], [fx1 + 1, fz2 - 1], [fx2 - 1, fz2 - 1]];
const frontCorners = corners.filter(([x, z]) => {
  if (c.facing === "north") return z === fz1 + 1;
  if (c.facing === "south") return z === fz2 - 1;
  if (c.facing === "west") return x === fx1 + 1;
  return x === fx2 - 1;
});
for (const [x, z] of frontCorners) {
  b.set([x, c.y, z], "spruce_fence");
  b.set([x, c.y + 1, z], "lantern");
}

// ---- 石材风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 6, c.y - 40, bz1 - 6], to: [bx2 + 6, c.y, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.12, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// ---- 近景地被 ----
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.15, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1 },
});
