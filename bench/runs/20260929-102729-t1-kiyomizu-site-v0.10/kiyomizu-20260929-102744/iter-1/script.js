// Kiyomizu-dera Hondo + Butai on mountain-1 (downhill = north)
const FY = 106;            // hall + stage floor y
const HALL = [[35, 41], [75, 64]];
const STAGE = [[43, 29], [67, 40]];
const WALL = [[38, 44], [72, 61]];
const WOOD = "stripped_spruce_log";
const RED = "red_concrete";

// --- site prep ---
b.clearVegetation({ rect: [[30, 24], [80, 70]], margin: 3 });
b.excavate({ rect: HALL, y: FY - 1, blend: 5 });

// --- kakezukuri substructure ---
let stagePillars = [], hallPillars = [];
b.part("pillars", () => {
  stagePillars = b.pillarGrid({ xs: [43, 51, 59, 66], zs: [29, 35], top: FY - 1, block: WOOD, size: 2, base: "polished_andesite" });
  hallPillars = b.pillarGrid({ xs: [35, 43, 51, 59, 66, 74], zs: [41, 47, 53, 58, 63], top: FY - 1, block: WOOD, size: 2,
    base: "polished_andesite", seat: "auto", floorY: FY, seatBlock: "stone_bricks" });
  b.foundation({ rect: HALL, top: FY - 1, block: "stone_bricks", maxGap: 3 });
  const all = stagePillars.concat(hallPillars);
  b.tieBeams({ pillars: all, levels: [FY - 6, FY - 11, FY - 16, FY - 21, FY - 26, FY - 31, FY - 36, FY - 41], block: "stripped_spruce_wood", extend: 1 });
  b.tieBeams({ pillars: all, levels: [FY - 1], block: "stripped_spruce_wood", extend: 1 });
});

// --- stage ---
b.part("stage", () => {
  b.floor({ rect: STAGE, y: FY, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  b.fill([43, FY - 1, 29], [67, FY - 1, 29], "stripped_spruce_wood");
  b.railing({ path: [[43, 40], [43, 29], [67, 29], [67, 40]], y: FY + 1, block: "spruce_fence", style: "balustrade", cap: "spruce_slab", every: 4 });
});

// --- hall ---
b.part("hall", () => {
  b.floor({ rect: HALL, y: FY, block: "spruce_planks" });
  // veranda posts (vermilion), outer ring
  for (const x of range(35, 75, 4)) for (const z of [41, 64]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  for (const z of range(45, 61, 4)) for (const x of [35, 75]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  b.fill([35, FY + 11, 41], [75, FY + 11, 41], "stripped_spruce_wood");
  b.fill([35, FY + 11, 64], [75, FY + 11, 64], "stripped_spruce_wood");
  b.fill([35, FY + 11, 41], [35, FY + 11, 64], "stripped_spruce_wood");
  b.fill([75, FY + 11, 41], [75, FY + 11, 64], "stripped_spruce_wood");
  b.railing({ path: [[35, 41], [35, 64], [75, 64], [75, 41]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[35, 41], [42, 41]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[68, 41], [75, 41]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.room({ rect: WALL, y: FY + 1, height: 10, wall: "white_concrete",
    plinth: { block: "stripped_spruce_wood" }, kasagi: { block: "stripped_spruce_wood" },
    frame: { block: WOOD, every: 4, beams: false },
    windows: { every: 8, width: 4, height: 5, sill: 2, offset: 2, style: "shitomi", block: "spruce_trapdoor", back: true },
    doors: [{ side: "north", at: 54, width: 3, block: "spruce_door" }] });
  b.corbels({ rect: [[35, 41], [75, 64]], y: FY + 10, block: "spruce_stairs", style: "bracket", tiers: 2, every: 4, rafters: true });
  b.roof({ rect: [[35, 41], [75, 64]], y: FY + 13, type: "irimoya", style: "japanese", overhang: 7, cornerLift: 3,
    material: "hiwada", fascia: "stripped_dark_oak_log", rafters: true, ridge: "x" });
  // hanging lanterns along front eave
  for (const x of [47, 55, 63]) { b.set([x, FY + 10, 40], "chain"); b.set([x, FY + 9, 40], "lantern", { hanging: "true" }); }
});

b.groundCover({ rect: [[24, 16], [90, 80]], density: 0.15 });
