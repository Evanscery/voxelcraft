// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// 1. 选址：主体 40×26（面阔 20 m × 进深 13 m），舞台 32×24，前沿净空 26–34 格
const cands = b.scanSite({ main:[40,26], front:[32,24], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, hover:c.hover }));

// 2. 清掉占地内的整棵树（不留半截树）
b.clearVegetation({ rect:c.bounds, margin:4 });

// 3. 本堂：木构殿堂 + 入母屋桧皮葺 + 回廊；正面开敞接舞台
const h = b.hall({
  rect:c.main, y:c.y, height:9, front:c.facing, bay:4, veranda:2,
  open:[c.facing], wood:"spruce", post:"stripped_spruce_log",
  // 正面：中央板门，两侧蔀戸与上白下木的板壁交替；侧面白壁与连子窗交替；背面白壁
  infill:{
    front:(i,n) => Math.abs(i - (n-1)/2) < 1 ? "door" : (i % 2 ? "panel" : "shitomi"),
    sides:["plaster","window"],
    back:"plaster",
  },
  plaster:"white_concrete", accent:"red_terracotta",
  baseBlock:"stone_bricks",
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ podium:h.podium, stilts:h.stilts, roof:h.roof }));

// 4. 舞台：懸造柱网沿坡落地，多层贯，木板地板 + 栏杆
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid,
  block:"stripped_spruce_log", nukiBlock:"spruce_slab", base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// 5. 石台基风化
const [[bx1,bz1],[bx2,bz2]] = c.bounds;
b.weather({
  from:[bx1-4, c.y-20, bz1-4], to:[bx2+4, c.y, bz2+4],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } },
  low:3,
});

// 6. 舞台四角与本堂正面的吊灯笼（朱漆点缀旁的暖光）
const [[fx1,fz1],[fx2,fz2]] = c.front;
for (const [x,z] of [[fx1,fz1],[fx2,fz1],[fx1,fz2],[fx2,fz2]]) {
  const y = c.y + 2;
  if (b.isEmpty([x,y,z])) b.set([x,y,z], "lantern");
}

// 7. 近景地被：建筑周边草丛、蕨与花
b.groundCover({
  rect:[[bx1-14, bz1-14],[bx2+14, bz2+14]], density:0.2,
  kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 },
  avoid:[c.bounds],
});
