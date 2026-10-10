// 清水寺 本堂 + 清水の舞台（懸造）— mountain-1 场地
b.style("japanese");

// ---- 尺寸（1 格 = 0.5 m）
// 本堂 53×33（13×8 开间，面阔 26.5 m > 进深 16.5 m，屋脊沿 x），舞台 35 宽、进深按地形取 16–24，从北面长边正中伸出
const HW = 53, HD = 33, SW = 35;

// ---- 选址：主体坐坡顶，舞台朝下坡（北，湖面），舞台前沿净空目标 22–30 格
const cands = scanSite({ main: [HW, HD], front: [SW, 22], drop: [22, 30], terrain: "slope", facing: ["north"], step: 2, top: 6 });

// 对每个候选：排除脚下有空洞（地面骤降到极低）的位置，再按地形挑舞台进深，使前沿净空最接近 26
const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
let best = null;
for (const c of cands) {
  const [[x1, z1], [x2, z2]] = c.main, y = c.y;
  let hole = false;
  for (let x = x1; x <= x2 && !hole; x++) for (let z = z1; z <= z2; z++) if (siteY(x, z) < y - 30) { hole = true; break; }
  if (hole) { log("skip (hole)", JSON.stringify(c.main)); continue; }
  const cx = Math.round((x1 + x2) / 2), sx1 = cx - Math.floor(SW / 2), sx2 = sx1 + SW - 1, vz1 = z1 - 2;
  for (let sd = 16; sd <= 24; sd++) {
    const fz = vz1 - sd;
    if (fz < 4) break;
    const row = []; let wet = false;
    for (let x = sx1; x <= sx2; x++) { row.push(siteY(x, fz)); if (b.fluidY(x, fz) != null) wet = true; }
    const drop = y - 1 - median(row);
    let deep = false;
    for (let x = sx1; x <= sx2; x++) for (let z = fz; z <= vz1; z++) if (siteY(x, z) < y - 45) deep = true;
    const cost = Math.abs(drop - 26) + (wet ? 6 : 0) + (deep ? 50 : 0) - c.score * 0.05;
    if (!best || cost < best.cost) best = { c, sd, drop, wet, cost };
  }
}
const c = best.c, SD = best.sd;
log("pick", JSON.stringify(c.main), "y", c.y, "stage depth", SD, "front drop", best.drop, "wet", best.wet);
const [[x1, z1], [x2, z2]] = c.main;
const y = c.y;
const cx = Math.round((x1 + x2) / 2);

// ---- 清树：本堂屋檐范围多留几格，舞台范围少留，尽量保留坡上原有树木
b.clearVegetation({ rect: c.main, margin: 10 });
const vz1 = z1 - 2;
const sx1 = cx - Math.floor(SW / 2), sx2 = sx1 + SW - 1;
const stage = [[sx1, vz1 - SD], [sx2, vz1]];
b.clearVegetation({ rect: stage, margin: 4 });

// ---- 本堂：入母屋桧皮葺，深出檐、凹曲屋面、翼角起翘；正面朝北，前部架空处自动出懸造柱网；两侧翼廊（楽舎）
const h = b.hall({
  rect: [[x1, z1], [x2, z2]], y, height: 9, front: "north", bay: 4,
  accent: "red_terracotta", open: ["north"], wings: { height: 6 },
  roof: { overhang: 6, cornerLift: 2, pitch: 0.75 },
});
log("hall", JSON.stringify({ floorY: h.floorY, wallTop: h.wallTop, veranda: h.veranda, stilts: h.stilts, roof: h.roof, grid: h.grid }));

// ---- 舞台：翼廊之间向北伸出，贴回廊外沿，地板与本堂齐平；柱网与本堂对齐，贯每 5 格一层
const st = b.stilts({
  rect: stage, top: y - 1, align: h.grid, every: 6, size: 2, nuki: 5,
  base: "polished_andesite",
  deck: { open: ["south"], accent: "red_terracotta" },
});
log("stage", JSON.stringify(st.legs), "levels", st.levels, "front ground", siteY(cx, vz1 - SD));

// ---- 舞台前沿两角挂灯
for (const x of [sx1 + 1, sx2 - 1]) b.set([x, y + 2, vz1 - SD + 1], "lantern");

// ---- 植被：舞台两侧下坡补几棵枫、樱（舞台正前方与屋檐范围不种），近景地被
const bx1 = Math.min(x1, sx1), bx2 = Math.max(x2, sx2), bz1 = vz1 - SD, bz2 = z2;
b.forest({
  rect: [[bx1 - 14, bz1 - 10], [bx2 + 14, z1 + 4]], count: 8, kinds: { maple: 3, cherry: 2 }, minDist: 7,
  avoid: [[[sx1 - 6, 0], [sx2 + 6, bz2]], [[x1 - 10, z1 - 14], [x2 + 10, z2 + 10]]], seed: 7,
});
b.groundCover({ rect: [[bx1 - 16, bz1 - 16], [bx2 + 16, bz2 + 12]], density: 0.15, kinds: { short_grass: 10, fern: 3, tall_grass: 1, bush: 1 } });
