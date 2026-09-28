// 清水寺 本堂 + 清水の舞台  (1 block = 0.5 m)
const F = 32;                 // main floor level (hondo + stage)
const WOOD = "stripped_spruce_log";
const NUKI = "spruce_planks";
const VERM = "red_concrete";
const WHITE = "white_concrete";

// ---------- terrain: flat hilltop in the north, steep south-facing slope ----------
const H = (x, z) => {
  let base = 30 - 21 * smoothstep(46, 68, z) - 5 * smoothstep(66, 92, z);
  // terraced rock bands on the steep part (risers become exposed cliff)
  const q = base / 5, f = q - Math.floor(q);
  const terr = (Math.floor(q) + smoothstep(0.6, 1, f)) * 5;
  const w = smoothstep(0.25, 0.5, fbm(x, z, 16, 3, 7)) * (smoothstep(46, 52, z) - smoothstep(68, 76, z));
  let h = lerp(base, terr, w);
  const s1 = smoothstep(44, 90, z);
  h += Math.pow((x - 58.5) / 56, 2) * 8 * s1;          // valley: flanks stay higher
  h += (fbm(x, z, 20) - 0.5) * (1.5 + 3 * s1);
  h += (1 - smoothstep(0, 14, z)) * 3;                 // mountain rising behind
  const edge = Math.min(x - 4, 113 - x, z, 96 - z);
  h -= 3 * (1 - smoothstep(0, 7, edge));
  const flank = Math.max(smoothstep(98, 113, x), 1 - smoothstep(4, 19, x));
  h -= 10 * flank * (1 - smoothstep(40, 64, z));       // hilltop falls away east & west               // soften the sand-table edge
  return h;
};
b.terrain({ rect: [[4, 0], [113, 96]], height: H });

// stone plinth of the hondo on the hilltop
b.foundation({ rect: [[24, 10], [93, 41]], top: F - 1, block: "stone_bricks" });

// ---------- kakezukuri: pillar grid + nuki ----------
const xs = [26, 34, 42, 50, 58, 66, 74, 82, 90];       // size-2 pillars, 4 m bays
const gridA = b.pillarGrid({ xs, zs: [44, 51, 58, 65, 72], top: F - 1, block: WOOD, size: 2 });
const gridB = b.pillarGrid({ xs: xs.slice(1, 8), zs: [79], top: F - 1, block: WOOD, size: 2 });
const all = gridA.concat(gridB);
b.tieBeams({ pillars: all, levels: [F - 6, F - 11, F - 16, F - 21, F - 26], block: "spruce_slab", extend: 1 });
b.tieBeams({ pillars: all, levels: [F - 1], block: WOOD, extend: 0 });

// ---------- floors ----------
b.floor({ rect: [[26, 12], [91, 59]], y: F, block: "spruce_planks" });
b.floor({ rect: [[26, 60], [91, 73]], y: F, block: "oak_planks" });
b.floor({ rect: [[34, 74], [83, 80]], y: F, block: "oak_planks" });

// stage railing
b.railing({ path: [[26, 60], [26, 73], [34, 73], [34, 80], [83, 80], [83, 73], [91, 73], [91, 60]],
            y: F + 1, block: "spruce_fence", cap: "spruce_slab" });

