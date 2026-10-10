// 清水寺 本堂 + 清水の舞台 on mountain-1
// 1 block = 0.5 m. Hondo faces north (downhill, lake view); stage projects north over the steep slope.
const FY = 107;                 // floor level (hondo + stage)
const PT = FY - 1;              // top of substructure pillars
// hondo column grid (5 blocks = 2.5 m)
const HX = range(49, 104, 5);   // 12 columns, 56 wide (28 m)
const HZ = range(37, 67, 5);    // 7 rows, 31 deep (15.5 m)
// stage grid
const SX = range(64, 89, 5);    // 6 columns
const SZ = range(17, 32, 5);    // 4 rows
// 翼廊 wings flanking the stage (mirror about x=76.5)
const WX = [54, 59, 94, 99];
const WZ = [22, 27, 32];

const WOOD = "stripped_oak_log";   // weathered keyaki: lighter than the near-black roof
const NUKI = "stripped_oak_log";
const FLOOR = "oak_planks";
const RED = "red_concrete";
const WHITE = "white_concrete";

// ---------- site prep ----------
b.clearVegetation({ rect: [[40, 12], [113, 76]], margin: 2 });
// only trim the few columns under the hondo that rise above the crawl space
b.excavate({ rect: [[47, 35], [106, 69]], y: PT - 1, blend: 3 });

// ---------- kakezukuri substructure ----------
const pillars = [];
// pillar that keeps going down if its foot lands on a terrain overhang
const post = (x, z) => {
  const p = b.pillar({ at: [x, z], top: PT, block: WOOD, base: "polished_andesite" });
  let y = p.bottom - 1;
  if (!b.isEmpty([x, y, z])) return p;
  b.set([x, p.bottom, z], WOOD);
  while (y > 20 && b.isEmpty([x, y, z])) b.set([x, y--, z], WOOD);
  b.set([x, y + 1, z], "polished_andesite");
  p.bottom = y + 1;
  return p;
};
for (const x of HX) for (const z of HZ) {
  pillars.push(post(x, z));
}
for (const x of SX) for (const z of SZ) {
  pillars.push(post(x, z));
}
for (const x of WX) for (const z of WZ) {
  pillars.push(post(x, z));
}
// stone kidan (基壇) where the ground rises close to the floor (uphill/south-west bays)
const stoneBase = mix({ stone_bricks: 5, mossy_stone_bricks: 1, cracked_stone_bricks: 1 });
for (let i = 0; i < HX.length - 1; i++) for (let j = 0; j < HZ.length - 1; j++) {
  const x0 = HX[i], x1 = HX[i + 1], z0 = HZ[j], z1 = HZ[j + 1];
  let gap = 0;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) gap = Math.max(gap, PT - siteY(x, z));
  if (gap <= 6) b.foundation({ rect: [[x0, z0], [x1, z1]], top: PT - 1, block: stoneBase });
}
// floor beams (大引) + nuki layers
b.tieBeams({ pillars, levels: [PT], block: "spruce_planks", extend: 0 });
b.tieBeams({ pillars, levels: [PT - 6, PT - 12, PT - 18, PT - 24, PT - 30, PT - 36], block: NUKI, extend: 1 });

// ---------- floors ----------
b.floor({ rect: [[47, 35], [106, 69]], y: FY, block: FLOOR, pattern: "stripes-x", alt: "stripped_oak_wood", every: 2 });
b.floor({ rect: [[63, 16], [90, 34]], y: FY, block: FLOOR, pattern: "stripes-z", alt: "stripped_oak_wood", every: 2 });
// edge fascia under the stage floor
b.railing({ path: [[63, 34], [63, 16], [90, 16], [90, 34]], y: FY + 1, style: "balustrade", block: "spruce_fence", cap: "spruce_slab", every: 5 });
b.railing({ path: [[51, 35], [47, 35], [47, 69], [106, 69], [106, 35], [102, 35]], y: FY + 1, style: "balustrade", block: "spruce_fence", cap: "spruce_slab", every: 5 });

