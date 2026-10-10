// Kiyomizu-dera Hondo + Butai on mountain-1 (downhill = north)
const FY = 107;            // hall + stage floor y
const HALL = [[38, 40], [74, 63]];
const STAGE = [[45, 26], [67, 39]];
const WALL = [[41, 43], [71, 60]];
const WOOD = "stripped_spruce_log";
const RED = "red_concrete";

// --- site prep ---
b.clearVegetation({ rect: [[30, 24], [80, 70]], margin: 3 });
b.excavate({ rect: [[38, 50], [45, 61]], y: FY - 1, blend: 2 });   // shallow (<=3) cut at the high SW corner only

// --- kakezukuri substructure ---
let stagePillars = [], hallPillars = [];
b.part("pillars", () => {
  stagePillars = b.pillarGrid({ xs: [45, 52, 59, 66], zs: [26, 32], top: FY - 1, block: WOOD, size: 2, base: "polished_andesite" });
  hallPillars = b.pillarGrid({ xs: [38, 45, 52, 59, 66, 73], zs: [39, 45, 51, 57, 62], top: FY - 1, block: WOOD, size: 2,
    base: "polished_andesite", seat: "auto", floorY: FY, seatBlock: "stone_bricks" });
  b.foundation({ rect: HALL, top: FY - 1, block: "stone_bricks", maxGap: 3 });
  const all = stagePillars.concat(hallPillars);
  // carry each post down through overhangs / hollows until it meets solid rock
  for (const p of all) for (let dx = 0; dx < (p.size || 1); dx++) for (let dz = 0; dz < (p.size || 1); dz++) {
    let y = p.bottom - 1, n = 0;
    while (y > 20 && n < 40) {
      const g = b.get([p.x + dx, y, p.z + dz]);
      if (g && !/leaves|water|grass|fern|flower|bush/.test(g)) break;
      b.set([p.x + dx, y, p.z + dz], WOOD); y--; n++;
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
  for (const x of range(38, 74, 4)) for (const z of [40, 63]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  for (const z of range(44, 60, 4)) for (const x of [38, 74]) b.pillar({ at: [x, z], bottom: FY + 1, top: FY + 11, block: RED });
  b.fill([38, FY + 11, 40], [74, FY + 11, 63], "stripped_spruce_wood", { hollow: true });
  b.railing({ path: [[38, 40], [38, 63], [74, 63], [74, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[38, 40], [44, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.railing({ path: [[68, 40], [74, 40]], y: FY + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.room({ rect: WALL, y: FY + 1, height: 10, wall: "white_concrete",
    plinth: { block: "stripped_spruce_wood" }, kasagi: { block: "stripped_spruce_wood" },
    frame: { block: WOOD, every: 4, beams: false },
    windows: { every: 8, width: 4, height: 5, sill: 2, offset: 2, style: "shitomi", block: "spruce_trapdoor", back: true },
    doors: [{ side: "north", at: 55, width: 3, block: "spruce_door" }] });
});
b.part("roof", () => {
  b.corbels({ rect: HALL, y: FY + 10, block: "spruce_stairs", style: "bracket", tiers: 2, every: 4, rafters: true });
  b.roof({ rect: HALL, y: FY + 13, type: "irimoya", style: "japanese", overhang: 7, cornerLift: 3,
    material: "hiwada", fascia: "stripped_dark_oak_log", rafters: true, ridge: "x",
    gable: { style: "kitsure", block: "dark_oak_planks", batten: "spruce_planks" } });
  // hanging lanterns along front eave
  for (const x of [48, 56, 64]) { b.set([x, FY + 10, 39], "chain"); b.set([x, FY + 9, 39], "lantern", { hanging: "true" }); }
});

b.groundCover({ rect: [[24, 16], [90, 80]], density: 0.15 });
