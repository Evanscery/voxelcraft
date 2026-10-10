// Kiyomizu-dera Hondo + Butai on mountain-1. Faces north (downhill, over the lake).
// 1 cell = 0.5 m. Floor level y=105.
const b = build();
const F = 105;                       // floor block y (hall + stage)
const HALL = [[53, 38], [102, 67]];  // 50 x 30  (25 m x 15 m)
const WALL = [[56, 41], [99, 64]];   // inner wall line (3-cell ambulatory)
const STAGE = [[59, 20], [96, 37]];  // 38 x 18  (19 m x 9 m)
const XS = [53, 59, 65, 71, 77, 83, 89, 95, 101];
const WOOD = "stripped_spruce_log", NUKI = "spruce_planks", RED = "red_concrete";

// --- site prep: clear trees inside footprint (whole trees only)
b.clearVegetation({ rect: [[50, 17], [105, 70]], margin: 2 });

// --- stone podium where the ground is close to the floor (uphill / west side)
// rear two-thirds of the hall sit on a stone podium (ishigaki); front rows + stage stay on stilts
const STONE = b.mix({ stone_bricks: 4, mossy_stone_bricks: 1, cracked_stone_bricks: 1 });
b.foundation({ rect: [[53, 48], [102, 67]], top: F - 1, block: STONE, maxGap: 16 });
b.foundation({ rect: [[53, 38], [57, 47]], top: F - 1, block: STONE, maxGap: 16 });
b.foundation({ rect: [[98, 38], [102, 47]], top: F - 1, block: STONE, maxGap: 16 });
b.foundation({ rect: HALL, top: F - 1, block: STONE, maxGap: 3 });

// --- kakezukuri pillar grid: stage (3 rows) + hall (6 rows)
let pillars = [];
b.part("pillars", () => {
  const stageP = b.pillarGrid({ xs: XS.slice(1, 8), zs: [20, 26, 32], top: F - 1, size: 2, block: WOOD, base: "polished_andesite", baseHeight: 2 });
  const hallP = b.pillarGrid({ xs: XS, zs: [38, 44, 50, 56, 62, 66], top: F - 1, size: 2, block: WOOD, base: "polished_andesite", baseHeight: 1,
    seat: "auto", floorY: F, seatBlock: "stone_bricks" });
  pillars = stageP.concat(hallP);
  // nuki: horizontal ties in both directions every 6 cells (3 m)
  b.tieBeams({ pillars, levels: [100, 94, 88, 82, 76, 70], block: NUKI, extend: 1 });
  // heavy floor beams right under the boards
  b.tieBeams({ pillars, levels: [F - 1], block: "stripped_dark_oak_log", extend: 0 });
});

// --- stage
b.part("stage", () => {
  b.floor({ rect: STAGE, y: F, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  // vermilion-free natural edge beam, red accent on the floor fascia
  b.fill([59, F - 1, 20], [96, F - 1, 20], "stripped_dark_oak_log");
  b.railing({ path: [[59, 37], [59, 20], [96, 20], [96, 37]], y: F + 1, block: "spruce_fence", style: "balustrade", cap: "spruce_slab", post: "stripped_spruce_log", every: 6 });
});

// --- hall
b.part("hall", () => {
  b.floor({ rect: HALL, y: F, block: "spruce_planks", pattern: "border", alt: "stripped_spruce_wood" });
  // walls: white plaster with dark frame, shitomi lattice
  b.room({ rect: WALL, y: F + 1, height: 10, wall: "white_concrete",
    plinth: { block: "dark_oak_planks" }, kasagi: { block: "dark_oak_planks" },
    frame: { block: "stripped_spruce_log", every: 6, beams: false },
    windows: { every: 6, width: 4, height: 6, sill: 1, offset: 1, style: "shitomi", block: "spruce_trapdoor", frame: "dark_oak_planks" },
    doors: [{ side: "north", at: 77, width: 4 }] });
  // outer colonnade (vermilion on the front, natural wood elsewhere)
  for (let x = 53; x <= 101; x += 6) {
    b.pillar({ at: [x, 38], bottom: F + 1, top: F + 14, block: RED });
    b.pillar({ at: [x, 67], bottom: F + 1, top: F + 14, block: WOOD });
  }
  for (let z = 44; z <= 62; z += 6) {
    b.pillar({ at: [53, z], bottom: F + 1, top: F + 14, block: WOOD });
    b.pillar({ at: [102, z], bottom: F + 1, top: F + 14, block: WOOD });
  }
  b.pillar({ at: [102, 38], bottom: F + 1, top: F + 14, block: RED });
  b.pillar({ at: [102, 67], bottom: F + 1, top: F + 14, block: WOOD });
  // head tie beam (kashiranuki), vermilion
  b.beam([53, F + 11, 38], [102, F + 11, 38], RED);
  b.beam([53, F + 11, 67], [102, F + 11, 67], "stripped_dark_oak_log");
  b.beam([53, F + 11, 38], [53, F + 11, 67], "stripped_dark_oak_log");
  b.beam([102, F + 11, 38], [102, F + 11, 67], "stripped_dark_oak_log");
  // veranda railing around the hall (except the stage opening)
  b.railing({ path: [[59, 38], [53, 38], [53, 67], [102, 67], [102, 38], [96, 38]], y: F + 1, block: "spruce_fence", cap: "spruce_slab" });
  // brackets + roof
  b.corbels({ rect: HALL, y: F + 12, block: "dark_oak_stairs", style: "bracket", tiers: 2, every: 6, rafters: true });
  b.roof({ rect: HALL, y: F + 15, type: "irimoya", style: "japanese", overhang: 7, cornerLift: 2,
    material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log", rafters: true });
  // lanterns along the front eave
  for (let x = 59; x <= 96; x += 6) b.set([x, F + 10, 37], "lantern", { hanging: "true" });
});

// --- light ground cover around the base
b.groundCover({ rect: [[44, 12], [112, 76]], density: 0.12 });
