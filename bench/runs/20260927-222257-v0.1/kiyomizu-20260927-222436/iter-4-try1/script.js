// 清水寺 本堂 + 清水の舞台  (1 格 = 0.5 m)
const b = build();

// ---------- 调色板 ----------
const PILLAR = "stripped_oak_log";
const NUKI = "spruce_planks";
const FLOOR = "oak_planks";
const WALL = "white_concrete";
const RED = "red_concrete";
const DECK_Y = 30;

// ---------- 地形：北侧坡顶平地，向南陡降 ----------
const TOP = 28;
function h(x, z) {
  let y;
  if (z <= 38) y = TOP;
  else if (z <= 76) {
    const t = (z - 38) / 38;
    y = TOP - 26 * Math.pow(t, 0.9);
  } else y = 2 - Math.min(1, (z - 76) / 20);
  const n = b.noise(x, z, 12) - 0.5;
  const k = z > 38 && z < 80 ? 3 : 1;
  return Math.max(1, y + n * k);
}
b.terrain({
  rect: [[0, 0], [115, 100]],
  height: h,
  surface: (x, y, z) => {
    if (z > 40 && z < 78) {
      const r = b.rand(x, y, z);
      return r < 0.25 ? "coarse_dirt" : r < 0.4 ? "podzol" : r < 0.6 ? "stone" : "grass_block";
    }
    return "grass_block";
  },
});

// ---------- 本堂基座与床下 ----------
const HX1 = 26, HX2 = 89, HZ1 = 14, HZ2 = 53;
// 坡顶部分：石基
b.foundation({ rect: [[HX1 - 2, HZ1 - 2], [HX2 + 2, 38]], top: 28, block: "stone_bricks" });

// ---------- 懸造柱网 ----------
const xsAll = [29, 37, 45, 53, 61, 69, 77, 85];     // 2x2 柱，西北角；中心 57.5
const xsStage = [37, 45, 53, 61, 69, 77];
let pillars = [];
// 本堂前部（坡上）
pillars = pillars.concat(b.pillarGrid({ xs: xsAll, zs: [40, 46, 52], top: DECK_Y - 1, block: PILLAR, size: 2 }));
// 舞台下
pillars = pillars.concat(b.pillarGrid({ xs: xsStage, zs: [58, 66, 74], top: DECK_Y - 1, block: PILLAR, size: 2 }));
// 翼廊下
pillars = pillars.concat(b.pillarGrid({ xs: [29, 85], zs: [58, 64], top: DECK_Y - 1, block: PILLAR, size: 2 }));
// 本堂后部短束
b.pillarGrid({ xs: xsAll, zs: [16, 24, 32], top: DECK_Y - 1, block: PILLAR, size: 2 });

// 礎石
for (const p of pillars) {
  const y = p.bottom + 1;
  b.fill([p.x - 1, y, p.z - 1], [p.x + 2, y, p.z + 2], "polished_andesite", { onlyEmpty: true });
}
// 贯：多层纵横拉结
b.tieBeams({ pillars, levels: [27, 23, 19, 15, 11, 7], block: NUKI, extend: 1, dirs: ["x", "z"] });

// ---------- 地板 ----------
b.floor({ rect: [[HX1 - 2, HZ1 - 2], [HX2 + 2, HZ2]], y: DECK_Y, block: FLOOR });
// 舞台
const SX1 = 36, SX2 = 79, SZ1 = 54, SZ2 = 76;
b.floor({ rect: [[SX1, SZ1], [SX2, SZ2]], y: DECK_Y, block: (x, y, z) => (Math.floor(Math.abs(x - 57.5)) % 3 === 2 ? "stripped_oak_wood" : FLOOR) });
b.fill([SX1, DECK_Y - 1, SZ2], [SX2, DECK_Y - 1, SZ2], "spruce_planks"); // 封边
b.fill([SX1, DECK_Y - 1, SZ1], [SX1, DECK_Y - 1, SZ2], "spruce_planks");
b.fill([SX2, DECK_Y - 1, SZ1], [SX2, DECK_Y - 1, SZ2], "spruce_planks");
b.railing({ path: [[SX1, 66], [SX1, SZ2], [SX2, SZ2], [SX2, 66]], y: DECK_Y + 1, block: "oak_fence", cap: "oak_slab" });

