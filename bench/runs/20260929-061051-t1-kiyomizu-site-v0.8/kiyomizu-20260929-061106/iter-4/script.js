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
const NUKI = "spruce_slab";
const RED = "red_terracotta";

// ---- site prep ----
b.clearVegetation({ rect: [[42, 12], [109, 62]], margin: 2 });
// shallow trim of the high SW corner so the floor clears the ground (<= 3 blocks)
b.excavate({ rect: [[HX0, HZ0], [HX1, HZ1]], y: FLOOR - 1, blend: 5 });
// stone kidan under the hall, set back from the veranda edge; its height follows the ground
b.part("kidan", () => {
  b.foundation({ rect: [[HX0 + 2, HZ0 + 3], [HX1 - 3, HZ1 - 2]], top: FLOOR - 1, maxGap: 11,
    block: mix({ stone_bricks: 4, mossy_stone_bricks: 1, cracked_stone_bricks: 1 }) });
});

// ---- kakezukuri pillar grid ----
const xsHall = range(HX0, HX1 - 1, 5);          // 50..100 (2x2 pillars)
const xsStage = range(SX0, SX1 - 1, 5);         // 60..90
const zsHall = range(HZ0, HZ1 - 1, 5);          // 28..53
const hiSkip = [];                              // grid points where the ground reaches the floor
for (const x of xsHall) for (const z of zsHall) {
  const g = Math.max(siteY(x, z), siteY(x + 1, z), siteY(x, z + 1), siteY(x + 1, z + 1));
  if (g >= FLOOR - 2) hiSkip.push([x, z]);
}
let pillars = [];
b.part("kakezukuri", () => {
  const st = b.pillarGrid({ xs: xsStage, zs: [18, 23], top: FLOOR - 1, block: WOOD, size: 2, base: "polished_andesite" });
  const hl = b.pillarGrid({ xs: xsHall, zs: zsHall, top: FLOOR - 1, block: WOOD, size: 2, base: "polished_andesite", skip: hiSkip });
  const wg = [[50, 55], [95, 100]].flatMap(xs => b.pillarGrid({ xs, zs: [18, 23], top: FLOOR - 1, block: WOOD, size: 2, base: "polished_andesite" }));
  pillars = st.concat(hl, wg);
  // the site terrain is a thin shell: give every pillar foot solid rock beneath it
  // (each cell of a 2x2 pillar stops at its own ground; rock restored below, rock plugged under the foot)
  for (const p of pillars) for (let dx = 0; dx < p.size; dx++) for (let dz = 0; dz < p.size; dz++) {
    const x = p.x + dx, z = p.z + dz, g = siteY(x, z);
    const foot = Math.max(p.bottom, Math.min(g, p.top));
    b.asTerrain(() => {
      for (let y = p.bottom; y < foot; y++) b.set([x, y, z], "stone");
      for (let y = p.bottom - 1; y >= p.bottom - 4 && b.isEmpty([x, y, z]); y--) b.set([x, y, z], "stone");
    });
    if (foot > p.bottom && foot < p.top) b.set([x, foot, z], "polished_andesite");
  }
  const NUKI_Y = range(57, 97, 5);
  b.tieBeams({ pillars, levels: NUKI_Y, block: NUKI, extend: 0 });
  // ties that ran through the hollow inside of the hill: remove
  for (let x = HX0 - 2; x <= HX1 + 2; x++) for (let z = SZ0 - 2; z <= HZ1 + 2; z++) for (const y of NUKI_Y)
    if (y <= siteY(x, z) && (b.get([x, y, z]) || "").includes(NUKI)) b.set([x, y, z], null);
  // short struts (tsuka) from the lowest tie down to the slope where it hangs 3..8 blocks up
  for (let x = HX0; x <= HX1; x++) for (let z = SZ0; z <= HZ1; z++) {
    let lo = null;
    for (let y = 50; y < FLOOR; y++) if (b.isBuilt([x, y, z])) { lo = y; break; }
    if (lo === null || !(b.get([x, lo, z]) || "").includes(NUKI)) continue;
    const g = siteY(x, z), gap = lo - g - 1;
    if (gap >= 3 && gap <= 8) b.fill([x, g + 1, z], [x, lo - 1, z], "spruce_fence");
  }
  b.tieBeams({ pillars, levels: [FLOOR - 1], block: "spruce_planks", extend: 0 });
});

