const b = build();

// 选址：主体 40×26（面阔 20 m），舞台 36×22，前沿净空目标 26 格（13 m）
const cands = b.scanSite({ main:[40,26], front:[36,22], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, gully:c.gully, hover:c.hover }));

// 清出占地内的整棵树
b.clearVegetation({ rect:c.bounds, margin:4 });

// 本堂：白壁 + 朱漆长押 + 斗栱 + 入母屋桧皮葺
const h = b.hall({
  rect:c.main, y:c.y, height:12, front:c.facing, bay:4, veranda:2,
  open:[c.facing], wood:"spruce", post:"stripped_spruce_log", plaster:"white_concrete",
  accent:"red_terracotta", baseBlock:"stone_bricks",
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, podium:h.podium, stilts:h.stilts, roof:h.roof }));

// 舞台：懸造柱网（与殿堂柱网对齐）+ 多层贯 + 木板地板 + 栏杆
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid, block:"stripped_spruce_log", base:"stone",
  deck:{ open:[c.back], railing:"spruce_fence", accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels, xs:s.xs, zs:s.zs }));

// 舞台外角灯笼
{
  const [[x1,z1],[x2,z2]] = c.front;
  const ty = c.y - 1;
  const d = { north:[0,-1], south:[0,1], east:[1,0], west:[-1,0] }[c.facing];
  // 远端两角
  const corners = d[0] !== 0
    ? [[d[0] > 0 ? x2 : x1, z1], [d[0] > 0 ? x2 : x1, z2]]
    : [[x1, d[1] > 0 ? z2 : z1], [x2, d[1] > 0 ? z2 : z1]];
  for (const [x,z] of corners) {
    if (b.get([x, ty+2, z]) == null) b.set([x, ty+2, z], "lantern");
  }
}

// 台基石材风化
{
  const [[x1,z1],[x2,z2]] = c.bounds;
  b.weather({ from:[x1-6, c.y-30, z1-6], to:[x2+6, c.y, z2+6],
    replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });
}

// 两翼山林：枫与樱成簇，避开占地和舞台正前方（下坡）的视线走廊
{
  const [[x1,z1],[x2,z2]] = c.bounds;
  const avoid = [[[x1-5, z1-5],[x2+5, z2+5]], [[x1-4, 0],[x2+4, z1]]];
  b.forest({ rect:[[Math.max(0,x1-26), Math.max(0,z1-14)], [x1-6, Math.min(127,z2+6)]], count:9, minDist:7, avoid, kinds:{ maple:2, cherry:1, oak:1 }, seed:3 });
  b.forest({ rect:[[x2+6, Math.max(0,z1-14)], [127, Math.min(127,z2+6)]], count:4, minDist:7, avoid, kinds:{ maple:2, cherry:1 }, seed:5 });
}

// 近景地被：建筑四周，避开占地
{
  const [[x1,z1],[x2,z2]] = c.bounds;
  b.groundCover({ rect:[[Math.max(0,x1-14), Math.max(0,z1-14)], [Math.min(127,x2+14), Math.min(127,z2+14)]],
    density:0.16, avoid:[c.bounds], kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_tulip:0.4, poppy:0.3 } });
}
