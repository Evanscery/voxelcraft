// 清水寺 本堂 + 清水の舞台 on mountain-1
const b = build();

// ---- 选址 ----
const cands = scanSite({ main:[40,24], front:[36,26], drop:[26,34] });
const c = cands[0];
log("site", JSON.stringify({ facing:c.facing, main:c.main, front:c.front, y:c.y, drop:c.drop, view:c.view, gully:c.gully }));

const [[bx1,bz1],[bx2,bz2]] = c.bounds;
b.clearVegetation({ rect:c.bounds, margin:4 });

// ---- 本堂 ----
const Y = c.y;
const h = b.hall({
  rect:c.main, y:Y, height:12, front:c.facing, bay:4, veranda:2,
  open:[c.facing], wood:"spruce", post:"stripped_spruce_log",
  plaster:"white_concrete", accent:"red_terracotta",
  baseBlock:"stone_bricks",
  infill:{ front:(i, n) => (i === (n >> 1) || i === ((n - 1) >> 1)) ? "door" : (i % 2 === 0 ? "shitomi" : "panel") },
  roof:{ material:"hiwada", fascia:"stripped_spruce_log", rafters:true },
});
log("hall", JSON.stringify({ podium:h.podium, stilts:h.stilts, peak:h.roof.peakY }));

// ---- 舞台（懸造） ----
const s = b.stilts({
  rect:c.front, top:Y - 1, align:h.grid,
  block:"stripped_spruce_log", nukiBlock:"spruce_slab", base:"stone",
  deck:{ open:[c.back], accent:"red_terracotta" },
});
log("stilts", JSON.stringify({ legs:s.legs, levels:s.levels }));

// ---- 舞台上的石灯笼（前沿两角内侧） ----
const [[fx1,fz1],[fx2,fz2]] = c.front;
const dir = { north:[0,-1], south:[0,1], east:[1,0], west:[-1,0] }[c.facing];
function lantern(x, z) {
  const y = Y;
  b.set([x,y,z], "stone_bricks");
  b.set([x,y+1,z], "stone_brick_wall");
  b.set([x,y+2,z], "chiseled_stone_bricks");
  b.set([x,y+3,z], "lantern");
  b.set([x,y+4,z], "stone_brick_slab");
}
// 前沿（远离本堂）一侧的两角，向内收 3 格
{
  const inset = 3;
  let pts;
  if (dir[1] !== 0) {
    const zEdge = dir[1] > 0 ? fz2 - inset : fz1 + inset;
    pts = [[fx1 + inset, zEdge], [fx2 - inset, zEdge]];
  } else {
    const xEdge = dir[0] > 0 ? fx2 - inset : fx1 + inset;
    pts = [[xEdge, fz1 + inset], [xEdge, fz2 - inset]];
  }
  pts.forEach(([x,z]) => lantern(x, z));
}

// ---- 石材风化 ----
b.weather({ from:[bx1-4, Y-30, bz1-4], to:[bx2+4, Y+1, bz2+4],
  replace:{ stone_bricks:{ mossy_stone_bricks:.14, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });

// ---- 周边植被：成簇樱与枫，避开建筑与舞台前方视线 ----
const W = 127;
const pad = 6;
const avoid = [[[bx1-pad, bz1-pad],[bx2+pad, bz2+pad]]];
// 舞台前方视廊
const vw = 16;
if (c.facing === "north") avoid.push([[bx1-vw, 0],[bx2+vw, bz1]]);
if (c.facing === "south") avoid.push([[bx1-vw, bz2],[bx2+vw, W]]);
if (c.facing === "west")  avoid.push([[0, bz1-vw],[bx1, bz2+vw]]);
if (c.facing === "east")  avoid.push([[bx2, bz1-vw],[W, bz2+vw]]);
const dry = (x, z) => { const g = siteY(x, z); return (g != null && b.get([x, g + 1, z]) == null) ? 1 : 0; };
b.forest({ rect:[[bx1-24, bz1-24],[bx2+24, bz2+24]], count:26, kinds:{ cherry:3, maple:2, spruce:1 }, minDist:7, avoid, mask:dry, seed:7 });
b.groundCover({ rect:[[bx1-16, bz1-16],[bx2+16, bz2+16]], density:0.2, kinds:{ short_grass:10, fern:3, tall_grass:2, bush:1, poppy:0.4 }, avoid:[c.main] });
