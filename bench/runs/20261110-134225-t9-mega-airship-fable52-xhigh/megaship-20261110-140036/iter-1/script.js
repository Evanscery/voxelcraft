// 天穹旗舰「星炉号」— 蒸汽 × 魔导巨型硬式飞艇（1 格 = 1 m，船首朝东 +x，右舷 +z）
b.style("steampunk");
const D = 40, Y = D + 1, GAP = 18, LE = 232;
const CU = "waxed_copper_block", CUT = "waxed_cut_copper", OAK = "dark_oak_planks", LOG = "stripped_dark_oak_log";
const mod = (i, n) => ((i % n) + n) % n;
// 统一的魔导纹样：紫晶导体 + 每 6 格一颗发光节点（船体符文带、气囊赤道/腹线共用）
const rune = i => { const k = mod(i, 6); return k === 0 ? "sea_lantern" : k === 3 ? "crying_obsidian" : "amethyst_block"; };
// 统一的「铜包晶体」环材：铜 / 发光 / 铜 / 紫晶（悬浮环、附魔桨环共用）
const ringMat = i => { const k = mod(i, 4); return k === 0 ? "sea_lantern" : k === 2 ? "amethyst_block" : CU; };
const sideZ = (x, y, sg, from = 60) => { for (let z = sg * from; z * sg >= 0; z -= sg) if (!b.isEmpty([x, y, z])) return z; return null; };
const upTo = (x, y0, z, max = 80) => { for (let y = y0; y < y0 + max; y++) if (!b.isEmpty([x, y, z])) return y; return null; };
// 可复用：竖立的环（yz 平面，4 连通）
const hoop = (x, cy, cz, r, pick) => { for (let dy = -r - 1; dy <= r + 1; dy++) for (let dz = -r - 1; dz <= r + 1; dz++) if (Math.abs(Math.hypot(dy, dz) - r) <= 0.71) b.set([x, cy + dy, cz + dz], pick(Math.round(Math.atan2(dy, dz) * r))); };

// 可复用小构件（prefab：定义一次，批量落位）
const lamp = prefab("deck-lamp", b => { b.fill([0, 0, 0], [0, 1, 0], "dark_oak_fence"); b.set([0, 2, 0], "waxed_copper_bulb[lit=true]"); });
const gun = prefab("deck-gun", b => { b.set([0, 0, 0], "polished_blackstone"); b.set([0, 1, 0], "waxed_cut_copper_slab"); b.fill([0, 0, 1], [0, 0, 4], "polished_basalt[axis=z]"); });
const crystal = prefab("lev-crystal", b => {                       // 龙骨下的浮空晶石：铜环箍住的紫晶八面体
  b.fill([0, -1, 0], [0, 0, 0], "chain");
  for (let dx = -4; dx <= 4; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -4; dz <= 4; dz++) {
    const d = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    if (d <= 3) b.set([dx, -5 + dy, dz], d === 3 && (Math.abs(dx) === 3 || Math.abs(dy) === 3 || Math.abs(dz) === 3 || dy === 0) ? "sea_lantern" : "amethyst_block");
    else if (d === 4 && dy === 0) b.set([dx, -5, dz], CU);
  }
});

