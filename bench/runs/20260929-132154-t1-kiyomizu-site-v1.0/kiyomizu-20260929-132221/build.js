const b = build();

// ---- 选址：本堂 52×34（26×17 m），舞台 40×22（20×11 m），前沿净空目标 ~26 格 ----
const cands = b.scanSite({ main:[52,34], front:[40,22], drop:[22,30], top:5 });
cands.forEach((c, i) => log("cand", i, c.facing, JSON.stringify(c.main), JSON.stringify(c.front), "y", c.y, "drop", c.drop, "gully", c.gully, "buried", c.buried, "score", c.score));
const c = cands[0];

b.clearVegetation({ rect:c.bounds, margin:9 });

// ---- 本堂 ----
const h = b.hall({
  rect:c.main, y:c.y, height:12, front:c.facing, bay:4, veranda:3, open:[c.facing],
  wood:"spruce", post:"stripped_spruce_log", plaster:"white_concrete",
  roof:{ style:"japanese", material:"hiwada", overhang:7, cornerLift:2, rafters:true,
         fascia:"stripped_spruce_log", pitch:0.75 },
});
log("hall", JSON.stringify(h));

// ---- 舞台（懸造）----
// 规整柱网：沿面阔 7 柱等距，沿进深只到回廊边（不与殿堂柱重叠）
const [[sx1,sz1],[sx2,sz2]] = c.front;
const even = (a, z, n) => Array.from({length:n}, (_, i) => Math.round(a + (z - a) * i / (n - 1)));
const hv = h.veranda;
let xs, zs;
if (c.facing === "north" || c.facing === "south") {
  xs = even(sx1, sx2, 7);
  const zEnd = c.facing === "north" ? hv[0][1] - 1 : hv[1][1] + 1;
  zs = c.facing === "north" ? even(sz1, zEnd, 4) : even(zEnd, sz2, 4);
} else {
  zs = even(sz1, sz2, 7);
  const xEnd = c.facing === "west" ? hv[0][0] - 1 : hv[1][0] + 1;
  xs = c.facing === "west" ? even(sx1, xEnd, 4) : even(xEnd, sx2, 4);
}
const st = b.stilts({
  rect:c.front, top:c.y - 1, xs, zs, nuki:5,
  block:"stripped_spruce_log", base:"stone",
  deck:{ open:[c.back] },
});
log("stilts", JSON.stringify(st));

// 舞台地板：沿前伸方向的木板条纹
const [[fx1,fz1],[fx2,fz2]] = c.front;
const alongX = c.facing === "east" || c.facing === "west";
b.floor({ rect:[[fx1+1,fz1+1],[fx2-1,fz2-1]], y:c.y - 1, block:"spruce_planks", alt:"stripped_spruce_wood",
  pattern: alongX ? "stripes-z" : "stripes-x", every:3 });

// 朱漆点缀：舞台前沿与两侧封边
const ey = c.y - 2;
b.fill([fx1,ey,fz1],[fx2,ey,fz1],"red_terracotta",{});
b.fill([fx1,ey,fz2],[fx2,ey,fz2],"red_terracotta",{});
b.fill([fx1,ey,fz1],[fx1,ey,fz2],"red_terracotta",{});
b.fill([fx2,ey,fz1],[fx2,ey,fz2],"red_terracotta",{});

// 翼廊：舞台两侧靠殿一端的小殿（朱柱、白壁、桧皮葺入母屋）
const wingDepth = 9, wingW = 8;
const wings = [];
if (c.facing === "north" || c.facing === "south") {
  // 退出本堂檐下 8 格，避免两层屋檐相撞；内收 1 格让出舞台栏杆
  const zA = c.facing === "north" ? fz2 - 8 - wingDepth : fz1 + 8, zB = zA + wingDepth;
  wings.push([[fx1 + 1, zA],[fx1 + 1 + wingW, zB]], [[fx2 - 1 - wingW, zA],[fx2 - 1, zB]]);
} else {
  const xA = c.facing === "west" ? fx2 - 8 - wingDepth : fx1 + 8, xB = xA + wingDepth;
  wings.push([[xA, fz1 + 1],[xB, fz1 + 1 + wingW]], [[xA, fz2 - 1 - wingW],[xB, fz2 - 1]]);
}
for (const r of wings) {
  b.hall({ rect:r, y:c.y, height:6, front:c.facing, bay:4, veranda:0, base:"none", brackets:true,
    wood:"spruce", post:"red_terracotta", plaster:"white_concrete",
    infill:{ front:"lattice", back:"plaster", sides:["window","plaster"] },
    roof:{ style:"japanese", material:"hiwada", overhang:3, cornerLift:1, rafters:true, fascia:"stripped_spruce_log" } });
}

// 舞台前沿四角灯笼
for (const [x,z] of [[fx1,fz1],[fx2,fz1],[fx1,fz2],[fx2,fz2]]) {
  if (b.isEmpty([x, c.y+2, z])) b.set([x, c.y+2, z], "lantern");
}

// 石台基风化
const [[mx1,mz1],[mx2,mz2]] = c.bounds;
b.weather({ from:[mx1-6, c.y-20, mz1-6], to:[mx2+6, c.y+1, mz2+6],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// 近景地被
b.groundCover({ rect:[[Math.max(0,mx1-16), Math.max(0,mz1-16)],[Math.min(127,mx2+16), Math.min(127,mz2+16)]],
  density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1 } });