// ---------- hondo body ----------
// wall panel run on an axis-aligned line; infill is set 1 block inward behind the pillars
function wallRun(p1, p2, n) {
  const [x1, z1] = p1, [x2, z2] = p2;
  const a = [x1 + n[0], z1 + n[1]], c = [x2 + n[0], z2 + n[1]];
  b.fill([a[0], F + 1, a[1]], [c[0], F + 3, c[1]], "spruce_planks");   // koshi-kabe
  b.fill([a[0], F + 4, a[1]], [c[0], F + 12, c[1]], WHITE);
  b.beam([x1, F + 3, z1], [x2, F + 3, z2], WOOD);      // koshi-nuki
  b.beam([x1, F + 9, z1], [x2, F + 9, z2], WOOD);      // nageshi
  b.beam([x1, F + 13, z1], [x2, F + 13, z2], WOOD);    // kashiranuki
}
wallRun([26, 12], [91, 12], [0, 1]);   // north
wallRun([26, 12], [26, 55], [1, 0]);   // west
wallRun([91, 12], [91, 55], [-1, 0]);  // east
// inner front wall behind the open south corridor
b.fill([27, F + 1, 55], [90, F + 8, 55], WHITE);
b.fill([27, F + 9, 55], [90, F + 9, 55], WOOD);
b.fill([27, F + 10, 55], [90, F + 12, 55], WHITE);
b.fill([27, F + 13, 55], [90, F + 13, 55], WOOD);
// shutters (open doors) in the front wall
for (const x of xs.slice(0, 8)) b.fill([x + 3, F + 1, 55], [x + 5, F + 7, 55], "dark_oak_planks");

// hondo pillars above floor
for (const x of xs) {
  for (const z of [12, 20, 28, 36, 44, 51, 58]) {
    const edge = x === 26 || x === 90 || z === 12 || z === 58;
    if (!edge) continue;
    const px = x === 90 ? 90 : x, pz = z;
    b.pillar({ at: [px, pz], bottom: F + 1, top: F + 13, block: WOOD, size: 2 });
  }
}
// front corridor beams
b.beam([26, F + 13, 59], [91, F + 13, 59], WOOD);
b.beam([26, F + 9, 59], [91, F + 9, 59], VERM);
// lanterns in the corridor
for (const x of xs.slice(0, 8)) b.set([x + 4, F + 12, 59], "lantern", { hanging: true });

// corbels + main roof
b.corbels({ rect: [[26, 12], [91, 59]], y: F + 12, block: "spruce_stairs", depth: 2 });

// ---------- wing corridors (yokuro) flanking the stage ----------
for (const [x0, x1] of [[26, 35], [82, 91]]) {
  for (const x of [x0, x1 - 1]) for (const z of [65, 72])
    b.pillar({ at: [x, z], bottom: F + 1, top: F + 9, block: VERM, size: 2 });
  b.beam([x0, F + 9, 60], [x0, F + 9, 73], VERM);
  b.beam([x1, F + 9, 60], [x1, F + 9, 73], VERM);
  b.beam([x0, F + 9, 73], [x1, F + 9, 73], VERM);
  b.roof({ rect: [[x0, 60], [x1, 73]], y: F + 10, type: "gable", ridge: "z", pitch: 0.9, overhang: 2,
           curve: 0.4, material: "dark_oak", gableBlock: WHITE, fascia: "spruce_planks" });
}

b.roof({ rect: [[26, 12], [91, 59]], y: F + 14, type: "irimoya", ridge: "x", pitch: 0.85, overhang: 7,
         curve: 0.55, cornerLift: 3, material: "dark_oak", fascia: "spruce_planks", gableBlock: "spruce_planks",
         ridgeHeight: 2 });
b.replace([20, 68, 20], [98, 68, 50], "dark_oak_slab", "dark_oak_planks");   // close gap under ridge cap

// ---------- vegetation ----------
b.forest({ rect: [[4, 40], [113, 96]], count: 44, kinds: { cherry: 2, oak: 2, dark_oak: 1, maple: 1 },
           minDist: 5, avoid: [[[18, 0], [99, 100]]], seed: 3 });
b.forest({ rect: [[4, 0], [113, 9]], count: 10, kinds: { oak: 2, spruce: 1, cherry: 1 }, minDist: 7, seed: 5 });
b.forest({ rect: [[40, 86], [80, 96]], count: 3, kinds: { cherry: 1, oak: 1 }, minDist: 10, seed: 9 });
b.forest({ rect: [[4, 80], [40, 96]], count: 6, kinds: { cherry: 2, maple: 1, oak: 2 }, minDist: 6, seed: 11 });
b.forest({ rect: [[78, 80], [113, 96]], count: 6, kinds: { cherry: 2, maple: 1, oak: 2 }, minDist: 6, seed: 13 });