b.craft({ kind: "airship", gas: "arcane", name: "星炉号" }, () => {
  // ── 1 船身：3 层舱 + 主甲板 ──
  const h = b.hull({ at: [0, 0], deck: D, facing: "east", length: 170, beam: 29, depth: 17, levels: 3, levelHeight: 5, bow: "pointed", block: OAK, deckBlock: "spruce_planks", wale: CUT, portholes: { every: 4 } });
  const LV = [...h.levels].sort((p, q) => q.y - p.y);               // LV[0] 上层 … LV[2] 底层
  const bowX = h.at(h.sMax, 0, D)[0], sternX = h.at(h.sMin, 0, D)[0];
  const HALF = {}; for (let x = sternX - 3; x <= bowX + 3; x++) HALF[x] = Math.abs(sideZ(x, D, 1, 30) || 0);
  const HW = HALF[0];
  log("hull", { HW, bowX, sternX, lv: LV.map(L => [L.y, L.height, JSON.stringify(L.rect)]) });

  // 船壳腰带（落在各层楼板那一排，不压舷窗）：符文回路带（铜-符文-铜）+ 铆接装甲带（钢板 + 铜铆钉）
  const isOak = s => s.startsWith(OAK);
  const belt = (y, pick) => { for (let x = sternX - 2; x <= bowX + 2; x++) for (const sg of [-1, 1]) { const z = sideZ(x, y, sg, 30); if (z && isOak(String(b.get([x, y, z])))) b.set([x, y, z], pick(x)); } };
  const yA = LV[0].y - 1, yB = LV[1].y - 1;
  belt(yA + 1, () => CUT); belt(yA, rune); belt(yA - 1, () => CUT);
  for (const y of [yB, yB - 1]) belt(y, x => mod(x + y, 4) === 0 ? "waxed_chiseled_copper" : "light_gray_concrete");
  // 艏部观景廊：把上层舱艏段船壳换成铜框大窗
  for (let x = 64; x <= bowX; x++) for (const y of [LV[0].y + 1, LV[0].y + 2]) for (const sg of [-1, 1]) { const z = sideZ(x, y, sg, 30); if (z && isOak(String(b.get([x, y, z])))) b.set([x, y, z], mod(x, 4) === 0 ? CU : "glass"); }
  // 艉舷外露的曲柄齿轮 + 连杆 + 活塞缸
  for (const sg of [-1, 1]) { const gx = -72, gy = D - 8, gz = sideZ(gx, gy, sg, 30); if (gz) {
    b.gear({ at: [gx, gy, gz + sg], axis: "z", r: 4 });
    b.pipe({ path: [[gx + 3, gy, gz + 2 * sg], [gx + 9, gy, gz + 2 * sg]], block: "lightning_rod", joint: CU, carries: false });
    b.cylinder({ base: [gx + 10, gy, gz + 2 * sg], radius: 1, height: 5, axis: "x", block: CU });
  } }
  // 艏斜桅 + 引航晶灯
  b.fill([bowX + 1, D, 0], [bowX + 6, D, 0], LOG + "[axis=x]"); b.set([bowX + 7, D, 0], "sea_lantern");

  // ── 2 甲板建筑：舰桥塔（星图室 + 舰桥）/ 核心堂 / 艉楼（舰长室 + 露台）──
  const BR = [[34, -6], [54, 6]], CR = [[-8, -8], [8, 8]], SR = [[-80, -7], [-61, 7]];
  b.room({ rect: BR, y: Y, height: 5, wall: "spruce_planks", frame: { block: LOG, every: 4, beams: true }, windows: { every: 4, width: 2, height: 2, sill: 1 } });
  b.corbels({ rect: BR, y: Y + 3, block: "dark_oak_stairs", depth: 2, every: 4 });
  b.deck({ rect: [[32, -8], [56, 8]], y: Y + 5, block: OAK, railing: "iron_bars" });        // 舰桥翼廊
  b.room({ rect: BR, y: Y + 6, height: 5, wall: "glass", frame: { block: CU, every: 4, beams: true } });
  b.roof({ rect: BR, y: Y + 11, type: "hip", pitch: 0.5, overhang: 1 });
  b.room({ rect: CR, y: Y, height: 8, wall: "glass", frame: { block: CU, every: 4, beams: true } });   // 玻璃核心堂：从舷外就能看到反应炉
  b.roof({ rect: CR, y: Y + 8, type: "pyramid", pitch: 0.6, overhang: 1 });
  const core = b.engine({ at: [0, Y, 0], kind: "arcane", size: 3, facing: "west", name: "主魔导核心" });
  b.room({ rect: SR, y: Y, height: 5, wall: "spruce_planks", frame: { block: LOG, every: 4, beams: true }, windows: { every: 4, width: 2, height: 2, sill: 1 } });
  b.deck({ rect: [[-81, -8], [-60, 8]], y: Y + 5, block: "spruce_planks", openings: [[-60, 5], [-60, 6]] });
  b.stairs({ from: [-55, Y, 6], dir: "west", steps: 5, width: 2, block: "dark_oak_stairs", railing: true });

  // ── 3 楼梯：甲板 ↔ 上层 ↔ 中层 ↔ 底层（都在各层梯厅里），星图室 ↔ 舰桥 ──
  b.stairwell({ from: [19, LV[0].y, -4], dir: "east", to: Y });
  b.stairwell({ from: [19, LV[1].y, 2], dir: "east", to: LV[0].y });
  b.stairwell({ from: [19, LV[2].y, -4], dir: "east", to: LV[1].y });
  b.stairwell({ from: [36, Y, -4], dir: "east", to: Y + 6 });

  // ── 4 艉部主推进：轮机舱两台主汽机 → 传动轴穿出艉板 → 双桨（外套附魔环）+ 中央大舵 ──
  const L1 = LV[1], free = (x, y, z) => b.isEmpty([x, y, z]) && !b.isEmpty([x, y - 1, z]);
  let xE = -60;
  search: for (let x = sternX + 2; x < -46; x++) { for (let dx = -3; dx <= 4; dx++) for (let z = 4; z <= 8; z++) if (!free(x + dx, L1.y, z)) continue search; xE = x; break; }
  const hubX = sternX - 3; let sOy = L1.y + 1;
  for (const sg of [-1, 1]) {
    const e = b.engine({ at: [xE, L1.y, sg * 6], facing: "west", kind: "steam", size: 1, kW: 900, stack: false, name: "主汽机" });
    sOy = e.output[1];
    b.shaft({ path: [e.output, [hubX + 1, sOy, e.output[2]]] });
    b.propeller({ at: [hubX, sOy, e.output[2]], facing: "east", r: 5, hub: "sea_lantern", block: CUT });
    hoop(hubX, sOy, e.output[2], 6, ringMat);
    for (const dy of [6, -6]) for (let x = hubX + 1; x < sternX + 12 && b.isEmpty([x, sOy + dy, e.output[2]]); x++) b.set([x, sOy + dy, e.output[2]], LOG + "[axis=x]");
  }
  const rud = [];
  for (let x = sternX - 10; x < sternX; x++) for (let y = D - 15; y <= D - 2; y++) if (b.isEmpty([x, y, 0])) { b.set([x, y, 0], x === sternX - 10 || y === D - 15 ? CUT : OAK); rud.push([x, y, 0]); }
  b.part("control_surface", { at: [sternX - 5, D - 8, 0], cells: rud, name: "艉舵", data: { plane: "vertical" } });
  b.fill([-58, LV[2].y, -2], [-53, LV[2].y + 1, 2], "coal_block");                           // 煤舱燃料
  log("stern", { xE, hubX, sOy });

  // ── 5 舷侧推进吊舱 ×6（可复用函数）：笼式机舱 = 汽机 → 轴 → 桨 + 附魔环，外伸臂接船壳，魔力支管沿臂接到轴 ──
  const ZN = HW + 10, NX = [-62, -36, -10]; let busY = D - 10;
  const nacelle = (x0, sg) => {
    const zc = sg * ZN, y0 = D - 11, fx = x0 + 8;
    b.fill([x0 - 4, y0 - 1, zc - 2], [fx, y0 - 1, zc + 2], OAK);
    const e = b.engine({ at: [x0 + 2, y0, zc], facing: "west", kind: "steam", size: 1, kW: 250, name: "舷侧汽机" });
    const [ox, oy, oz] = e.output, hx = Math.min(ox - 3, x0 - 7);
    b.shaft({ path: [e.output, [hx + 1, oy, oz]] });
    b.propeller({ at: [hx, oy, oz], facing: "east", r: 4, hub: "sea_lantern", block: CUT });
    hoop(hx, oy, oz, 6, ringMat); hoop(fx, oy, oz, 6, () => CUT);
    for (const [dy, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) b.fill([hx, oy + dy, oz + dz], [fx, oy + dy, oz + dz], LOG + "[axis=x]", { onlyEmpty: true });
    b.fill([fx, oy - 6, oz], [fx, oy + 6, oz], OAK, { onlyEmpty: true }); b.fill([fx, oy, oz - 6], [fx, oy, oz + 6], OAK, { onlyEmpty: true });
    for (const yy of [oy, oy - 1]) for (const xx of [fx, fx + 1]) for (let z = zc - sg * 7; z * sg > 0 && b.isEmpty([xx, yy, z]); z -= sg) b.set([xx, yy, z], OAK);
    b.rope({ from: [fx, oy + 7, zc], to: [fx, D, sg * (HALF[fx] + 1)], block: "chain" });
    b.pipe({ path: [[fx - 1, oy, sg * (HW + 1)], [fx - 1, oy, zc - sg * 3], [ox, oy, zc - sg * 3], [ox, oy, zc - sg]], block: "end_rod", joint: CU });
    busY = oy;
  };
  for (const x0 of NX) for (const sg of [-1, 1]) nacelle(x0, sg);

  // ── 6 排烟筒（锅炉舱两舷各两根）+ 并行干管：魔力母线（发光）与蒸汽母线（铜）共用卡箍，从核心一路到艉桨环 ──
  for (const x of [-23, -49]) for (const sg of [-1, 1]) {
    for (const y of [D - 6, D - 1]) for (let z = sg * (HW + 3); z * sg > 0 && b.isEmpty([x, y, z]); z -= sg) b.set([x, y, z], CU);
    b.chimney({ at: [x, sg > 0 ? HW + 2 : -HW - 3], y: D - 7, top: D + 9, block: CUT, size: 2, smoke: true });
  }
  const [cox, coy, coz] = core.output;
  for (const sg of [-1, 1]) {
    const zb = sg * (HW + 1), pts = [];
    for (let x = 6; x > hubX; x -= 12) pts.push([x, busY, zb]);
    b.pipe({ path: [[cox, coy, coz], [cox, D - 1, coz], [cox, D - 1, zb], [cox, busY, zb]], block: "end_rod", joint: CU });
    b.pipe({ path: [...pts, [hubX, busY, zb], [hubX, sOy, zb], [hubX, sOy, sg * 13]], block: "end_rod", joint: CU });
    b.pipe({ path: pts.map(p => [p[0], busY + 1, zb]), block: "lightning_rod", joint: CU });
  }

  // ── 7 舱室：甲板建筑 4 间 + 船身 3 层 16 间，隔墙自动开门，梯厅串起各层 ──
  b.floorplan({ rect: BR, y: Y, height: 5, rooms: [{ name: "星图室", use: "library", rect: BR, back: "east", door: "west" }] });
  b.floorplan({ rect: BR, y: Y + 6, height: 5, rooms: [{ name: "舰桥", use: "helm", rect: BR, back: "west", door: "south" }] });
  b.floorplan({ rect: CR, y: Y, height: 8, rooms: [{ name: "主魔导核心舱", use: "arcane", rect: CR, back: "north", door: ["east", "west"] }] });
  b.floorplan({ rect: SR, y: Y, height: 5, rooms: [{ name: "舰长室", use: "captain", rect: SR, back: "west", door: "east" }] });
  const rm = (name, use, x1, x2, back) => ({ name, use, rect: [[x1, -16], [x2, 16]], back });
  const plans = [
    [rm("艉舱酒吧", "tavern", -90, -58, "west"), rm("餐厅", "mess", -58, -34, "north"), rm("厨房", "galley", -34, -18, "north"), rm("炼金室", "alchemy", -18, 16, "north"), rm("上层梯厅", "corridor", 16, 30), rm("船员舱", "quarters", 30, 62, "north"), rm("艏观景廊", "observation", 62, 90, "west")],
    [rm("轮机舱", "engine", -90, -48, "east"), rm("锅炉舱", "boiler", -48, -16, "north"), rm("机械工坊", "workshop", -16, 16, "north"), rm("中层梯厅", "corridor", 16, 30), rm("图书馆", "library", 30, 90, "east")],
    [rm("煤舱", "storage", -90, -24, "west"), rm("主货舱", "cargo", -24, 16, "north"), rm("下层梯厅", "corridor", 16, 30), rm("锻造间", "forge", 30, 90, "east")],
  ];
  LV.forEach((L, i) => b.floorplan({ clip: L.cells, y: L.y, height: L.height, rooms: plans[i] }));

  // ── 8 称重 → 定气囊：中心对准重心，半径按所需魔导浮力取（留 30% 余量）──
  const w = b.weigh();
  const R = clamp(Math.ceil(Math.sqrt(w.need.arcane * 1.3 / (1.7 * LE))), 21, 27);
  const cx = clamp(Math.round(w.com[0]), -14, 14), cy = D + GAP + R;
  log("weigh", { t: w.t, com: w.com, need: w.need.arcane, R, cx, heaviest: w.heaviest });
  b.envelope({ center: [cx, cy, 0], length: LE, radius: R, facing: "east", block: "white_terracotta", alt: "light_gray_terracotta", gores: 16, ribs: { every: 12, block: CU }, fins: { size: Math.round(R * 0.7), count: 4, block: "red_terracotta", edge: CU } });
  // 气囊符文回路：赤道两条 + 腹线一条，把核心干管和三道悬浮环连成一张网
  const isSkin = s => s.includes("terracotta") && !s.startsWith("red");
  for (let x = cx - LE / 2; x <= cx + LE / 2; x++) {
    for (const sg of [-1, 1]) { const z = sideZ(x, cy, sg, 40); if (z && isSkin(String(b.get([x, cy, z])))) b.set([x, cy, z], rune(x)); }
    const yb = upTo(x, D + GAP, 0, 40); if (yb !== null && !String(b.get([x, yb, 0])).startsWith("red")) b.set([x, yb, 0], rune(x));
  }
  // 艇首铜帽 + 以太针
  let nx = cx + LE / 2 + 4; while (nx > cx && b.isEmpty([nx, cy, 0])) nx--;
  b.ellipsoid({ center: [nx - 2, cy, 0], radii: [4, 5, 5], block: CU, hollow: true });
  b.pipe({ path: [[nx + 3, cy, 0], [nx + 8, cy, 0]], block: "lightning_rod", joint: CU, carries: false }); b.set([nx + 9, cy, 0], "sea_lantern");

  // ── 9 连接：成对立柱 + 交错斜撑（每 12 格一榀）、艏艉吊索、核心晶体干管 ──
  const struts = { "-1": [], "1": [] };
  for (let x = -72; x <= 72; x += 12) for (const sg of [-1, 1]) {
    if (!(HALF[x] >= 7)) continue;
    const z = sg * (HALF[x] - 2), top = upTo(x, Y + 1, z, 60); if (top === null) continue;
    for (let y = Y; y < top; y++) for (const xx of [x, x + 1]) b.set([xx, y, z], (y - Y) % 6 === 5 ? CU : LOG);
    struts[sg].push({ x, z, top });
  }
  for (const sg of [-1, 1]) struts[sg].forEach((s, i, a) => {
    const n = a[i + 1]; if (!n || n.top - Y < 8 || s.top - Y < 8) return;
    const up = i % 2 === 0;
    b.rope({ from: [s.x + 2, up ? Y + 1 : s.top - 2, s.z], to: [n.x - 1, up ? n.top - 2 : Y + 1, n.z], block: "dark_oak_fence" });
  });
  for (const [x0, dx] of [[bowX, 14], [bowX, 30], [sternX, -14], [sternX, -30]]) { const yt = upTo(x0 + dx, D + GAP, 0, 50); if (yt !== null) b.rope({ from: [x0, Y, 0], to: [x0 + dx, yt - 1, 0], block: "chain" }); }
  const yT = upTo(0, D + GAP, 0, 30) || cy - R;
  for (let y = Y + 8; y <= yT; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {      // 干管：紫晶芯 + 发光节 + 铜卡箍
    const blk = (y - Y) % 4 === 0 ? CU : dx && dz ? null : dx || dz ? (y % 2 ? "sea_lantern" : "purple_stained_glass") : "amethyst_block";
    if (blk) b.set([dx, y, dz], blk);
  }

  // ── 10 魔法浮升：三道悬浮环（铜包晶体，四根辐条接气囊）+ 龙骨下五颗浮空晶石 ──
  for (const x of [cx - 66, cx, cx + 66]) {
    const r = Math.abs(sideZ(x, cy, 1, 50) || 0); if (!r) continue;
    for (const xx of [x, x + 1]) hoop(xx, cy, 0, r + 3, ringMat);
    for (const k of [1, 2]) for (const [dy, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.set([x, cy + dy * (r + k), dz * (r + k)], CU);
  }
  for (const x of [-60, -30, 0, 30, 60]) { const yk = upTo(x, D - 40, 0, 40); if (yk !== null) crystal.place({ at: [x, yk - 1, 0] }); }

  // ── 11 甲板人尺度细节：舷灯、舷炮（prefab 批量落位）──
  for (const sg of [-1, 1]) {
    for (const x of [-66, -42, -18, 6, 30]) if (HALF[x] >= 6) lamp.place({ at: [x, Y, sg * HALF[x]] });
    for (const x of [-54, -30, -6, 18]) if (HALF[x] >= 8) gun.place({ at: [x, Y, sg * (HALF[x] - 4)], facing: sg > 0 ? "south" : "north" });
  }

  // ── 12 特写 ──
  focal("主魔导核心", { at: [0, D + 8, 0], r: 16 });
  focal("舰桥", { at: [46, D + 8, 0], r: 16 });
  focal("艉部推进器组", { at: [sternX - 2, D - 8, 0], r: 18 });
  const fin = b.weigh(); log("final", { t: fin.t, com: fin.com, lift: fin.lift });
});
