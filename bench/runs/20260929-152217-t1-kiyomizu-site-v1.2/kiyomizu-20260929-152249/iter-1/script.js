// 清水寺 本堂 + 清水の舞台 on mountain-1 (1 block ≈ 0.5 m)
const b = build();

// --- 选址 ---
const cands = b.scanSite({ main: [40, 26], front: [30, 18], drop: [22, 30] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

// 占地内清树（整棵）
b.clearVegetation({ rect: c.bounds, margin: 4 });

// --- 本堂 ---
const h = b.hall({
  rect: c.main, y: c.y, height: 11, front: c.facing, bay: 5, veranda: 3,
  open: [c.facing], accent: "red_terracotta", wood: "spruce",
  post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  roof: { material: "hiwada", style: "japanese", overhang: 6, cornerLift: 2, rafters: true, fascia: "stripped_spruce_log" },
});
log("hall", JSON.stringify(h));

// --- 舞台（懸造） ---
const s = b.stilts({
  rect: c.front, top: c.y - 1, every: 6, nuki: 5,
  block: "stripped_spruce_log", nukiBlock: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify(s));

// 舞台地板：木板条纹（沿前后向铺）
const [[fx1, fz1], [fx2, fz2]] = c.front;
const alongZ = c.facing === "north" || c.facing === "south";
b.floor({
  rect: [[fx1 + 1, fz1 + 1], [fx2 - 1, fz2 - 1]], y: c.y - 1, block: "spruce_planks",
  pattern: alongZ ? "stripes-z" : "stripes-x", alt: "stripped_spruce_wood", every: 2,
});

// 舞台前沿角上的灯笼
const cornerPts = [[fx1, fz1], [fx2, fz1], [fx1, fz2], [fx2, fz2]];
for (const [x, z] of cornerPts) {
  if (b.isEmpty([x, c.y + 3, z]) && !b.isEmpty([x, c.y + 2, z])) b.set([x, c.y + 3, z], "lantern");
}

// --- 环境 ---
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
const ring = [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]];
b.groundCover({ rect: ring, density: 0.14, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1}, avoid: [c.bounds] });
