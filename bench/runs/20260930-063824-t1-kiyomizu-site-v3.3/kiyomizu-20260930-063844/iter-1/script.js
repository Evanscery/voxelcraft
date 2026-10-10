const b = build();

// 选址：本堂 52×24（宽浅），舞台 34×28 夹在两翼廊之间，前沿净空目标 26–34 格
const cands = b.scanSite({ main:[52,24], front:[34,28], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, buried:c.buried, gully:c.gully, view:c.view }));

// 清除占地内整棵树
b.clearVegetation({ rect:c.bounds, margin:4 });

// 本堂：石台基 / 懸造柱网、开间立面、斗栱、入母屋桧皮葺、两端楽舎翼廊
const h = b.hall({
  rect:c.main, y:c.y, height:15, front:c.facing, bay:4, veranda:2,
  open:[c.facing], accent:"red_terracotta", wings:true,
  baseBlock:"stone_bricks",
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// 舞台：规整柱网沿坡落地、多层贯、板条地板、栏杆
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid, base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// 台基石材风化
const [[bx1,bz1],[bx2,bz2]] = c.bounds;
b.weather({ from:[bx1-6, c.y-40, bz1-6], to:[bx2+6, c.y, bz2+6],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// 近景地被（周边一圈，避开建筑）
b.groundCover({ rect:[[Math.max(0,bx1-20), Math.max(0,bz1-20)], [Math.min(127,bx2+20), Math.min(127,bz2+20)]],
  density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 }, avoid:[c.bounds] });
