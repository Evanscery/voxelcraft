// 清水寺 本堂 + 清水の舞台（1 格 = 0.5 m）
const b = build();
const CX = 47.5;              // 东西对称轴
const Y0 = 40;                // 本堂/舞台 地板面
const PLATEAU = 38;           // 坡顶地面

// ---------- 地形：北侧坡顶平地，向南陡降 ----------
const inHall = (x, z) => x >= 8 && x <= 87 && z >= 10 && z <= 30;
b.terrain({
  rect: [[0, 0], [95, 92]],
  height: (x, z) => {
    const fall = 1 - smoothstep(24, 74, z);            // 1 → 0，舞台正下方仍是陡坡
    let h = 13 + (PLATEAU - 13) * fall;
    h -= 7 * (1 - smoothstep(0, 13, Math.min(x, 95 - x))) * (1 - smoothstep(40, 72, z)); // 坡顶向两侧收
    const slope = smoothstep(26, 34, z) * smoothstep(92, 70, z);
    h += (fbm(x, z, 18) - 0.5) * 5 * slope;              // 坡面起伏
    h += 5 * smoothstep(0.55, 0.72, noise(x, z, 9, 3)) * slope;   // 岩石露头
    h += 4 * smoothstep(28, 46, Math.abs(x - CX)) * smoothstep(30, 60, z); // 两侧山脊，形成谷
    if (!inHall(x, z)) h += (fbm(x, z, 12, 3, 7) - 0.5) * 2 * (1 - slope);
    const edge = Math.min(x, 95 - x, z, 92 - z);
    h -= 3 * (1 - smoothstep(0, 6, edge));
    return h;
  },
});

// ---------- 懸造 柱网 ----------
const XS = [12, 21, 30, 39, 47, 55, 64, 73, 82];   // 关于 47.5 对称（size 2）
const PB = "stripped_spruce_log";
let pillars = [];
pillars = pillars.concat(b.pillarGrid({ xs: XS, zs: [14, 22, 30, 37, 44], top: Y0 - 1, block: PB, size: 2 }));
pillars = pillars.concat(b.pillarGrid({ xs: XS.filter(x => x >= 30 && x <= 64), zs: [52, 60, 68], top: Y0 - 1, block: PB, size: 2 }));
pillars = pillars.concat(b.pillarGrid({ xs: [12, 21, 73, 82], zs: [52], top: Y0 - 1, block: PB, size: 2 }));
// 贯：多层纵横拉结 + 地板下大引
b.tieBeams({ pillars, levels: [16, 22, 28, 34], block: "stripped_spruce_log", extend: 1 });
b.tieBeams({ pillars, levels: [Y0 - 1], block: "spruce_planks", extend: 0 });
// 礎石：每根柱脚一圈石座
for (const p of pillars) {
  const g = p.bottom + 1;
  b.fill([p.x - 1, g, p.z - 1], [p.x + 2, g, p.z + 2], "polished_andesite", { onlyEmpty: true });
}
// 坡顶石基
b.foundation({ rect: [[12, 14], [83, 26]], top: Y0 - 2, block: "stone_bricks" });

// ---------- 地板 ----------
b.floor({ rect: [[12, 14], [83, 45]], y: Y0, block: "spruce_planks" });
b.floor({ rect: [[12, 46], [28, 57]], y: Y0, block: "spruce_planks" });
b.floor({ rect: [[67, 46], [83, 57]], y: Y0, block: "spruce_planks" });
b.floor({ rect: [[29, 46], [66, 69]], y: Y0, block: "spruce_planks" });
// 舞台封边
b.beam([29, Y0 - 1, 69], [66, Y0 - 1, 69], "stripped_spruce_log");
b.beam([29, Y0 - 1, 46], [29, Y0 - 1, 69], "stripped_spruce_log");
b.beam([66, Y0 - 1, 46], [66, Y0 - 1, 69], "stripped_spruce_log");
// 栏杆：本堂回廊 + 翼廊 + 舞台 一圈
b.railing({
  path: [[12, 14], [12, 57], [29, 57], [29, 69], [66, 69], [66, 57], [83, 57], [83, 14]],
  y: Y0 + 1, block: "spruce_fence", cap: "spruce_planks", closed: true,
});

