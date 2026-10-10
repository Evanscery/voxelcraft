// 清水寺 本堂 + 清水の舞台 on mountain-1 (1 block ≈ 0.5 m)
const b = build();

// --- 选址：本堂 48×26（宽而浅），舞台 32×22，前沿净空目标 ≈ 26 格 ---
const cands = b.scanSite({ main: [48, 26], front: [32, 22], drop: [26, 34] });
const c = cands[0];
log("site", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, buried: c.buried, view: c.view, gully: c.gully }));

// 清掉建筑占地内的整棵树（不留半截树）
b.clearVegetation({ rect: c.bounds, margin: 4 });

// --- 本堂：开间立面、斗栱、回廊、桧皮葺入母屋、两端翼廊（楽舎） ---
const h = b.hall({
  rect: c.main, y: c.y, height: 14, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  accent: "red_terracotta", baseBlock: "stone_bricks",
  roof: { material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
  wings: true,
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, stilts: h.stilts, peak: h.roof && h.roof.peakY }));

// --- 舞台：规整柱网沿坡落地、多层贯、木板地面、栏杆 ---
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stage", JSON.stringify({ legs: s.legs, levels: s.levels }));

// --- 舞台前沿望柱上的灯笼（只放在望柱顶上，不悬空） ---
{
  const [[fx1, fz1], [fx2, fz2]] = c.front;
  const edge = c.facing === "north" ? { z: fz1 } : c.facing === "south" ? { z: fz2 } : c.facing === "west" ? { x: fx1 } : { x: fx2 };
  const pts = edge.z !== undefined ? range(fx1, fx2).map((x) => [x, edge.z]) : range(fz1, fz2).map((z) => [edge.x, z]);
  let n = 0;
  for (const [x, z] of pts) {
    for (let y = c.y + 3; y >= c.y; y--) {
      const blk = b.get([x, y, z]);
      if (blk && /log|terracotta/.test(blk) && !b.get([x, y + 1, z])) { b.set([x, y + 1, z], "lantern"); n++; break; }
    }
  }
  log("lanterns", n);
}

// --- 石台基、础石的风化 ---
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from: [bx1 - 4, c.y - 40, bz1 - 4], to: [bx2 + 4, c.y + 2, bz2 + 4],
  replace: { stone_bricks: { mossy_stone_bricks: 0.12, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } },
  low: 3,
});

// --- 近景地被（避开建筑本体） ---
b.groundCover({
  rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density: 0.16,
  kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, pink_tulip: 0.3, poppy: 0.3 },
});
