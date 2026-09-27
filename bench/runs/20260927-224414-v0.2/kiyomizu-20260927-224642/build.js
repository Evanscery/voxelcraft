// 清水寺 本堂 + 清水の舞台 — 1 格 = 0.5 m，+z = 南（下坡）
const b = build();

// ---------- 调色板 ----------
const WOOD   = "stripped_spruce_log";   // 柱、梁（原木色）
const NUKI   = "dark_oak_slab";           // 贯
const BOARD  = mix({ oak_planks: 5, birch_planks: 1 });   // 舞台地板
const WALL   = mix({ white_concrete: 5, calcite: 1 });    // 白壁
const VERMIL = "red_terracotta";        // 朱漆点缀
const FLOOR_Y = 42;                     // 本堂/舞台地板
const CX = 55.5;                        // 对称轴

// ---------- 地形：坡顶平台 + 朝南陡坡 + 谷底 ----------
const base = (x, z) => {
  const drop = 26 * (0.5 + 0.5 * Math.tanh((z - 54) / 7));
  const valley = Math.max(0, z - 80) * 0.07 + (noise(x, z, 20, 3) - 0.5) * 3 * Math.min(1, Math.max(0, (z - 76) / 8));
  const side = Math.max(0, Math.abs(x - CX) - 44) * 0.5;       // 山脊两侧略降
  const n = noise(x, z, 9) - 0.5;
  const onSlope = Math.min(1, Math.max(0, (z - 38) / 8)) * Math.min(1, Math.max(0, (86 - z) / 10));
  const ledge = onSlope * (noise(x, z, 6, 7) > 0.62 ? 3 : 0);   // 岩棚/露头
  return 40 - drop - valley - side + n * 4 * onSlope + ledge + (z < 8 ? (8 - z) * 0.3 : 0);
};
b.terrain({ rect: [[0, 0], [111, 119]], height: (x, z) => z <= 34 ? 40 + (z < 8 ? Math.round((8 - z) * 0.3) : 0) : base(x, z) });

// ---------- 懸造：柱网 ----------
const hallXs  = range(25, 85, 6);       // 11 列
const stageXs = range(37, 73, 6);       // 7 列
const P = { top: FLOOR_Y - 1, block: WOOD, size: 2 };
let piles = [];
piles = piles.concat(b.pillarGrid({ ...P, xs: hallXs,   zs: [36, 42, 48] }));
piles = piles.concat(b.pillarGrid({ ...P, xs: stageXs,  zs: [54, 60, 66, 72] }));
piles = piles.concat(b.pillarGrid({ ...P, xs: [25, 31, 79, 85], zs: [54, 60] }));   // 翼廊
b.tieBeams({ pillars: piles, levels: [FLOOR_Y - 1], block: WOOD, extend: 1 });
b.tieBeams({ pillars: piles, levels: [35, 29, 23, 17], block: NUKI, extend: 1 });
// 礎石：柱脚周围地表换成石块
for (const p of piles) for (let dx = -1; dx <= 2; dx++) for (let dz = -1; dz <= 2; dz++) {
  const x = p.x + dx, z = p.z + dz;
  if (dx >= 0 && dx <= 1 && dz >= 0 && dz <= 1) continue;
  const gy = b.groundY(x, z, p.bottom + 1);
  if (gy !== null && Math.abs(gy - p.bottom) <= 1 && gy < FLOOR_Y - 2) b.set([x, gy, z], "polished_andesite");
}

// ---------- 本堂 ----------
b.foundation({ rect: [[25, 12], [86, 35]], top: FLOOR_Y - 1, block: "stone_bricks" });
b.floor({ rect: [[25, 12], [86, 49]], y: FLOOR_Y, block: "spruce_planks" });

// 外周柱（回廊柱）
const outer = [];
for (const x of hallXs) { outer.push([x, 12]); outer.push([x, 48]); }
for (const z of range(18, 42, 6)) { outer.push([25, z]); outer.push([85, z]); }
for (const [x, z] of outer) b.pillar({ at: [x + (x > CX ? 1 : 0), z + (z > 30 ? 1 : 0)], bottom: FLOOR_Y + 1, top: 55, block: WOOD });
// 头贯（朱）
b.fill([25, 55, 12], [86, 55, 49], VERMIL, { hollow: true });
b.clear([26, 55, 13], [85, 55, 48]);

