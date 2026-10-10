// Kiyomizu-dera Hondo + Butai on mountain-1 (downhill = north)
const FY = 108;            // hall + stage floor y
const HALL = [[34, 40], [78, 63]];
const STAGE = [[45, 26], [67, 39]];
const WALL = [[37, 43], [75, 60]];
const WOOD = "stripped_spruce_log";
const RED = "red_concrete";

// --- site prep ---
b.clearVegetation({ rect: [[30, 24], [80, 70]], margin: 3 });
b.excavate({ rect: [[34, 48], [46, 62]], y: FY - 1, blend: 2 });   // shallow (<=3) cut at the high SW corner only

// --- kakezukuri substructure ---
let stagePillars = [], hallPillars = [];
b.part("pillars", () => {
  stagePillars = b.pillarGrid({ xs: [45, 52, 59, 66], zs: [26, 32], top: FY - 1, block: WOOD, size: 2, base: "polished_andesite" });
  hallPillars = b.pillarGrid({ xs: [34, 39, 45, 52, 59, 66, 72, 77], zs: [39, 45, 51, 57, 62], top: FY - 1, block: WOOD, size: 2,
    base: "polished_andesite", seat: "auto", floorY: FY, seatBlock: "stone_bricks" });
  b.foundation({ rect: HALL, top: FY - 1, block: "stone_bricks", maxGap: 3 });
  const all = stagePillars.concat(hallPillars);
  // posts are sunk 1 block into the thin terrain shell; back-fill any hollow under them so they stand on rock
  for (const p of all) {
    const sz = p.size || 1;
    b.embank({ rect: [[p.x, p.z], [p.x + sz - 1, p.z + sz - 1]], y: Math.min(siteY(p.x, p.z), FY - 2) - 1, blend: 0 });
  }
  // carry each post down through overhangs / hollows until it meets solid rock
  for (const p of all) for (let dx = 0; dx < (p.size || 1); dx++) for (let dz = 0; dz < (p.size || 1); dz++) {
    let y = p.bottom - 1, n = 0;
    while (n < 6) {
      const g = b.get([p.x + dx, y, p.z + dz]);
      if (g && !/leaves|grass|fern|flower|bush/.test(g)) break;
      b.set([p.x + dx, y, p.z + dz], "stone"); y--; n++;
    }
  }
  b.tieBeams({ pillars: all, levels: [FY - 6, FY - 11, FY - 16, FY - 21, FY - 26, FY - 31, FY - 36, FY - 41], block: "stripped_spruce_wood", extend: 1 });
  b.tieBeams({ pillars: all, levels: [FY - 1], block: "stripped_spruce_wood", extend: 1 });
});

// --- stage ---
b.part("stage", () => {
  b.floor({ rect: STAGE, y: FY, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  b.fill([45, FY - 1, 26], [67, FY - 1, 26], "stripped_spruce_wood");
  b.railing({ path: [[45, 39], [45, 26], [67, 26], [67, 39]], y: FY + 1, block: "spruce_fence", style: "balustrade", cap: "spruce_slab", every: 4 });
});

// --- hall ---
b.part("hall", () => {
  b.floor({ rect: HALL, y: FY, block: "spruce_planks" });
  // veranda posts (vermilion), outer ring
  for (const x of range(34, 78, 4)) for (const z of [40, 63]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  for (const z of range(44, 60, 4)) for (const x of [34, 78]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  b.fill([34, FY + 11, 40], [78, FY + 11, 63], "stripped_spruce_wood", { hollow: true });
  b.railing({ path: [[34, 40], [34, 63], [78, 63], [78, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[34, 40], [44, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[68, 40], [78, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.room({ rect: WALL, y: FY + 1, height: 10, wall: "white_concrete",
    plinth: { block: "stripped_spruce_wood" }, kasagi: { block: "stripped_spruce_wood" },
    frame: { block: WOOD, every: 4, beams: false },
    windows: { every: 8, width: 4, height: 5, sill: 2, offset: 2, style: "shitomi", block: "spruce_trapdoor", back: true },
    doors: [{ side: "north", at: 56, width: 3, block: "spruce_door" }] });
});
b.part("roof", () => {
  b.corbels({ rect: HALL, y: FY + 10, block: "spruce_stairs", style: "bracket", tiers: 2, every: 4, rafters: true });
  b.roof({ rect: HALL, y: FY + 13, type: "irimoya", style: "japanese", overhang: 7, cornerLift: 3,
    material: "hiwada", fascia: "stripped_dark_oak_log", rafters: true, ridge: "x",
    gable: { style: "kitsure", block: "dark_oak_planks", batten: "spruce_planks" } });
  // hanging lanterns along front eave
  for (const x of [48, 56, 64]) { b.set([x, FY + 10, 39], "chain"); b.set([x, FY + 9, 39], "lantern", { hanging: "true" }); }
});

b.forest({ rect: [[24, 18], [92, 40]], count: 7, kinds: { cherry: 2, maple: 1 }, minDist: 7, avoid: [[[40, 18], [72, 42]], [[30, 38], [82, 68]]] });
b.groundCover({ rect: [[24, 16], [90, 80]], density: 0.15 });
