// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// ---- 选址 ----
const cands = b.scanSite({ main:[40,28], front:[34,24], drop:[26,34] });
const c = cands[0];
log("chosen", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, gully:c.gully, hover:c.hover }));

// ---- 清场：占地内整树清除 ----
b.clearVegetation({ rect:c.bounds, margin:4 });

// ---- 本堂 ----
const h = b.hall({
  rect:c.main, y:c.y, height:12, front:c.facing, bay:4, veranda:2,
  open:[c.facing], accent:"red_terracotta",
  wood:"spruce", plaster:"white_concrete",
  baseBlock:"stone_bricks",
  infill:{
    // 正面：两端白壁，中央两间板门，其余蔀戸与白壁腰板交替（白壁约占 35%）
    front:(i, n) => (i === 0 || i === n - 1) ? "plaster"
      : (i === Math.floor((n - 1) / 2) || i === Math.ceil((n - 1) / 2)) ? "door"
      : (i % 2 ? "shitomi" : "panel"),
    back:(i, n) => (i % 2 ? "window" : "plaster"),
    sides:(i, n) => (i % 2 ? "shitomi" : "plaster"),
  },
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// ---- 舞台（懸造） ----
const st = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid,
  block:"stripped_spruce_log", base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stage", JSON.stringify({ legs:st.legs, levels:st.levels }));

// ---- 舞台前沿两角的灯笼 ----
const [[fx1, fz1], [fx2, fz2]] = c.front;
const corners = { north:[[fx1,fz1],[fx2,fz1]], south:[[fx1,fz2],[fx2,fz2]], east:[[fx2,fz1],[fx2,fz2]], west:[[fx1,fz1],[fx1,fz2]] }[c.facing];
for (const [x, z] of corners) {
  const y = c.y + 1;
  if (b.get([x, y, z])) b.set([x, y + 1, z], "lantern");
}

// ---- 台基石材风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({ from:[bx1-6, c.y-40, bz1-6], to:[bx2+6, c.y+2, bz2+6],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// ---- 近景地被 ----
b.groundCover({ rect:[[Math.max(0,bx1-16), Math.max(0,bz1-16)], [Math.min(127,bx2+16), Math.min(127,bz2+16)]],
  density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_tulip:0.3, poppy:0.3 }, avoid:[c.bounds] });
