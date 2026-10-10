const b = build();

// ---- 选址：本堂 52×34（26×17 m），舞台 40×22（20×11 m），前沿净空目标 ~26 格 ----
const cands = b.scanSite({ main:[52,34], front:[40,22], drop:[22,30], top:5 });
cands.forEach((c, i) => log("cand", i, c.facing, JSON.stringify(c.main), JSON.stringify(c.front), "y", c.y, "drop", c.drop, "gully", c.gully, "buried", c.buried, "score", c.score));
const c = cands[0];

b.clearVegetation({ rect:c.bounds, margin:5 });

// ---- 本堂 ----
const h = b.hall({
  rect:c.main, y:c.y, height:10, front:c.facing, bay:4, veranda:3, open:[c.facing],
  wood:"spruce", post:"stripped_spruce_log", plaster:"white_concrete",
  roof:{ style:"japanese", material:"hiwada", overhang:7, cornerLift:2, rafters:true,
         fascia:"stripped_spruce_log", pitch:0.75 },
});
log("hall", JSON.stringify(h));

// ---- 舞台（懸造）----
const st = b.stilts({
  rect:c.front, top:c.y - 1, every:[6,6], nuki:5,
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
