// Kiyomizu-dera Hondo + Butai on mountain-1 (north-facing ridge nose, lake below)
const b = build();
const FL = 97;                         // hall + stage floor y
const HALL = [[52, 33], [99, 60]];     // hall incl. veranda (48 x 28 = 24 m x 14 m)
const WALL = [[55, 36], [96, 57]];     // inner wall line
const STAGE = [[62, 15], [89, 32]];    // butai (28 x 18 = 14 m x 9 m)
const WINGW = [[52, 22], [61, 32]];    // west wing (yokuro)
const WINGE = [[90, 22], [99, 32]];    // east wing
const WOOD = "stripped_spruce_log";
const NUKI = "stripped_dark_oak_log";
const RED = "red_terracotta";
const uniq = a => [...new Set(a)].sort((p, q) => p - q);


// ground ties (根がらみ) stepping down the slope + fill every cell of thick pillars to the ground
function groundTies(ps) {
  for (const p of ps) for (let dx = 0; dx < (p.size || 1); dx++) for (let dz = 0; dz < (p.size || 1); dz++) {
    const x = p.x + dx, z = p.z + dz;
    for (let y = p.bottom - 1; y > p.bottom - 30 && b.isEmpty([x, y, z]); y--) b.set([x, y, z], WOOD, { axis: "y" });
  }
  const X = uniq(ps.map(p => p.x)), Z = uniq(ps.map(p => p.z)), s = ps[0].size || 1;
  const put = (x, z, axis) => {
    const g = groundY(x, z, FL - 2);
    if (g === null) return;
    const cur = b.get([x, g + 1, z]);
    if (cur && !/(grass|fern|bush|poppy|dandelion|flower|petals|tulip|daisy|azure|orchid|allium|cornflower|lily)/.test(cur)) return;
    const up = b.get([x, g + 2, z]);
    if (up && /(tall_grass|large_fern|lilac|rose_bush|peony|sunflower)/.test(up)) b.set([x, g + 2, z], null);
    let lo = g + 2;
    while (lo < FL - 1 && b.isEmpty([x, lo, z])) lo++;
    if (lo - g - 1 > 2) b.set([x, g + 1, z], NUKI, { axis });
  };
  for (const z0 of Z) for (let dz = 0; dz < s; dz++) for (let x = X[0]; x <= X[X.length - 1] + s - 1; x++) put(x, z0 + dz, "x");
  for (const x0 of X) for (let dx = 0; dx < s; dx++) for (let z = Z[0]; z <= Z[Z.length - 1] + s - 1; z++) put(x0 + dx, z, "z");
}

// ---------- site prep ----------
b.clearVegetation({ rect: [[48, 12], [104, 64]], margin: 2 });
b.excavate({ rect: HALL, y: FL - 1, blend: 5 });

