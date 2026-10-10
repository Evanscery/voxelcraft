// 清水寺 本堂 + 清水の舞台 on mountain-1 (1 block ≈ 0.5 m)
const b = build();

// --- 选址 ---
const cands = b.scanSite({ main: [40, 26], front: [30, 18], drop: [22, 30] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, gully: c.gully, hover: c.hover }));

// 占地内清树（整棵）
// 舞台加深加宽：朝下坡方向多伸 5 格、两侧各加 2 格
const F = (() => {
  const [[a1, b1], [a2, b2]] = c.front, ext = 5;
  switch (c.facing) {
    case "north": return [[a1 - 2, b1 - ext], [a2 + 2, b2]];
    case "south": return [[a1 - 2, b1], [a2 + 2, b2 + ext]];
    case "west": return [[a1 - ext, b1 - 2], [a2, b2 + 2]];
    default: return [[a1, b1 - 2], [a2 + ext, b2 + 2]];
  }
})();
const ALL = [[Math.min(F[0][0], c.main[0][0]), Math.min(F[0][1], c.main[0][1])], [Math.max(F[1][0], c.main[1][0]), Math.max(F[1][1], c.main[1][1])]];
// 占地 + 檐口外 3 格内清树（整棵）
b.clearVegetation({ rect: ALL, margin: 12 });

// --- 本堂 ---
const h = b.hall({
  rect: c.main, y: c.y, height: 11, front: c.facing, bay: 5, veranda: 3,
  open: [c.facing], accent: "red_terracotta", wood: "spruce",
  post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  stilts: { nukiBlock: "oak_slab[type=top]", base: "stone" },
  roof: { material: "hiwada", style: "japanese", overhang: 6, cornerLift: 2, rafters: true, fascia: "stripped_spruce_log",
    pitch: 0.7, columns: { outer: 3, inner: 10 }, gableInset: 1, ridgeEnds: 0 },
});
log("hall", JSON.stringify(h));

// --- 舞台（懸造） ---
const s = b.stilts({
  rect: F, top: c.y - 1, every: 7, nuki: 5,
  block: "stripped_spruce_log", nukiBlock: "oak_slab[type=top]", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify(s));

// 舞台地板：木板条纹（沿前后向铺）
const [[fx1, fz1], [fx2, fz2]] = F;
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
const [[bx1, bz1], [bx2, bz2]] = ALL;
const ring = [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]];
b.groundCover({ rect: ring, density: 0.14, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1}, avoid: [ALL] });
