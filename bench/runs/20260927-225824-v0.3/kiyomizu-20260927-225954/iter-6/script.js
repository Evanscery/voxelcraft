// Kiyomizu-dera Hondo + Butai. 1 block = 0.5 m. +z = south (downhill).
const b = build();

// ---------- Terrain: flat summit (y=40) → short rocky cliff → steep slope → valley floor ----------
const H = (x, z) => {
  const zo = fbm(x, 7, 16, 3, 5) * 7;                              // meandering cliff line (0..7)
  const drop = 10 + 4 * noise(x, 3, 11);                           // scarp height varies along the ridge
  const cliff = drop * smoothstep(44 + zo, 50 + zo, z);            // rocky scarp below the hall
  const slope = (28 - drop) * smoothstep(50 + zo * 0.6, 84, z);
  const valley = 2 * smoothstep(84, 115, z);
  const n = (fbm(x, z, 22) - 0.5) * 7 * smoothstep(46, 58, z);   // no noise on the summit
  const ridge = 3 * (smoothstep(20, 0, x) + smoothstep(100, 119, x)) * smoothstep(44, 60, z);
  return 40 - cliff - slope - valley + n + ridge;
};
b.terrain({ rect: [[0, 0], [119, 119]], height: H });

// ---------- Palette ----------
const POST = "stripped_oak_log";
const NUKI = "spruce_slab";
const FLOOR = "spruce_planks";
const WALL = "white_concrete";
const RED = "red_concrete";

// ---------- Kakezukuri pillar grid ----------
const XS = [28, 35, 42, 49, 56, 62, 69, 76, 83, 90];   // symmetric about x=59.5 (size-2 posts)
const STAGE_XS = XS.filter(x => x >= 42 && x <= 76);
const hallRows = b.pillarGrid({ xs: XS, zs: [46, 52, 58], top: 40, block: POST, size: 2 });
const midRows = b.pillarGrid({ xs: XS, zs: [64, 70], top: 40, block: POST, size: 2 });   // stage + side wings
const stageRows = b.pillarGrid({ xs: STAGE_XS, zs: [77], top: 40, block: POST, size: 2 });
const allPosts = hallRows.concat(midRows, stageRows);
// stone footings (soseki) where each post meets the slope
for (const p of allPosts) b.fill([p.x - 1, p.bottom + 1, p.z - 1], [p.x + 2, p.bottom + 1, p.z + 2], "polished_andesite", { onlyEmpty: true });
// nuki: horizontal ties every 5 blocks, in both directions; top level doubles as the floor girder
b.tieBeams({ pillars: allPosts, levels: [16, 21, 26, 31, 36], block: NUKI, extend: 1, dirs: ["x", "z"] });
b.tieBeams({ pillars: allPosts, levels: [40], block: POST, extend: 0, dirs: ["x", "z"] });

// ---------- Hall platform ----------
b.foundation({ rect: [[27, 19], [92, 45]], top: 40, block: "stone_bricks" });
b.floor({ rect: [[27, 19], [92, 60]], y: 41, block: FLOOR });
b.floor({ rect: [[27, 61], [41, 72]], y: 41, block: FLOOR });
b.floor({ rect: [[78, 61], [92, 72]], y: 41, block: FLOOR });
// veranda railing around hall + wings (south side opens onto the stage)
b.railing({ path: [[41, 72], [27, 72], [27, 19], [92, 19], [92, 72], [78, 72]], y: 42, block: "spruce_fence", cap: "spruce_slab" });

// fill the gap between a wall top and the roof underside (attic / kokabe), so the roof bears on the walls
const closeAttic = (rect, y0) => {
  const [[x1, z1], [x2, z2]] = rect;
  for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
    if (x !== x1 && x !== x2 && z !== z1 && z !== z2) continue;
    for (let y = y0; y < y0 + 25; y++) { if (b.get([x, y, z])) break; b.set([x, y, z], WALL); }
  }
};

// ---------- Hall body ----------
b.room({
  rect: [[31, 23], [88, 56]], y: 42, height: 10, wall: WALL,
  frame: { block: RED, every: 6 },
  doors: [{ side: "south", at: 59, width: 4, block: "spruce_door" }],
});
// south facade: dark lattice shutters (shitomido) in the lower half between posts
for (let x = 32; x <= 87; x++) {
  if ((x - 31) % 6 === 0) continue;
  if (x >= 57 && x <= 62) continue;
  b.fill([x, 43, 56], [x, 47, 56], "spruce_trapdoor[facing=south,half=top,open=true]");
}
b.corbels({ rect: [[31, 23], [88, 56]], y: 50, block: "spruce_stairs", depth: 2, every: 3 });

