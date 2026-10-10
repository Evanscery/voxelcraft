// 清水寺 本堂 + 清水の舞台 on mountain-1 (1 block = 0.5 m)
const b = build();

// ---- 选址 ----
const cands = b.scanSite({ main:[40,26], front:[32,20], drop:[22,30] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, gully:c.gully, hover:c.hover }));

// 舞台加宽加深：左右各 2 格，朝下坡再伸 4 格
{
  const [[a1,a2],[a3,a4]] = c.front, f = c.facing;
  const nsF = f === "north" || f === "south";
  let x1=a1, z1=a2, x2=a3, z2=a4;
  if (nsF) { x1 -= 2; x2 += 2; } else { z1 -= 2; z2 += 2; }
  if (f === "north") z1 -= 4; if (f === "south") z2 += 4; if (f === "west") x1 -= 4; if (f === "east") x2 += 4;
  c.front = [[x1,z1],[x2,z2]];
  const [[m1,m2],[m3,m4]] = c.main;
  c.bounds = [[Math.min(x1,m1),Math.min(z1,m2)],[Math.max(x2,m3),Math.max(z2,m4)]];
}
b.clearVegetation({ rect:c.bounds, margin:5 });

// ---- 本堂 ----
const h = b.hall({
  rect:c.main, y:c.y, height:10, front:c.facing, bay:4, veranda:2,
  open:[c.facing], accent:"red_terracotta",
  wood:"spruce", post:"stripped_spruce_log", plaster:"white_concrete",
  baseBlock:"stone_bricks", podiumMax:2, stilts:{ nuki:4, block:"stripped_spruce_log", base:"stone" },
  roof:{ type:"irimoya", style:"japanese", material:"hiwada", overhang:5, cornerLift:3, pitch:0.6,
         rafters:true, fascia:"stripped_spruce_log" },
});
log("hall", JSON.stringify(h));

// ---- 舞台（懸造）----
const s = b.stilts({
  rect:c.front, top:c.y - 1, every:6, nuki:4,
  block:"stripped_spruce_log", base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta", railing:"spruce_fence" },
});
log("stilts", JSON.stringify(s.legs), "levels", s.levels);

// 舞台地板：木板条纹，铺向垂直于正面
const [[fx1,fz1],[fx2,fz2]] = c.front;
const ns = c.facing === "north" || c.facing === "south";
b.floor({ rect:[[fx1+1,fz1+1],[fx2-1,fz2-1]], y:c.y - 1, block:"spruce_planks",
          pattern: ns ? "stripes-x" : "stripes-z", alt:"stripped_spruce_wood", every:3 });

// 舞台四角与中间的灯笼（挂在望柱旁的栏杆内侧）
const outer = {
  north: [[fx1+1,fz1+1],[fx2-1,fz1+1]], south: [[fx1+1,fz2-1],[fx2-1,fz2-1]],
  west:  [[fx1+1,fz1+1],[fx1+1,fz2-1]], east:  [[fx2-1,fz1+1],[fx2-1,fz2-1]],
}[c.facing];
for (const [x,z] of outer) b.set([x, c.y, z], "lantern");

// ---- 石材风化 ----
const [[bx1,bz1],[bx2,bz2]] = c.bounds;
b.weather({ from:[bx1-4, 20, bz1-4], to:[bx2+4, c.y+1, bz2+4],
  replace:{ stone_bricks:{ mossy_stone_bricks:.14, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// ---- 近景地被 ----
b.groundCover({ rect:[[Math.max(0,bx1-14),Math.max(0,bz1-14)],[Math.min(127,bx2+14),Math.min(127,bz2+14)]],
  density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_petals:1, poppy:0.3 } });