// 本堂东西两侧的缘栏杆
for (const x of [HX1 - 2, HX2 + 2]) b.railing({ path: [[x, HZ1 - 2], [x, HZ2]], y: DECK_Y + 1, block: "oak_fence", cap: "oak_slab" });

// ---------- 本堂 ----------
b.room({
  rect: [[HX1, HZ1], [HX2, HZ2]], y: DECK_Y + 1, height: 10, wall: WALL,
  frame: { block: PILLAR, every: 8 },
  doors: [{ side: "south", at: 57, width: 4 }],
});
// 南立面：朱漆柱 + 蔀戸（木格）
for (const x of b.range(HX1, HX2, 8)) b.fill([x, DECK_Y + 1, HZ2], [x, DECK_Y + 10, HZ2], RED);
for (let x = HX1 + 1; x < HX2; x++) {
  if (x % 8 === HX1 % 8) continue;
  b.fill([x, DECK_Y + 5, HZ2], [x, DECK_Y + 8, HZ2], "spruce_trapdoor", { props: { facing: "south", half: "top", open: "true" } });
}
// 檐下斗拱带
b.fill([HX1 - 1, DECK_Y + 10, HZ1 - 1], [HX2 + 1, DECK_Y + 10, HZ2 + 1], "spruce_planks", { hollow: true });
b.fill([HX1 - 1, DECK_Y + 10, HZ1], [HX2 + 1, DECK_Y + 10, HZ2], null);
b.fill([HX1, DECK_Y + 10, HZ1], [HX2, DECK_Y + 10, HZ2], "spruce_planks", { hollow: true });

// 大屋根：入母屋造
b.roof({
  rect: [[HX1, HZ1], [HX2, HZ2]], y: DECK_Y + 11, type: "irimoya", ridge: "x",
  pitch: 0.8, overhang: 7, curve: 0.6, cornerLift: 2, material: "dark_oak",
  gableBlock: "spruce_planks", ridgeHeight: 2, gableInset: 5,
});

// ---------- 翼廊（舞台两侧） ----------
for (const [x1, x2] of [[26, 35], [80, 89]]) {
  b.floor({ rect: [[x1, SZ1], [x2, 65]], y: DECK_Y, block: FLOOR });
  b.room({ rect: [[x1, SZ1], [x2, 65]], y: DECK_Y + 1, height: 7, wall: WALL, frame: { block: RED, every: 3 } });
  b.roof({ rect: [[x1, SZ1], [x2, 65]], y: DECK_Y + 8, type: "gable", ridge: "z", pitch: 0.8, overhang: 2, curve: 0.4, material: "dark_oak", gableBlock: "spruce_planks" });
}

// ---------- 树木 ----------
for (let x = 2; x <= 113; x += 7) {
  for (let z = 4; z <= 98; z += 7) {
    const jx = x + Math.floor(b.rand(x, 0, z) * 5) - 2;
    const jz = z + Math.floor(b.rand(z, 1, x) * 5) - 2;
    // 避开建筑与舞台正下方
    if (jx >= 20 && jx <= 95 && jz >= 8 && jz <= 60) continue;
    if (jx >= 24 && jx <= 92 && jz > 60 && jz <= 90) continue;
    if (b.rand(jx, 2, jz) < 0.25) continue;
    const kind = jz > 40 && b.rand(jx, 3, jz) < 0.35 ? "cherry" : (b.rand(jx, 4, jz) < 0.5 ? "oak" : "dark_oak");
    b.tree({ at: [jx, jz], kind });
  }
}