// 身舍白壁
b.room({ rect: [[29, 16], [82, 45]], y: FLOOR_Y + 1, height: 12, wall: WALL,
         frame: { block: WOOD, every: 6 } });
// 正面（南）蔀戸：下部深色板，开三处门
b.fill([30, 43, 45], [81, 45, 45], "spruce_planks");           // 腰壁
b.fill([29, 49, 45], [82, 49, 45], WOOD);                       // 长押
for (const x of [45, 54, 63]) b.fill([x, 43, 45], [x + 3, 48, 45], "spruce_trapdoor", { props: { facing: "south", open: "true" } });
// 回廊栏杆（北、东、西）
b.railing({ path: [[25, 50], [25, 12], [86, 12], [86, 50]], y: FLOOR_Y + 1, block: "spruce_fence", cap: "spruce_slab" });

// 斗栱托檐
b.corbels({ rect: [[25, 12], [86, 49]], y: 54, block: "spruce_stairs", depth: 3 });

// 入母屋屋根（桧皮葺）
b.roof({ rect: [[25, 12], [86, 49]], y: 57, type: "irimoya", ridge: "x", pitch: 0.62, curve: 0.6,
         overhang: 6, cornerLift: 4, material: "dark_oak", fascia: "stripped_spruce_log",
         gableBlock: "spruce_planks", ridgeHeight: 2 });

// ---------- 舞台 ----------
b.floor({ rect: [[36, 50], [75, 73]], y: FLOOR_Y, block: BOARD });
b.fill([36, FLOOR_Y - 1, 73], [75, FLOOR_Y - 1, 73], WOOD);
b.railing({ path: [[36, 50], [36, 73], [75, 73], [75, 50]], y: FLOOR_Y + 1, block: "spruce_fence", cap: "spruce_slab" });

// ---------- 翼廊（东西对称）----------
b.symmetric({ axis: "x", center: CX }, b => {
  b.floor({ rect: [[25, 50], [32, 61]], y: FLOOR_Y, block: "spruce_planks" });
  b.fill([25, 51, 50], [32, 51, 61], VERMIL, { hollow: true });
  b.clear([26, 51, 51], [31, 51, 60]);
  b.railing({ path: [[25, 50], [25, 61], [32, 61]], y: FLOOR_Y + 1, block: "spruce_fence", cap: "spruce_slab" });
  b.roof({ rect: [[25, 50], [32, 61]], y: 52, type: "irimoya", ridge: "z", pitch: 0.8, curve: 0.4,
           overhang: 3, cornerLift: 1, material: "dark_oak", fascia: "stripped_spruce_log", gableBlock: "spruce_planks" });
});

for (const x of [25, 31, 79, 85]) for (const z of [54, 60])
  b.pillar({ at: [x, z], bottom: FLOOR_Y + 1, top: 50, block: WOOD, size: 2 });

// 釣灯籠
for (const x of [43, 49, 62, 68]) { b.set([x, 54, 50], "spruce_fence"); b.set([x, 53, 50], "lantern", { hanging: "true" }); }

// ---------- 植被 ----------
b.forest({ rect: [[0, 52], [111, 119]], count: 55, kinds: { cherry: 3, oak: 3, spruce: 1 }, minDist: 6,
           avoid: [[[30, 44], [81, 78]], [[14, 44], [97, 60]]], seed: 3 });
b.forest({ rect: [[0, 0], [12, 50]], count: 7, kinds: { pine: 2, oak: 1, cherry: 1 }, minDist: 6, seed: 5 });
b.forest({ rect: [[99, 0], [111, 50]], count: 7, kinds: { pine: 2, oak: 1, cherry: 1 }, minDist: 6, seed: 6 });

b.clear([92, 22, 81], [92, 22, 82]);   // 樱花垂枝的孤立叶片