// ---------- 本堂 ----------
const W = [[14, 16], [81, 43]];
const WH = 12, WTOP = Y0 + WH;   // 墙 41..52
const frame = { block: "stripped_spruce_log", every: 6 };
b.wall({ from: [14, 16], to: [81, 16], y: Y0 + 1, height: WH, block: "white_concrete", frame });
b.wall({ from: [14, 16], to: [14, 43], y: Y0 + 1, height: WH, block: "white_concrete", frame });
b.wall({ from: [81, 16], to: [81, 43], y: Y0 + 1, height: WH, block: "white_concrete", frame });
b.wall({ from: [14, 43], to: [81, 43], y: Y0 + 1, height: WH, block: "white_concrete", frame });
// 正面下部 蔀戸（深色木格）
b.replace([15, Y0 + 1, 43], [80, Y0 + 7, 43], "white_concrete", "spruce_planks");
// 朱漆 长押 带
b.replace([14, Y0 + 9, 16], [81, Y0 + 9, 43], "white_concrete", "red_terracotta");
b.replace([14, Y0 + 8, 43], [81, Y0 + 8, 43], "spruce_planks", "red_terracotta");
// 正面柱与横材 朱漆
b.replace([14, Y0 + 1, 43], [81, WTOP, 43], "stripped_spruce_log", "red_terracotta");
b.corbels({ rect: W, y: WTOP - 2, block: "spruce_stairs", depth: 3 });
b.roof({
  rect: W, y: WTOP + 1, type: "irimoya", ridge: "x", pitch: 0.85, overhang: 7,
  curve: 0.65, cornerLift: 3, material: "dark_oak", fascia: "stripped_spruce_log",
  gableBlock: "spruce_planks", ridgeHeight: 2, ridgeEnds: 2, gableInset: 5, ridgeBlock: "polished_blackstone",
});

// ---------- 翼廊（楽舎） ----------
b.symmetric({ axis: "x", center: CX }, b => {
  const R = [[14, 44], [25, 55]];
  b.wall({ from: [14, 44], to: [14, 55], y: Y0 + 1, height: 8, block: "white_concrete", frame: { block: "stripped_spruce_log", every: 4 } });
  b.wall({ from: [14, 55], to: [25, 55], y: Y0 + 1, height: 8, block: "white_concrete", frame: { block: "stripped_spruce_log", every: 4 } });
  b.wall({ from: [25, 44], to: [25, 55], y: Y0 + 1, height: 8, block: "white_concrete", frame: { block: "stripped_spruce_log", every: 4 } });
  b.replace([14, Y0 + 6, 44], [25, Y0 + 6, 55], "white_concrete", "red_terracotta");
  b.replace([14, Y0 + 1, 44], [25, Y0 + 8, 55], "stripped_spruce_log", "red_terracotta");
  b.corbels({ rect: R, y: Y0 + 7, block: "spruce_stairs", depth: 2 });
  b.roof({ rect: R, y: Y0 + 9, type: "irimoya", ridge: "z", pitch: 0.8, overhang: 3,
    curve: 0.5, cornerLift: 1, material: "dark_oak", fascia: "stripped_spruce_log", gableBlock: "spruce_planks" });
});

// ---------- 植被 ----------
b.forest({ rect: [[0, 40], [95, 92]], count: 40, kinds: { cherry: 3, oak: 3, maple: 0.5 }, minDist: 7,
  avoid: [[[8, 40], [87, 62]], [[22, 62], [73, 84]]], seed: 3 });
b.forest({ rect: [[0, 0], [95, 12]], count: 10, kinds: { oak: 2, cherry: 1, spruce: 1 }, minDist: 8, seed: 5 });
b.forest({ rect: [[0, 14], [8, 50]], count: 3, kinds: { oak: 1, cherry: 1 }, minDist: 8, seed: 6 });
b.forest({ rect: [[88, 14], [95, 50]], count: 3, kinds: { oak: 1, maple: 1 }, minDist: 8, seed: 8 });