// ---------- hondo body ----------
const WB = FY + 1, WT = FY + 13;        // column 106..118
// outer column ring
for (const x of HX) for (const z of [37, 67]) b.pillar({ at: [x, z], bottom: WB, top: WT, block: z === 37 ? RED : WOOD });
for (const z of HZ) for (const x of [49, 104]) b.pillar({ at: [x, z], bottom: WB, top: WT, block: WOOD });
// side & back walls on the ring: white plaster with wood nageshi bands
const wallBlock = (x, y, z) => (y === WB || y === WB + 1) ? "spruce_planks" : (y === WB + 6) ? RED : (y === WT - 1) ? "stripped_spruce_wood" : WHITE;
b.fill([49, WB, 38], [49, WT, 66], wallBlock, { onlyEmpty: true });
b.fill([104, WB, 38], [104, WT, 66], wallBlock, { onlyEmpty: true });
b.fill([50, WB, 67], [103, WT, 67], wallBlock, { onlyEmpty: true });
// front: open raido (礼堂) between z=37 and z=42, lattice shitomi wall at z=42
const shitomi = (x, y, z) => (y <= WB + 1) ? "spruce_planks" : (y >= WT - 2) ? WHITE : (y % 3 === 0 ? "stripped_spruce_wood" : "dark_oak_planks");
b.fill([50, WB, 42], [103, WT, 42], shitomi);
for (const x of HX) b.pillar({ at: [x, 42], bottom: WB, top: WT, block: WOOD });
// head beams (頭貫) in vermilion
b.beam([49, WT, 37], [104, WT, 37], RED);
b.beam([49, WT, 67], [104, WT, 67], RED);
b.beam([49, WT, 37], [49, WT, 67], RED);
b.beam([104, WT, 37], [104, WT, 67], RED);
b.beam([49, WT, 42], [104, WT, 42], RED);
// fill the roof void above walls
b.fill([50, WT + 1, 38], [103, WT + 1, 66], "spruce_planks");

// brackets + roof
b.corbels({ rect: [[49, 37], [104, 67]], y: WT - 1, block: "spruce_stairs", depth: 3, every: 5, style: "bracket" });
// 翼廊: small halls on both sides of the stage, gable facing the valley, roofs tucked under the main eave
b.symmetric({ axis: "x", center: 76.5 }, b => {
  b.floor({ rect: [[52, 21], [62, 36]], y: FY, block: FLOOR });
  b.railing({ path: [[52, 36], [52, 21], [62, 21]], y: FY + 1, style: "balustrade", block: "spruce_fence", cap: "spruce_slab", every: 5 });
  const wt = FY + 6;
  for (const x of [53, 60]) for (const z of [25, 30, 35]) b.pillar({ at: [x, z], bottom: WB, top: z >= 35 ? WT : wt, block: x === 60 ? RED : WOOD });
  // outer wall (west) and valley-end wall: white plaster, wooden sill
  const ww = (x, y, z) => (y <= WB) ? "spruce_planks" : (y === wt - 1) ? RED : WHITE;
  b.fill([53, WB, 26], [53, wt, 36], ww, { onlyEmpty: true });
  b.fill([54, WB, 25], [59, wt, 25], (x, y, z) => (y >= WB + 2 && y <= WB + 4 && x >= 55 && x <= 58) ? "dark_oak_planks" : ww(x, y, z), { onlyEmpty: true });
  b.beam([60, wt, 25], [60, wt, 36], RED);
  b.beam([53, wt, 25], [60, wt, 25], RED);
  b.fill([54, wt + 1, 26], [59, wt + 1, 36], "spruce_planks");
  // walls rise to meet the main eave where the wing runs under it
  b.fill([53, wt + 1, 32], [53, WT - 4, 36], WHITE, { onlyEmpty: true });
  b.roof({ rect: [[53, 25], [60, 31]], y: wt + 1, type: "irimoya", ridge: "z", style: "japanese", overhang: 2, cornerLift: 1,
    material: "dark_oak", gableBlock: "spruce_planks", fascia: "stripped_spruce_log", rafters: true });
});

b.roof({ rect: [[49, 37], [104, 67]], y: WT + 1, type: "irimoya", style: "japanese", overhang: 8, cornerLift: 2,
  // concave hiwada profile: gentle eaves, steadily steepening toward the ridge
  segs: [2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  material: "dark_oak", gableBlock: "spruce_planks", fascia: "stripped_spruce_log", rafters: true });

// hide any wing wall blocks that poke through the main eave
for (const [xa, xb] of [[51, 63], [90, 102]]) for (let x = xa; x <= xb; x++) for (let z = 20; z <= 40; z++) for (let y = FY + 7; y <= WT + 8; y++) {
  if (b.get([x, y, z]) === WHITE && b.isEmpty([x, y + 1, z])) { log("poke", x, y, z); b.set([x, y, z], "dark_oak_planks"); }
}
// lanterns in the raido
for (const x of [59, 74, 79, 94]) b.set([x, WT, 39], "lantern", { hanging: "true" });
