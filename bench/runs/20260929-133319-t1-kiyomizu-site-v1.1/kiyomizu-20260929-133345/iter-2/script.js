const b = build();

// ---- 选址：本堂 40×26（20×13 m），舞台 30×18，前沿净空目标 22–30 格 ----
const cands = b.scanSite({ main: [40, 26], front: [30, 18], drop: [22, 30] });
const c = cands[0];
log("candidate", JSON.stringify({ facing: c.facing, main: c.main, front: c.front, y: c.y, drop: c.drop, view: c.view, hover: c.hover, gully: c.gully }));

// 清掉占地内整棵树（不留半截）
b.clearVegetation({ rect: c.bounds, margin: 9 });
// 第一轮报出的两棵半截树整棵清掉
for (const [tx, tz] of [[53, 116], [113, 88]]) b.clearVegetation({ rect: [[tx - 2, tz - 2], [tx + 2, tz + 2]], margin: 3 });

// ---- 本堂：入母屋桧皮葺，深出檐，翼角起翘 ----
const h = b.hall({
  rect: c.main, y: c.y, height: 10, front: c.facing, bay: 4, veranda: 2,
  wood: "spruce", post: "stripped_spruce_log", plaster: "white_concrete",
  accent: "red_terracotta", open: [c.facing],
  base: "stilts", stilts: { size: 2, block: "stripped_spruce_log", base: "stone", nuki: 4 },
  roof: { overhang: 5, cornerLift: 1, material: "hiwada", fascia: "stripped_spruce_log", rafters: true },
});
log("hall", JSON.stringify(h));

// ---- 舞台：懸造柱网 + 多层贯 + 木板地 + 栏杆 ----
// 舞台与本堂正面同宽，向下坡再伸 4 格（北向时 z 68–89）
const [[mx1, mz1], [mx2, mz2]] = c.main;
const F = c.facing === "north" ? [[mx1, c.front[0][1] - 4], [mx2, c.front[1][1]]] : c.front;
const xs = c.facing === "north" ? [mx1, mx1 + 8, mx1 + 15, mx1 + 23, mx1 + 30, mx2 - 1] : undefined;
const zs = c.facing === "north" ? [F[0][1], F[0][1] + 6, F[0][1] + 12, F[0][1] + 18] : undefined;
const s = b.stilts({
  rect: F, top: c.y - 1, xs, zs, size: 2, nuki: 4,
  block: "stripped_spruce_log", base: "stone",
  deck: { open: [c.back], accent: "red_terracotta" },
});
log("stilts", JSON.stringify({ legs: s.legs, levels: s.levels }));

// 舞台地板：顺着伸出方向的木板条纹
const [[fx1, fz1], [fx2, fz2]] = F;
const alongX = c.facing === "east" || c.facing === "west";
b.floor({ rect: [[fx1 + 1, fz1 + 1], [fx2 - 1, fz2 - 1]], y: c.y - 1, block: "spruce_planks",
  pattern: alongX ? "stripes-z" : "stripes-x", alt: "stripped_spruce_wood", every: 3 });

// 舞台前沿两角的灯笼
const dir = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[c.facing];
const frontEdge = dir[0] ? (dir[0] > 0 ? fx2 : fx1) : (dir[1] > 0 ? fz2 : fz1);
log("frontEdge", frontEdge);

// ---- 石台基风化 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
b.weather({ from: [bx1 - 6, c.y - 30, bz1 - 6], to: [bx2 + 6, c.y + 2, bz2 + 6],
  replace: { stone_bricks: { mossy_stone_bricks: 0.15, cracked_stone_bricks: 0.06 }, cobblestone: { mossy_cobblestone: 0.2 } }, low: 3 });

// ---- 环境：周边补植成簇的樱与枫，近景地被 ----
const W = 128;
const ring = [[Math.max(0, bx1 - 22), Math.max(0, bz1 - 22)], [Math.min(W - 1, bx2 + 22), Math.min(W - 1, bz2 + 22)]];
b.forest({ rect: ring, count: 14, kinds: { cherry: 3, maple: 2, pine: 1 }, minDist: 7,
  avoid: [[[bx1 - 6, bz1 - 6], [bx2 + 6, bz2 + 6]]],
  mask: (x, z) => {
    // 不在舞台前方视线上种树
    const fx = (x - (bx1 + bx2) / 2) * dir[0] + (z - (bz1 + bz2) / 2) * dir[1];
    return fx > 10 ? 0.15 : 1;
  } });
b.groundCover({ rect: ring, density: 0.2, kinds: { short_grass: 10, fern: 3, tall_grass: 2, bush: 1, poppy: 0.4, pink_tulip: 0.3 },
  avoid: [[[bx1 - 1, bz1 - 1], [bx2 + 1, bz2 + 1]]] });