// ---- stage ----
b.part("stage", () => {
  b.floor({ rect: [[SX0, SZ0], [SX1, HZ0 - 1]], y: FLOOR, block: "spruce_planks", pattern: "stripes-z", alt: "stripped_spruce_wood", every: 1 });
  b.fill([SX0, FLOOR - 1, SZ0], [SX1, FLOOR - 1, SZ0], "stripped_spruce_log");
  b.railing({ path: [[SX0, HZ0 - 1], [SX0, SZ0], [SX1, SZ0], [SX1, HZ0 - 1]], y: FLOOR + 1,
    style: "balustrade", block: "spruce_fence", cap: "spruce_slab", post: "stripped_spruce_log", every: 5 });
});

// ---- wing corridors (yokuro) at the hall ends, clear of the stage ----
b.part("wings", () => {
  for (const [x0, x1, outer] of [[50, 56, 50], [95, 101, 101]]) {
    b.floor({ rect: [[x0, 18], [x1, HZ0 - 1]], y: FLOOR, block: "spruce_planks" });
    for (const x of [x0, x1 - 1]) b.pillar({ at: [x, 18], bottom: FLOOR + 1, top: FLOOR + 6, block: WOOD, size: 2 });
    b.beam([x0, FLOOR + 6, 18], [x1, FLOOR + 6, 18], RED);
    b.beam([outer, FLOOR + 6, 18], [outer, FLOOR + 6, HZ0 - 1], RED);
    const inner = outer === 50 ? x1 : x0;
    b.railing({ path: [[inner, HZ0 - 1], [inner, 18], [outer, 18], [outer, HZ0 - 1]], y: FLOOR + 1, block: "mangrove_fence", cap: "mangrove_slab" });
    b.roof({ rect: [[x0, 18], [x1, HZ0]], y: FLOOR + 7, type: "irimoya", ridge: "z", style: "japanese", pitch: 0.8,
      overhang: 2, cornerLift: 1, material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log" });
  }
});

// ---- hall ----
b.part("hall", () => {
  b.floor({ rect: [[HX0, HZ0], [HX1, HZ1]], y: FLOOR, block: "spruce_planks" });
  // veranda posts (red lacquer accents on the facade)
  for (const x of xsHall) for (const z of [HZ0, HZ1 - 1]) b.pillar({ at: [x, z], bottom: FLOOR + 1, top: WALL_TOP + 1, block: WOOD, size: 2 });
  for (const z of range(HZ0 + 5, HZ1 - 6, 5)) for (const x of [HX0, HX1 - 1]) b.pillar({ at: [x, z], bottom: FLOOR + 1, top: WALL_TOP + 1, block: WOOD, size: 2 });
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
    windows: { every: 10, width: 3, height: 5, sill: 2, offset: 6, style: "shitomi", block: "spruce_trapdoor", frame: "dark_oak_planks" },
    doors: [{ side: "north", at: 75, width: 4 }] });
  // veranda railings on sides and rear
  b.railing({ path: [[SX0 - 1, HZ0], [HX0, HZ0], [HX0, HZ1], [HX1, HZ1], [HX1, HZ0], [SX1 + 1, HZ0]], y: FLOOR + 1,
    block: "mangrove_fence", cap: "mangrove_slab" });
  b.corbels({ rect: [[HX0, HZ0], [HX1, HZ1]], y: WALL_TOP - 1, block: "spruce_stairs", style: "bracket", tiers: 2, every: 5, rafters: true });
  b.roof({ rect: [[HX0, HZ0], [HX1, HZ1]], y: WALL_TOP + 2, type: "irimoya", ridge: "x", style: "japanese", pitch: 0.8,
    overhang: 5, cornerLift: 2, material: "hiwada", gableBlock: "dark_oak_planks", fascia: "stripped_dark_oak_log", rafters: true });
});

// ---- lanterns under the front eave ----
for (const x of [62, 72, 79, 89]) { b.set([x, WALL_TOP - 1, HZ0 - 1], "chain"); b.set([x, WALL_TOP - 2, HZ0 - 1], "lantern"); }

// ---- maples and cherries on the flanking slopes (kept out of the view onto the stage) ----
b.forest({ rect: [[34, 8], [118, 40]], count: 22, kinds: { maple: 3, cherry: 2, oak: 1 }, minDist: 6,
  avoid: [[[56, 0], [96, 27]], [[44, 14], [108, 62]]], seed: 7, mask: (x, z) => (siteY(x, z) > 64 ? 1 : 0) });

// ---- ground cover near the building ----
b.groundCover({ rect: [[40, 10], [112, 66]], density: 0.12 });
