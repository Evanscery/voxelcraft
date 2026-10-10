const b = build();

// ---- 选址：本堂 40×26，舞台 30×18，前沿净空目标 ~26 格 ----
const cands = b.scanSite({ main:[40,26], front:[30,18], drop:[22,30] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, gully:c.gully, hover:c.hover }));

// ---- 清理占地内的树（整棵清除） ----
b.clearVegetation({ rect:c.bounds, margin:5 });
b.clearVegetation({ rect:c.front, margin:10 });

// ---- 本堂：入母屋桧皮葺，深出檐，翼角微翘，朱漆长押 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 11, podiumMax: 2, front: c.facing, bay: 4, veranda: 2,
  open: [c.facing], accent: "red_terracotta", wood: "spruce",
  post: "stripped_spruce_log", plaster: "white_concrete",
  baseBlock: "stone_bricks",
  roof: { material:"hiwada", style:"japanese", pitch:0.7, overhang:5, cornerLift:1,
          fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ floorY:h.floorY, wallTop:h.wallTop, stilts:h.stilts, roof:h.roof }));

// ---- 舞台：懸造柱网，与本堂柱网对齐，多层贯，木板地板 + 栏杆 ----
const s = b.stilts({
  rect: c.front, top: c.y - 1, align: h.grid,
  block: "stripped_spruce_log", base: "stone",
  deck: { open:[c.back], accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// 舞台地板统一为单一木板色（保留外圈封边）
b.floor({ rect:[[c.front[0][0]+1,c.front[0][1]+1],[c.front[1][0]-1,c.front[1][1]-1]], y:c.y-1, block:"spruce_planks" });

// 础石与台基的风化
const [[bx1,bz1],[bx2,bz2]] = c.bounds;
b.weather({ from:[bx1-3, 20, bz1-3], to:[bx2+3, c.y, bz2+3],
  replace:{ stone_bricks:{ mossy_stone_bricks:.12, cracked_stone_bricks:.05 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// ---- 舞台上的灯笼（四角望柱旁）----
const [[fx1,fz1],[fx2,fz2]] = c.front;
const deckY = c.y;
for (const [x,z] of [[fx1+1,fz1+1],[fx2-1,fz1+1],[fx1+1,fz2-1],[fx2-1,fz2-1]]) {
  if (b.isEmpty([x,deckY,z])) b.set([x,deckY,z], "lantern");
}

// ---- 植被：周边成簇树林（避开建筑与舞台前方视线）+ 近景地被 ----
const W = 127;
const pad = 8;
b.forest({ rect:[[Math.max(0,bx1-24), Math.max(0,bz1-24)],[Math.min(W,bx2+24), Math.min(W,bz2+24)]],
  count: 14, kinds:{ cherry:2, oak:1, maple:1 }, minDist:7,
  avoid:[[[bx1-pad,bz1-pad],[bx2+pad,bz2+pad]]], seed:3 });
b.groundCover({ rect:[[Math.max(0,bx1-20), Math.max(0,bz1-20)],[Math.min(W,bx2+20), Math.min(W,bz2+20)]],
  density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, pink_tulip:0.4, poppy:0.3 },
  avoid:[[[bx1-1,bz1-1],[bx2+1,bz2+1]]] });
