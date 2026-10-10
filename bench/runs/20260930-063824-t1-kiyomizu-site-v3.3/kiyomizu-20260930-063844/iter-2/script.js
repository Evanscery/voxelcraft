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
  // 背面（上坡、参道一侧）：中间板门，两侧格子窗与白壁交替，不是一整片白墙
  infill:{ back:(i,n)=> (i===Math.floor(n/2) ? "door" : (i%3===1 ? "window" : (i%3===2 ? "shitomi" : "plaster"))) },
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

// 舞台两侧下坡处的樱花与杂木成簇，框住舞台但不挡正面
const fz1 = Math.max(0, bz1 - 6), fz2 = bz2;
b.forest({ rect:[[Math.max(0,bx1-22), fz1],[Math.max(1,bx1-6), fz2]], count:5, kinds:{ cherry:2, oak:1 }, minDist:6, avoid:[c.bounds], seed:3 });
b.forest({ rect:[[Math.min(126,bx2+6), fz1],[Math.min(127,bx2+22), fz2]], count:5, kinds:{ cherry:2, oak:1 }, minDist:6, avoid:[c.bounds], seed:7 });

// 舞台前沿两角的石灯笼
const [[fx1,fz1s],[fx2,fz2s]] = c.front;
const tipZ = c.facing === "north" ? fz1s + 2 : fz2s - 2;
for (const x of [fx1 + 2, fx2 - 2]) {
  b.set([x, c.y, tipZ], "stone_brick_wall");
  b.set([x, c.y + 1, tipZ], "lantern");
}
