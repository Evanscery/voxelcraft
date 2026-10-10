// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// 1. Site selection: wide shallow hall on the upper slope, stage projecting downhill
const cands = b.scanSite({ main: [52, 24], front: [34, 28], drop: [26, 34] });
const c = cands[0];
log("chosen", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, buried: c.buried }));

// 2. Clear only trees inside the footprint (whole trees, no half-cut trunks)
b.clearVegetation({ rect: c.bounds, margin: 4 });

// 3. Main hall (本堂): podium / kakezukuri under the front, bays, brackets, hiwada irimoya, wing halls (楽舎)
const h = b.hall({
  rect: c.main, y: c.y, height: 15, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta", wings: true,
  wood: "spruce", plaster: "white_concrete", baseBlock: "stone_bricks",
  // back (uphill) elevation: alternate white walls and lattice windows, central door, instead of uniform plaster
  infill: { back: (i, n) => (i === Math.floor(n / 2) ? "door" : i % 2 ? "window" : "plaster") },
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof.peakY }));

// 4. Stage (舞台): regular pillar grid following the slope, nuki ties, plank deck, balustrade
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid, base: "stone_bricks",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stage", JSON.stringify({ pillars: s.pillars && s.pillars.length, legs: s.legs, levels: s.levels }));

// 5. Lanterns at the stage front corners (hung from balustrade posts height)
const [[fx1, fz1], [fx2, fz2]] = c.front;
const deckY = c.y - 1;
const frontCorners = {
  north: [[fx1, fz1], [fx2, fz1]], south: [[fx1, fz2], [fx2, fz2]],
  east: [[fx2, fz1], [fx2, fz2]], west: [[fx1, fz1], [fx1, fz2]],
}[c.facing];
for (const [x, z] of frontCorners) {
  if (b.get([x, deckY + 3, z]) == null) b.set([x, deckY + 3, z], "lantern");
}

// 6. Stone weathering on podium / footings
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 6, c.y - 40, bz1 - 6], to: [bx2 + 6, c.y + 2, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.14, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// 7. Near-ground cover around the building (keep original trees)
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.2, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_petals: 1 },
});
