const b = build();

// 1. 选址：本堂 40×28（面阔 20 m × 进深 14 m），舞台 34×24，前沿净空目标 ~26 格
const cands = b.scanSite({ main:[40,28], front:[34,24], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, buried:c.buried }));

// 2. 清掉占地内的整棵树（不留半截）
b.clearVegetation({ rect:c.bounds, margin:4 });

// 3. 本堂：自动台基/懸造柱网、开间立面、斗栱、入母屋桧皮葺
const h = b.hall({
  rect:c.main, y:c.y, height:12, front:c.facing, bay:4, veranda:2,
  open:[c.facing], accent:"red_terracotta",
  wood:"spruce", plaster:"white_concrete",
  // 正面：中间板门，两侧蔀戸，外侧开间白壁与连子窗交替（深色格子不超过立面约三成）
  infill:{
    front:(i, n) => {
      const d = Math.abs(i - (n - 1) / 2);
      if (d < 1) return "door";
      if (d < 2) return "shitomi";
      return i % 2 ? "window" : "plaster";
    },
  },
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// 4. 清水の舞台：柱网对齐本堂，沿坡落地，多层贯
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid,
  base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stage", JSON.stringify({ legs:s.legs, levels:s.levels }));

// 5. 舞台前沿两角挂灯笼（朱漆望柱上）
{
  const [[x1,z1],[x2,z2]] = c.front;
  const y = c.y + 2;
  const corners = {
    north:[[x1,z1],[x2,z1]], south:[[x1,z2],[x2,z2]],
    east:[[x2,z1],[x2,z2]], west:[[x1,z1],[x1,z2]],
  }[c.facing];
  for (const [x,z] of corners) if (b.isEmpty([x,y,z])) b.set([x,y,z], "lantern");
}

// 6. 近景地被：舞台下与周边坡面
{
  const [[bx1,bz1],[bx2,bz2]] = c.bounds;
  b.groundCover({
    rect:[[Math.max(0,bx1-14), Math.max(0,bz1-14)], [Math.min(127,bx2+14), Math.min(127,bz2+14)]],
    density:0.16, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 },
  });
}
