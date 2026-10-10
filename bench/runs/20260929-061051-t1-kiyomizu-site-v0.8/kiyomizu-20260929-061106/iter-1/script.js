// Kiyomizu-dera Hondo + Butai on mountain-1
// Site: north-facing ridge (x 50..101, z 16..54). Hall on gentle top (ground 96..105),
// stage projects north over the steep slope toward the lake. 1 block = 0.5 m.
const b = build();

const FLOOR = 102;               // hall + stage floor level
const HX0 = 50, HX1 = 101;       // hall (incl. veranda) x
const HZ0 = 28, HZ1 = 54;        // hall z (north = front)
const SX0 = 60, SX1 = 91;        // stage x
const SZ0 = 16;                  // stage front edge
const WALL = [[54, 31], [97, 51]];  // inner hall walls
const WALL_TOP = 113;

const WOOD = "stripped_spruce_log";
const NUKI = "spruce_planks";
const RED = "red_terracotta";

// ---- site prep ----
b.clearVegetation({ rect: [[42, 12], [109, 62]], margin: 2 });
// shallow trim of the high SW corner so the floor clears the ground (<= 3-4 blocks)
b.excavate({ rect: [[HX0, HZ0], [HX1, HZ1]], y: FLOOR - 1, blend: 5 });

// ---- kakezukuri pillar grid ----
const xsHall = range(HX0, HX1 - 1, 5);          // 50..100 (2x2 pillars)
const xsStage = range(SX0, SX1 - 1, 5);         // 60..90
let pillars = [];
b.part("kakezukuri", () => {
  const st = b.pillarGrid({ xs: xsStage, zs: [18, 23], top: FLOOR - 1, block: WOOD, size: 2, base: "polished_andesite" });
  const hl = b.pillarGrid({ xs: xsHall, zs: range(HZ0, HZ1 - 1, 5), top: FLOOR - 1, block: WOOD, size: 2,
    base: "polished_andesite", seat: "auto", floorY: FLOOR, seatBlock: "stone_bricks", seatMax: 4 });
  pillars = st.concat(hl);
  b.tieBeams({ pillars, levels: range(56, 96, 5), block: NUKI, extend: 1 });
  b.tieBeams({ pillars, levels: [FLOOR - 1], block: "spruce_planks", extend: 0 });
});

// ---- stage ----
b.part("stage", () => {
  b.floor({ rect: [[SX0, SZ0], [SX1, HZ0 - 1]], y: FLOOR, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  b.fill([SX0, FLOOR - 1, SZ0], [SX1, FLOOR - 1, SZ0], "stripped_spruce_log");
  b.railing({ path: [[SX0, HZ0 - 1], [SX0, SZ0], [SX1, SZ0], [SX1, HZ0 - 1]], y: FLOOR + 1,
    style: "balustrade", block: "spruce_fence", cap: "spruce_slab", post: "stripped_spruce_log", every: 5 });
});

// ---- hall ----
b.part("hall", () => {
  b.floor({ rect: [[HX0, HZ0], [HX1, HZ1]], y: FLOOR, block: "spruce_planks" });
  // veranda posts (red lacquer accents on the facade)
  for (const x of xsHall) for (const z of [HZ0, HZ1 - 1]) b.pillar({ at: [x, z], bottom: FLOOR + 1, top: WALL_TOP + 1, block: RED, size: 2 });
  for (const z of range(HZ0 + 5, HZ1 - 6, 5)) for (const x of [HX0, HX1 - 1]) b.pillar({ at: [x, z], bottom: FLOOR + 1, top: WALL_TOP + 1, block: RED, size: 2 });
  // head beams tying the veranda posts
  for (const y of [WALL_TOP, WALL_TOP - 1]) {
    b.beam([HX0, y, HZ0], [HX1, y, HZ0], y === WALL_TOP ? "dark_oak_planks" : RED, { onlyEmpty: true });
    b.beam([HX0, y, HZ1], [HX1, y, HZ1], y === WALL_TOP ? "dark_oak_planks" : RED, { onlyEmpty: true });
    b.beam([HX0, y, HZ0], [HX0, y, HZ1], y === WALL_TOP ? "dark_oak_planks" : RED, { onlyEmpty: true });
    b.beam([HX1, y, HZ0], [HX1, y, HZ1], y === WALL_TOP ? "dark_oak_planks" : RED, { onlyEmpty: true });
  }
  b.room({ rect: WALL, y: FLOOR + 1, height: WALL_TOP - FLOOR - 1, wall: "white_concrete",
    plinth: { block: "dark_oak_planks" }, kasagi: { block: "dark_oak_planks" },
    frame: { block: WOOD, every: 5, beams: false },
    windows: { every: 5, width: 3, height: 6, sill: 2, offset: 1, style: "shitomi", block: "spruce_trapdoor", frame: "dark_oak_planks" },
    doors: [{ side: "north", at: 75, width: 4 }] });
  // veranda railings on sides and rear
  b.railing({ path: [[SX0 - 1, HZ0], [HX0, HZ0], [HX0, HZ1], [HX1, HZ1], [HX1, HZ0], [SX1 + 1, HZ0]], y: FLOOR + 1,
    block: "spruce_fence", cap: "spruce_slab" });
  b.corbels({ rect: [[HX0, HZ0], [HX1, HZ1]], y: WALL_TOP - 1, block: "spruce_stairs", style: "bracket", tiers: 2, every: 5, rafters: true });
  b.roof({ rect: [[HX0, HZ0], [HX1, HZ1]], y: WALL_TOP + 2, type: "irimoya", ridge: "x", style: "japanese", pitch: 0.8,
    overhang: 5, cornerLift: 2, material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log", rafters: true });
});

// ---- lanterns under the front eave ----
for (const x of [62, 72, 79, 89]) { b.set([x, WALL_TOP - 1, HZ0 - 1], "chain"); b.set([x, WALL_TOP - 2, HZ0 - 1], "lantern"); }

// ---- ground cover near the building ----
b.groundCover({ rect: [[40, 10], [112, 66]], density: 0.12 });
