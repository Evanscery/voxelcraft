// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// --- 选址 ---
const cands = b.scanSite({ main:[52,24], front:[34,28], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, buried:c.buried }));

// --- 场地处理：只清占地内的整棵树 ---
b.clearVegetation({ rect:c.bounds, margin:4 });

// --- 本堂 ---
const h = b.hall({
  rect:c.main, y:c.y, height:15, front:c.facing, bay:4, veranda:2,
  open:[c.facing], wood:"spruce", post:"stripped_spruce_log",
  plaster:"white_concrete", accent:"red_terracotta",
  baseBlock:"stone_bricks", wings:true,
  infill:{ back:(i, n) => (i === 0 || i === n - 1) ? "plaster" : (i % 2 ? "window" : "plaster") },
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true, ridgeEnds:1 },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// --- 舞台（懸造） ---
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid, base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stage", JSON.stringify({ legs:s.legs, levels:s.levels }));

// --- 舞台上的灯笼（四角望柱旁） ---
const [[fx1, fz1], [fx2, fz2]] = c.front;
for (const [x, z] of [[fx1 + 1, fz1 + 1], [fx2 - 1, fz1 + 1], [fx1 + 1, fz2 - 1], [fx2 - 1, fz2 - 1]]) {
  if (b.isEmpty([x, c.y, z])) b.set([x, c.y, z], "lantern");
}

// --- 础石、台基风化 ---
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({
  from:[bx1 - 4, 20, bz1 - 4], to:[bx2 + 4, c.y + 1, bz2 + 4],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } },
  low:3,
});

// --- 近景地被（建筑四周） ---
b.groundCover({
  rect:[[Math.max(0, bx1 - 14), Math.max(0, bz1 - 14)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 14)]],
  density:0.16, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 },
});
