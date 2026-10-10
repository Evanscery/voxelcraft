const b = build();

// ---- 选址：本堂 52×24 宽而浅，舞台 34×28 夹在两翼廊之间，前沿净空目标 26 格 ----
const cands = b.scanSite({ main:[52,24], front:[34,28], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, buried:c.buried, hover:c.hover }));

// 清除占地内整棵树（不留半截树）
b.clearVegetation({ rect:c.bounds, margin:4 });

// ---- 本堂：石台基/懸造柱网、开间立面、斗栱、入母屋桧皮葺、两端翼廊（楽舎） ----
const h = b.hall({
  rect:c.main, y:c.y, height:15, front:c.facing, bay:4, veranda:2,
  wood:"spruce", post:"stripped_spruce_log", plaster:"white_concrete",
  accent:"red_terracotta", open:[c.facing], baseBlock:"stone_bricks",
  wings:true,
  infill:{ back:["plaster","window","plaster","shitomi"] },
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true, cornerLift:3 },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, peak:h.roof.peakY }));

// ---- 舞台：柱网与殿堂对齐，柱沿坡落地，多层贯，木板地板 + 栏杆 ----
const s = b.stilts({
  rect:c.front, top:c.y - 1, align:h.grid, base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// ---- 舞台两前角的朱漆灯笼柱 ----
{
  const [[x1,z1],[x2,z2]] = c.front;
  const fz = c.facing === "north" ? z1 : c.facing === "south" ? z2 : null;
  const fx = c.facing === "west" ? x1 : c.facing === "east" ? x2 : null;
  const corners = fz !== null ? [[x1,fz],[x2,fz]] : [[fx,z1],[fx,z2]];
  for (const [x,z] of corners) {
    b.set([x, c.y + 2, z], "lantern");
  }
}

// ---- 石材风化 ----
{
  const [[bx1,bz1],[bx2,bz2]] = c.bounds;
  b.weather({ from:[bx1-4, c.y-40, bz1-4], to:[bx2+4, c.y+1, bz2+4],
    replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });
}

// ---- 近景地被 ----
{
  const [[bx1,bz1],[bx2,bz2]] = c.bounds;
  b.groundCover({ rect:[[Math.max(0,bx1-14), Math.max(0,bz1-14)],[Math.min(127,bx2+14), Math.min(127,bz2+14)]],
    density:0.16, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 }, avoid:[c.bounds] });
}