// ---------- hall substructure ----------
b.part("hall", () => {
  const xs = uniq([...range(52, 96, 4), 99]);
  const zs = uniq([...range(33, 59, 4), 60]);
  const skip = [];
  for (const x of xs) for (const z of zs) if (siteY(x, z) >= FL - 3) skip.push([x, z]);
  b.foundation({ rect: HALL, top: FL - 1, block: "stone_bricks", maxGap: 6 });
  const hp = b.pillarGrid({ xs, zs, skip, top: FL - 1, block: WOOD, base: "polished_andesite" });
  b.tieBeams({ pillars: hp, levels: [FL - 4, FL - 8], block: NUKI, extend: 0 });
  b.floor({ rect: HALL, y: FL, block: "spruce_planks", pattern: "border", alt: "stripped_spruce_wood" });

  // veranda posts (outer column ring)
  for (const x of xs) for (const z of [33, 60]) b.pillar({ at: [x, z], bottom: FL + 1, top: FL + 13, block: WOOD });
  for (const z of zs) for (const x of [52, 99]) b.pillar({ at: [x, z], bottom: FL + 1, top: FL + 13, block: WOOD });
  // head tie (kashiranuki) in vermilion + veranda railing
  for (const [a, c] of [[[52, 33], [99, 33]], [[52, 60], [99, 60]], [[52, 33], [52, 60]], [[99, 33], [99, 60]]])
    b.beam([a[0], FL + 12, a[1]], [c[0], FL + 12, c[1]], RED, { onlyEmpty: true });
  b.railing({ path: [[61, 33], [52, 33], [52, 60], [99, 60], [99, 33], [90, 33]], y: FL + 1, block: "spruce_fence", cap: "spruce_slab" });

  // walls: lower shitomi lattice band (dark wood), upper white plaster
  b.room({ rect: WALL, y: FL + 1, height: 12, wall: "white_concrete",
    frame: { block: WOOD, every: 4 } });
  b.clear([70, FL + 1, 36], [81, FL + 7, 36]);
  for (let y = FL + 1; y <= FL + 6; y++) for (let x = 55; x <= 96; x++) for (let z = 34; z <= 57; z++) {
    const edge = x === 55 || x === 96 || z === 34 || z === 57;
    if (!edge || b.get([x, y, z]) !== "white_concrete") continue;
    if (z === 36 && x >= 70 && x <= 81 && y <= FL + 7) continue;
    b.set([x, y, z], y === FL + 6 ? RED : "dark_oak_planks");
  }
  // brackets under eave
  b.corbels({ rect: HALL, y: FL + 13, block: "spruce_stairs", depth: 2, every: 4, style: "bracket" });
  b.roof({ rect: HALL, y: FL + 15, type: "irimoya", style: "japanese", pitch: 0.85, overhang: 6, cornerLift: 3,
    material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log", rafters: true, ridge: "x" });
});

// ---------- butai (stage) on kakezukuri ----------
b.part("stage", () => {
  const xs = [62, 68, 75, 81, 88];
  const zs = [15, 21, 27];
  b.foundation({ rect: STAGE, top: FL - 1, block: "stone_bricks", maxGap: 4 });
  const sp = b.pillarGrid({ xs, zs, top: FL - 1, block: WOOD, size: 2, base: "polished_andesite" });
  b.tieBeams({ pillars: sp, levels: range(63, FL - 4, 6), block: NUKI, extend: 0 });
  groundTies(sp);
  b.floor({ rect: STAGE, y: FL, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  // edge beam under deck
  b.beam([62, FL - 1, 15], [89, FL - 1, 15], NUKI, { onlyEmpty: true });
  b.beam([62, FL - 1, 15], [62, FL - 1, 32], NUKI, { onlyEmpty: true });
  b.beam([89, FL - 1, 15], [89, FL - 1, 32], NUKI, { onlyEmpty: true });
  b.railing({ path: [[62, 21], [62, 15], [89, 15], [89, 21]], y: FL + 1, style: "balustrade", block: "spruce_fence", cap: "spruce_slab", every: 5 });
});

// ---------- wings (yokuro) flanking the stage ----------
for (const [name, R] of [["wingW", WINGW], ["wingE", WINGE]]) b.part(name, () => {
  const [[x1, z1], [x2, z2]] = R;
  b.foundation({ rect: R, top: FL - 1, block: "stone_bricks", maxGap: 4 });
  const wp = b.pillarGrid({ xs: [x1, x1 + 4, x2 - 1 > x1 + 4 ? x2 : x2], zs: [z1, z1 + 4, z2], top: FL - 1, block: WOOD, base: "polished_andesite", seat: "auto", floorY: FL });
  b.tieBeams({ pillars: wp, levels: range(63, FL - 4, 6), block: NUKI, extend: 0 });
  groundTies(wp);
  b.floor({ rect: R, y: FL, block: "spruce_planks" });
  for (const x of [x1, x2]) for (const z of [z1, z2]) b.pillar({ at: [x, z], bottom: FL + 1, top: FL + 9, block: RED });
  b.room({ rect: [[x1 + 1, z1 + 1], [x2 - 1, z2 - 1]], y: FL + 1, height: 8, wall: "white_concrete", frame: { block: WOOD, every: 4 } });
  b.beam([x1, FL + 9, z1], [x2, FL + 9, z1], RED, { onlyEmpty: true });
  b.roof({ rect: R, y: FL + 10, type: "irimoya", style: "japanese", overhang: 3, cornerLift: 1, ridge: "z",
    material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log", rafters: true });
});

// ---------- environment ----------
b.groundCover({ rect: [[40, 10], [115, 75]], density: 0.15, avoid: [[[50, 13], [101, 62]]] });
b.forest({ rect: [[36, 14], [118, 40]], count: 10, kinds: { maple: 3, cherry: 2 }, minDist: 7, avoid: [[[47, 10], [104, 66]]], seed: 3 });