// ---------- Irimoya roof (hiwadabuki) ----------
b.roof({
  rect: [[31, 23], [88, 56]], y: 52, type: "irimoya", ridge: "x",
  pitch: 0.8, curve: 0.5, overhang: 6, cornerLift: 2,
  material: "dark_oak", fascia: "stripped_spruce_log", gableBlock: "dark_oak_planks",
  ridgeHeight: 1, ridgeEnds: 2,
});
closeAttic([[31, 23], [88, 56]], 52);

// ---------- Yokuro: side wings flanking the stage, with lower irimoya roofs ----------
b.symmetric({ axis: "x", center: 59.5 }, b => {
  b.room({ rect: [[28, 62], [40, 71]], y: 42, height: 7, wall: WALL, frame: { block: RED, every: 4 } });
  for (let x = 29; x <= 39; x++) {
    if ((x - 28) % 4 === 0) continue;
    b.fill([x, 43, 71], [x, 46, 71], "spruce_trapdoor[facing=south,half=top,open=true]");
  }
  b.corbels({ rect: [[28, 62], [40, 71]], y: 47, block: "spruce_stairs", depth: 2, every: 2 });
  b.roof({
    rect: [[28, 62], [40, 71]], y: 49, type: "irimoya", ridge: "z",
    pitch: 0.8, curve: 0.45, overhang: 3, cornerLift: 1,
    material: "dark_oak", fascia: "stripped_spruce_log", gableBlock: "dark_oak_planks",
  });
});
closeAttic([[28, 62], [40, 71]], 49);
closeAttic([[79, 62], [91, 71]], 49);

// ---------- Butai (stage) ----------
b.deck({ rect: [[42, 61], [77, 79]], y: 41, block: FLOOR, railing: false, edge: POST });
b.railing({ path: [[42, 73], [42, 79], [77, 79], [77, 73]], y: 42, block: "spruce_fence", cap: "spruce_slab" });

// hanging lanterns under the south eave
b.symmetric({ axis: "x", center: 59.5 }, b => {
  for (const x of [37, 49]) { b.set([x, 51, 58], "iron_chain"); b.set([x, 50, 58], "lantern", { hanging: true }); }
});

// ---------- Vegetation ----------
const avoid = [[[24, 16], [95, 82]]];
b.forest({ rect: [[2, 2], [117, 14]], count: 14, kinds: { oak: 2, spruce: 1, maple: 1 }, minDist: 7, seed: 3 });
b.forest({ rect: [[2, 46], [117, 117]], count: 45, kinds: { oak: 3, cherry: 2, maple: 1 }, minDist: 7, avoid, seed: 7 });
b.forest({ rect: [[4, 44], [21, 84]], count: 6, kinds: { oak: 2, cherry: 1, spruce: 1 }, minDist: 6, seed: 21 });
b.forest({ rect: [[98, 44], [115, 84]], count: 6, kinds: { oak: 2, cherry: 1, spruce: 1 }, minDist: 6, seed: 23 });
b.forest({ rect: [[2, 15], [22, 45]], count: 5, kinds: { oak: 1, cherry: 1 }, minDist: 7, seed: 11 });
b.forest({ rect: [[97, 15], [117, 45]], count: 5, kinds: { oak: 1, cherry: 1 }, minDist: 7, seed: 13 });

// undergrowth on the slope (grass, ferns, azalea bushes) — only on exposed grass, never on the building
for (let x = 2; x <= 117; x++) for (let z = 46; z <= 117; z++) {
  const r = rand(x, 0, z);
  if (r > 0.09) continue;
  const gy = groundY(x, z, 60);
  if (gy === null || b.get([x, gy, z]) !== "grass_block" || !b.isEmpty([x, gy + 1, z])) continue;
  const kind = r < 0.012 ? "flowering_azalea" : r < 0.025 ? "azalea" : r < 0.05 ? "fern" : "short_grass";
  b.set([x, gy + 1, z], kind);
}
