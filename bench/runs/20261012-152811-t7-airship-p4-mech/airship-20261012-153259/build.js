// 蒸汽朋克魔法飞艇「紫晶号」：艇首朝东 (+x)，1 格 ≈ 1 m
b.style("steampunk");
b.style({ wood:"dark_oak", glass:"glass" });

const CU = "waxed_cut_copper", CUB = "waxed_copper_block";
const ENV_X = -6, ENV_Y = 104;

b.craft({ kind:"airship", gas:"arcane", name:"紫晶号" }, () => {
  // ---------------- 船身（吊舱） ----------------
  const h = b.hull({ at:[0,0], deck:80, facing:"east", length:42, beam:11, depth:10, levels:2, levelHeight:4,
    bow:"pointed", block:"dark_oak_planks", deckBlock:"spruce_planks", wale:CU, portholes:{ every:3, block:"glass" } });
  const S = h.deck + 1;                                   // 甲板站立高度
  const Ls = [...h.levels].sort((a, c) => c.y - a.y);
  const U = Ls[0], D = Ls[1];                             // 上层舱、下层舱
  log("deck", h.deck, "levels", Ls.map(L => [L.y, L.height]), "s", h.sMin, h.sMax,
      "width", [-18, -10, 0, 10, 14, 17].map(s => h.width(s, h.deck)));
  const halfW = s => Math.max(1, Math.min(5, Math.floor(h.width(s, h.deck))));   // width() 是半宽

  // ---------------- 气囊 ----------------
  const env = b.envelope({ center:[ENV_X, ENV_Y, 0], length:66, radius:11, facing:"east",
    block:"smooth_sandstone", alt:"sandstone", gores:8,
    ribs:{ every:7, block:CU }, fins:{ size:7, count:4, block:"dark_oak_planks", edge:CU } });
  const envBot = x => env.bottomAt(x - ENV_X);

  // 吊索：甲板两舷 → 气囊底部，V 形张开
  for (const s of [-19, -14, -7, 6, 18]) for (const sg of [-1, 1]) {
    const p = h.at(s, sg * halfW(s), S);
    b.rope({ from:p, to:[p[0], envBot(p[0]) - 1, sg * 2] });
  }

  // ---------------- 甲板舱室 ----------------
  // 舰桥（船首，大窗）
  const bridge = [[10,-3],[16,3]];
  b.room({ rect:bridge, y:S, height:5, wall:"dark_oak_planks" });
  b.fill([16, S+1, -2], [16, S+3, 2], "glass");
  for (const z of [-3, 3]) b.fill([11, S+1, z], [15, S+3, z], "glass_pane");
  for (const [x, z] of [[10,-3],[10,3],[16,-3],[16,3]]) b.fill([x, S, z], [x, S+4, z], "stripped_dark_oak_log");
  b.roof({ rect:bridge, y:S+5, type:"gable", ridge:"x", pitch:0.6, overhang:1, material:CU, fascia:"stripped_dark_oak_log" });

  // 魔法核心舱（船中，紫晶玻璃罩 + 铜框）
  const core = [[-3,-4],[3,4]];
  b.room({ rect:core, y:S, height:5, wall:"purple_stained_glass" });
  for (const x of [-3, 0, 3]) for (const z of [-4, 4]) b.fill([x, S, z], [x, S+4, z], CUB);
  for (const z of [-2, 2]) for (const x of [-3, 3]) b.fill([x, S, z], [x, S+4, z], CUB);
  b.fill([-3, S+5, -4], [3, S+5, 4], CU + "_slab");
  b.fill([-1, S+5, -1], [1, S+5, 1], "purple_stained_glass");
  // 符文地板
  b.floor({ rect:[[-2,-2],[2,2]], y:h.deck, block:"polished_blackstone", pattern:"border", alt:"amethyst_block" });
  for (const [x, z] of [[-2,-2],[-2,2],[2,-2],[2,2]]) b.set([x, h.deck, z], "crying_obsidian");

  // 观景廊（船尾，三面玻璃）
  const lounge = [[-18,-3],[-10,3]];
  b.room({ rect:lounge, y:S, height:5, wall:"dark_oak_planks" });
  b.fill([-18, S+1, -2], [-18, S+3, 2], "glass");
  for (const z of [-3, 3]) b.fill([-17, S+1, z], [-11, S+3, z], "glass_pane");
  for (const [x, z] of [[-18,-3],[-18,3],[-10,-3],[-10,3]]) b.fill([x, S, z], [x, S+4, z], "stripped_dark_oak_log");
  b.roof({ rect:lounge, y:S+5, type:"gable", ridge:"x", pitch:0.6, overhang:1, material:CU, fascia:"stripped_dark_oak_log" });
  for (const z of [-4, 4]) b.gear({ at:[-14, S+2, z], axis:"z", r:2, block:CUB });

  // ---------------- 魔法核心：晶体反应炉 → 传动轴 → 两舷螺旋桨 ----------------
  const arc = b.engine({ at:[0, S, 0], facing:"east", kind:"arcane", size:1, name:"紫晶反应炉" });
  log("arcane output", arc.output, "kW", arc.kW);
  const o = arc.output, SY = S + 3;
  for (const sg of [-1, 1]) {
    const z = sg * 10, hub = [-6, SY, z];
    // 发动机舱罩（铜），传动轴从中穿过
    b.cylinder({ base:[-5, SY, z], radius:1, height:6, block:CUB, axis:"x" });
    b.shaft({ path:[o, [o[0], SY, o[2]], [o[0], SY, z], [-5, SY, z]] });
    b.propeller({ at:hub, facing:"east", r:4, blades:3 });
    // 舱罩支架：甲板舷边斜撑 + 上吊索
    b.rope({ from:h.at(-2, sg * halfW(-2), S), to:[-2, SY - 2, z] , block:"iron_bars" });
    b.rope({ from:[-2, SY + 2, z], to:[-2, envBot(-2) + 4, sg * 7] });
  }

  // 晶体导管：核心顶 → 气囊（向囊内注入浮升以太），周围悬浮晶石
  const top = envBot(0) - 1;
  for (let y = S + 6; y <= top; y++) b.set([0, y, 0], (y - S) % 3 === 0 ? CUB : "amethyst_block");
  const fy = S + 8;
  for (const [dx, dz] of [[2,0],[-2,0],[0,2],[0,-2]]) {
    b.set([dx / 2, fy, dz / 2], "end_rod", { facing: dx > 0 ? "east" : dx < 0 ? "west" : dz > 0 ? "south" : "north" });
    b.set([dx, fy, dz], "amethyst_block");
    b.set([dx, fy + 1, dz], "amethyst_cluster");
    b.set([dx, fy - 1, dz], "amethyst_cluster[facing=down]");
  }
  for (const [x, z] of [[-3,-3],[-3,3],[3,-3],[3,3]]) b.rope({ from:[x, S + 6, z], to:[Math.sign(x), envBot(x) - 1, Math.sign(z)] });

  // ---------------- 尾部蒸汽机 → 传动轴 → 尾桨 ----------------
  const st = b.engine({ at:h.at(-13, 0, D.y), facing:"west", kind:"steam", size:2, name:"主锅炉" });
  log("steam output", st.output, "kW", st.kW);
  b.shaft({ path:[st.output, h.at(h.sMin - 1, 0, st.output[1])] });
  b.propeller({ at:h.at(h.sMin - 2, 0, st.output[1]), facing:"east", r:4, blades:3 });
  // 烟囱 + 铜管（锅炉 → 甲板烟囱）
  for (const z of [-3, 3]) {
    b.pipe({ path:[[-10, D.y + 2, Math.sign(z) * 2], [-6, D.y + 2, Math.sign(z) * 2], [-6, D.y + 2, z], [-6, h.deck, z]], carries:"steam" });
    b.chimney({ at:[-6, z], y:S, top:S + 7, block:"polished_blackstone_bricks", smoke:false });
    b.set([-6, S + 8, z], "campfire[lit=true]");
  }

  // ---------------- 舱内功能分区 ----------------
  // 船尾两层通高的锅炉大厅：拆掉上层楼板，x=-9 砌隔墙（铁栏观察窗）
  const cx = c => c.x ?? c[0], cz = c => c.z ?? (c.length === 3 ? c[2] : c[1]);
  for (const c of U.cells) {
    const x = cx(c), z = cz(c);
    if (x <= -10) b.set([x, U.y - 1, z], null);
    if (x === -9) for (let y = U.y; y < U.y + U.height; y++)
      b.set([x, y, z], (y === U.y + 1 && Math.abs(z) <= 1) ? "iron_bars" : "dark_oak_planks");
  }
  b.floorplan({ clip:U.cells.filter(c => cx(c) > -9), y:U.y, height:U.height, doors:"door", rooms:[
    { name:"厨房", use:"kitchen", rect:[[-9,-6],[-1,6]], back:"west" },
    { name:"餐厅", use:"dining", rect:[[-1,-6],[9,6]] },
    { name:"船长室", use:"cabin", rect:[[9,-6],[22,6]], back:"east" },
  ]});
  b.floorplan({ clip:D.cells, y:D.y, height:D.height, doors:"door", rooms:[
    { name:"轮机舱", use:"engine", rect:[[-22,-6],[-4,6]], back:"west" },
    { name:"货舱", use:"cargo", rect:[[-4,-6],[8,6]] },
    { name:"船员舱", use:"bunks", rect:[[8,-6],[22,6]], back:"east" },
  ]});
  b.floorplan({ rect:bridge, y:S, height:5, doors:"door", rooms:[{ name:"舰桥", use:"helm", rect:bridge, back:"west", door:"west" }] });
  b.floorplan({ rect:core, y:S, height:5, doors:"door", decor:0.3, rooms:[{ name:"魔法核心舱", use:"arcane", rect:core, door:["east","west"] }] });
  b.floorplan({ rect:lounge, y:S, height:5, doors:"door", rooms:[{ name:"观景廊", use:"observation", rect:lounge, back:"east", door:"east" }] });

  // 楼梯：甲板 ↔ 上层（餐厅），上层（厨房）↔ 下层（轮机舱）
  b.stairwell({ from:[4, U.y, 2], dir:"east", to:S, width:2 });
  b.stairwell({ from:[-8, D.y, -1], dir:"east", to:U.y, width:2 });

  // 燃料舱：轮机舱尾的煤块
  for (const z of [-1, 1]) b.set(h.at(-19, z, D.y), "coal_block");
  
  // 甲板灯
  for (const s of [-8, 8, 19]) for (const sg of [-1, 1]) {
    const p = h.at(s, sg * Math.max(1, halfW(s) - 1), S);
    if (b.isEmpty(p)) { b.set(p, "dark_oak_fence"); b.set([p[0], p[1] + 1, p[2]], "lantern"); }
  }
});
