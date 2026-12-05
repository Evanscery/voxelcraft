---
name: voxel-build
description: 用 VoxelCraft DSL 生成体素 / Minecraft 建筑并通过多视图渲染迭代修正。当用户要求建造、复刻、设计 Minecraft 建筑或任何体素模型时使用。
---

# VoxelCraft 建筑工作流

你通过写 **JS 脚本**（调用 DSL）来生成体素建筑。不要逐个手写方块坐标，要用原语组合、循环和对称，优先用**组合构件**（`hall` / `tower` / `walls` / `facade` / `floorplan` / `pool`…），它们把构造逻辑和细部都做好了。
工具：`voxel_start` → `voxel_build`（初稿）→ 自动评论 → `voxel_build`（修正）→ `voxel_finish`。
辅助工具（不耗预算）：`voxel_materials` 按颜色/类别检索方块；`voxel_palette` 渲染候选材质色板。

## 流程：固定两轮（没有第三次构建）

1. **设计说明**（写在回复里，不调用工具）：
   - 风格：选一个 `b.style(...)` 预设（见下），或在预设上覆盖个别材料。
   - 尺度：建筑默认 1 格 = 0.5 m；载具与机械按 1 格 = 1 m（机械分析用的就是它）。把关键尺寸换算成格数。
   - 组成：主体、结构、屋顶、地形、附属物，各部分的包围盒与相互比例。
   - 材质调色板：3–6 种主材质，写出方块 id。
   - 该建筑最有辨识度的 3 个特征，它们是评判成败的标准。
   - **需求清单**：把需求里每一条明确要求（颜色、尺寸、构件、环境等）逐条编号。
2. 先读 `dsl-reference.md`（第一次使用时必须读完）；做飞艇、船、机器时再读 `mech.md`（场地来自装了 Create Aeronautics 的游戏时读 `aeronautics.md`）。然后 `voxel_start({name, prompt, site?})`。**需求里给了场地必须传 `site`**。
   - 文档就是全部接口：不要去读源码，也不要自己用 Bash 跑脚本试错——每多一次工具调用都要把整段上下文重读一遍，成本随脚本和对话长度成倍涨。用 `voxel_build` 返回的诊断来修。
3. **第 1 次 `voxel_build`：完整初稿。** 用 Write 把完整脚本写到 `script_path`，一次写全所有构件与细节（立面开间、窗、栏杆、础石、植被、水景……），不要留到以后补：只剩一次修改机会。
   - 返回：诊断 JSON + 四视图 + **独立评论员的意见**（服务端自动请，约 1–2 分钟）。
4. **第 2 次 `voxel_build`：修正。**
   - 先清零诊断里的 `issues`、`floating`、`pillars.ungrounded`、`fluid_leak`。
   - 然后按评论员意见和你自己对照需求清单的检查，列出最多 5 条修改，先轮廓比例、再结构、最后细节。评论员的建议是参考，与需求或构造常识冲突时以需求为准。
   - 只用 **Edit** 改 `script_path` 里需要动的段落，再构建；**不要用 Write 把整份脚本重写一遍**——重写要把整份脚本重新输出（最贵的一步），还容易丢掉初稿里已经做好的部分。改动大的段落也用 Edit 只换掉那一段。
   - 不确定细节时可以先 `voxel_render` 看一张大图（每轮最多 2 次，非必要不用）。
5. **`voxel_finish`**：在 summary 里写设计取舍、结果和已知不足。自评要严格（6=业余，8=熟练，10=专业）。

## 质量清单（写脚本时就对照）

1. **轮廓与比例**：远看剪影一眼可辨；主次体量、高宽比与实物一致。先在设计说明里算好尺寸。
2. **结构逻辑**：荷载路径清楚（柱、梁、扶壁、拱、台基）；没有悬空；承重构件与地面交接合理（础石、勒脚、台基）。
3. **层次与进深**：
   - 立面按开间组织（`facade` / `arcade` / `timberFrame` / `walls({windows})`），有门、窗、线脚，不是一整片平墙。
   - 屋檐、檐口有厚度和阴影（出檐 + `fascia`、`band` 线脚、托架）。
4. **材质与色彩**：3–6 种主材，明暗对比清楚。
   - 点缀色放在阳光照得到、视线正对的地方。
   - 大面积石材用 `weather` 加少量同色系变体。
5. **人尺度细节**：门窗、栏杆、灯、台阶（`stairs({railing:true})`）、烟囱、老虎窗、柱头……按风格取舍。
6. **地形与环境**：顺着原地形落脚，挖填适度；植被成簇（`forest`），不挡主体；近景 `groundCover`；水景不外溢。
7. **功能与室内**（有居住、使用功能的建筑）：
   - 用 `floorplan` 按用途划分房间，每个房间都要能从门走进去，层与层之间用 `stairwell` 连通。
   - `floorplan` 摆完家具会自动做软装（地毯、画与挂饰、墙角盆栽、桌上蜡烛、天花梁、补灯），风格跟随预设。
   - 外墙砌好后用 `adorn` 加窗下花箱、百叶、门灯、爬藤，房子才像有人住。
   - `voxel_build` 逐间检查：走不进、看不出用途（缺床、缺灶…）、太暗、太空、太挤、分区不合理（厨房离餐厅远、卧室贴着轮机舱）。
   - 有房间时 `voxel_finish` 输出分层平面（标房间名）、纵剖面和剖切透视，室内也会被看到：房间名要起得清楚。

## 风格预设

`b.style("medieval")` 之后，各构件没写的材料（木、柱、石、墙面、屋面、栏杆、玻璃、门）和构造习惯（屋顶类型与坡度、窗的样式、家具体系、斗栱）都取自预设；任何显式参数总是优先。`b.style({ roof:"deepslate_tile" })` 在当前预设上覆盖个别字段。不设时为 `generic`。

| 预设 | 木 / 柱 | 墙 / 石 | 屋面 | 习惯 |
|---|---|---|---|---|
| `generic` | oak / oak_log | white_terracotta / cobblestone | spruce，双坡 45° | 玻璃窗，西式家具 |
| `japanese` | spruce / stripped_spruce_log | white_concrete / stone | hiwada（近黑），入母屋 + 和式举折 | 障子、深出檐、回廊、斗栱 |
| `chinese` | dark_oak / red_terracotta | white_terracotta / smooth_stone | deepslate_tile，四坡 + 宋式举折 | 格子窗、斗栱 |
| `medieval` | spruce / dark_oak_log | white_terracotta / cobblestone | spruce，陡双坡 | 半木构、玻璃窗 |
| `gothic` | dark_oak / polished_deepslate | smooth_stone / cobbled_deepslate | deepslate_tile，很陡 | 尖拱窗、石栏杆 |
| `fantasy` | warped / stripped_warped_stem | smooth_quartz / calcite | warped，攒尖 | 浅蓝玻璃、紫水晶点缀 |
| `steampunk` | dark_oak / stripped_dark_oak_log | spruce_planks、bricks / polished_blackstone | waxed_cut_copper，双坡 | 铜门、铜点缀、玻璃窗 |

## DSL 速查（完整说明见 dsl-reference.md）

```js
// 东方木构殿堂（坡地）：hall 自动台基/柱网、开间立面、屋顶
b.style("japanese");
const [c] = b.scanSite({ main:[30,18], terrain:"slope" });          // 选址候选按分数排序
b.clearVegetation({ rect:c.bounds, margin:4 });
const h = b.hall({ rect:c.main, y:c.y, height:9, front:c.facing, accent:"red_terracotta" });
```
```js
// 西式礼拜堂 + 八角钟楼
b.style("gothic");
b.foundation({ rect:[[0,0],[14,30]], top:64, block:"stone_bricks" });
b.walls({ fp:[[0,0],[14,30]], y:65, height:10, block:"stone_bricks", door:{ edge:0, width:2 } });
for (const z of range(4, 26, 6)) { b.window({ at:[0,67,z], out:"west", kind:"pointed", width:3, height:5 }); b.buttress({ at:[-1,z+3], out:"west", y:65, height:9 }); }
b.window({ at:[7,70,0], out:"north", kind:"rose", width:7 });
b.roof({ rect:[[0,0],[14,30]], y:75, type:"gable", overhang:1 });
b.tower({ center:[7,34], r:5, sides:8, y:65, height:22, roof:"cone", windows:true, door:{ edge:2 } });
b.floorplan({ rect:[[0,0],[14,30]], y:65, height:9, rooms:[{ name:"中殿", use:"chapel", rect:[[0,0],[14,30]], back:"south" }] });
```
```js
// 奇幻：六角亭 + 法师塔 + 喷泉
b.style("fantasy");
const pav = b.regular([0,0], 6, 6);                                  // 六边形 footprint
b.floor({ fp:pav, y:64, block:"calcite" });
b.ringPillars({ fp:pav, top:70, every:3 });
b.roof({ footprint:pav, y:71, type:"pyramid", overhang:2, finial:["amethyst_block","end_rod"] });
b.tower({ center:[20,0], r:4, sides:0, y:64, height:26, roof:"onion", windows:true, battlements:true });
b.fountain({ center:[10,12], r:4, sides:8, tiers:2 });
```

```js
// 载具：船身 + 气囊 + 吊索 + 发动机→传动轴→螺旋桨，舱内按层分区（craft 之后自动做机械分析，见 mech.md）
b.style("steampunk");
// 船形大吊舱很重，真实气体托不动：奇幻设定用 arcane（6 倍浮力）+ 看得见的魔导核心
b.craft({ kind:"airship", gas:"arcane" }, () => {
  const h = b.hull({ at:[0,0], deck:80, facing:"east", length:41, beam:11, depth:10, levels:2, bow:"pointed" });
  const env = b.envelope({ center:[-5,98,0], length:56, radius:9, facing:"east", alt:"red_wool", gores:8 });   // 钝头在前，浮心略靠前：气囊后移对准吊舱
  b.engine({ at:h.at(0, 0, 81), kind:"arcane", facing:"east" });                                            // 甲板中央的魔导核心
  for (const s of [-12, 0, 12]) for (const w of [-4, 4]) { const p = h.at(s, w, 81); b.rope({ from:p, to:[p[0], env.bottomAt(s), p[2]] }); }
  const eng = b.engine({ at:h.at(h.sMin + 6, 0, h.levels[1].y), facing:"west", kind:"steam" });   // 下层舱尾部
  const hub = h.at(h.sMin - 2, 0, eng.output[1]);
  b.propeller({ at:hub, facing:"east", r:4 });
  b.shaft({ path:[eng.output, h.at(h.sMin - 1, 0, eng.output[1])] });
  h.levels.forEach((L, i) => b.floorplan({ clip:L.cells, y:L.y, height:L.height, rooms:[ /* 每层 2–4 间：{name, use, rect, back} */ ] }));
});
```

- 核心：`set / fill / clear / replace / line / cylinder（axis 可横放） / ellipsoid / with / symmetric / repeat / range / mix / noise / groundY / get / log / style / entity / aloft`
- 平面形状：`regular / circle / footprint / walls / ringPillars`；`floor / deck / foundation / roof / pool` 都接受多边形 `fp`
- 组合构件：`hall / stilts / tower / facade / floorplan / furnish / stairwell`
- 结构构件：`pillar / pillarGrid / beam / tieBeams / floor / deck / railing / wall / room / door / stairs / corbels / roof / bridge / foundation / band / weather`
- 西式/通用：`arch / arcade / portal / window / column / buttress / battlements / timberFrame / chimney / dormer / dome / spiralStair / ship`
- 规模化：`prefab / layout / focal`（组群、村落：定义一次、批量落位）
- 室内与软装：`floorplan / furnish / decorate / adorn / stairwell`
- 载具与机械：`craft / hull / envelope / engine / shaft / propeller / gear / pipe / rope / part`（`mech.md`）
- 水景与液体：`pool / stream / moat / fountain / well / pier / boat`
- 地形与植被：`terrain / tree / forest / groundCover`；曲线 `profile / cliffProfile`
- 场地：`scanSite / siteY / slopeAt / siteInfo / grade / excavate / embank / clearVegetation / retainingWall`

## 场地任务（在给定的真实地形上建造）

`voxel_start({..., site:"<名称或扫描文件>"})` 会把一块游戏里扫描来的地形（局部坐标 x∈[0,W)、z∈[0,D)，y 为真实高度）预载为地形方块，**不要再用 `terrain()` 另造地形**。返回场地摘要（高程、下坡方向 `downhill`、坡度分布、树木与水体、平缓候选区）和一张高程图。场地里可能有模组方块：它们是地形，原样保留。建造默认用原版方块；`voxel_start` 返回 `game` 段时，这局游戏的模组方块也可以用（写全 id `ns:block`，用 `b.gameBlocks(关键字)` 查有哪些，不要凭记忆编 id）。有 `game.aeronautics` 时，做飞艇前先读 `aeronautics.md`。

场地是给定的，不需要为它的属性（坡缓、高差小、位置平淡）辩护或补偿；要做好的是建筑**如何落在这块地上**。

1. **选址**：用 `scanSite` 定量比较几个位置，不要目测。按建筑的需要给参数（主体尺寸、可选的正面附属体、`terrain:"slope"|"flat"`、`water:"prefer"` 临水、`drop` 附属体前沿净空），它返回按分数排序的候选，logs 里列出前几个。分数只是参考：需求对位置有明确要求时以需求为准。
2. **读地形**：用 `siteY(x,z)`（原地面高度）和 `slopeAt(x,z)` 计算，不要猜高度。柱子 `bottom:"ground"` 会自动落地。
3. **少动土，顺应地形**：
   - 坡地上用退台（`terrace`：一级级挡土墙 + 种植台面）、阶梯式基座（`foundation({batter:true})`）、柱网（`hall` 的自动台基 / `stilts`）或挡土墙（`retainingWall`）落脚，不要把山削平，也不要砌一整块几层楼高的直墙台基（报 `tall_plinth`）。
   - 平地上用台基、勒脚把建筑抬离地面一两格，交接处有收口（台阶、线脚）。
   - `clearVegetation` 先清掉占地内的树，不要留下半截树。
   - 靠近场地原有水面时，开挖不要挖穿岸边（会报 `fluid_leak` 的 breach）。
4. **看 `site_integration`**：
   - `earthworkPerFootprint` > 3 或 `maxCut` > 12 会报 `excessive_earthwork`。
   - `trees.partial` 必须为 0。
5. 成品图按建筑取景（`walls`/`hall` 的门或 `voxel_finish({yaw})` 决定正面）。`voxel_finish` 另有一张整块场地的鸟瞰图。

## 水景与液体

液体可以建：`pool`（方池、八角池、自然池塘）、`stream`（溪流、水渠，下坡自动跌水）、`moat`（护城河，可用岩浆）、`fountain`、`well`、`pier`（码头栈桥）、`boat`（船是实体）、`ship`（方块砌的大船）。
- 自建的水在游戏里会流动：每格水的侧面和下方必须是实心方块或别的水，否则 `voxel_build` 报 `fluid_leak` 并给出漏点坐标。用这些 op 时池壁、池底已经做好；手工 `set("water")` 时自己围好。
- 栅栏、楼梯、半砖、活板门、灯笼、锁链等可含水方块放进水里会自动 `waterlogged`，码头桩柱不会把水挖空。

## 载具、悬浮物与机械

- 飞艇、船、机器放进 `b.craft({kind, ...}, () => {...})`：会算重量、浮力、配平、推力、动力链、尾翼和驾驶位，问题以 `mech_*` 报出（`mech.md`）。不需要机械分析的浮空物（浮空岛）用 `b.aloft(() => {...})`。悬空检查只要求整体自成一体，部件之间必须面相接（吊索用 `rope`，它是面相接的阶梯线）。
- 动力要看得见、接得上：`engine` → `shaft` → `propeller`，管路 `pipe`、齿轮 `gear` 加强机械感。
- 船身用 `hull`（不是 `ship`）：它有内部楼层，`levels[i].cells` 直接给 `floorplan({clip})` 分舱；`hull().at(s, w, y)` 按船长/船宽定位，船首尾、两舷对称的构件用它算坐标。
- 气囊用 `envelope`，吊索从船身甲板边拉到 `bottomAt(s)`；推进器放在侧面、尾部这些看得见的位置，左右成对。
- 重心对准浮心：吊舱、发动机、燃料挂在气囊正下方，前后居中；吊舱用木材，砖石和金属块很重。
- 比例：气囊通常比船身长、宽；吊舱/船身挂在气囊下方，两者之间留出能看见吊索的空隙（几格），不要贴死。

## 构图与比例

- 附属体（翼楼、门廊、钟楼、前院）和主体的比例比绝对尺寸更要紧：附属体明显从属于主体，不和主体抢体量。
- 远看要有主次和通透感：重复构件（柱、窗、栏杆、城垛）间距均匀、不必加密；构件太密在成品图上会糊成一块。
- 主体前方（视线方向）不要种高树挡住关键构件。
- 围着庭院或贴着主体的连廊（拱廊、柱廊）用单坡顶 `roof({type:"shed", rise:<高的一侧>})` 靠在主体墙上，转角处两段单坡相交；不要每一段各起一个双坡顶。
- `hall` / `stilts` 的屋顶与地板缺省值已按风格调好，一般只传材质类参数。
- `voxel_finish({yaw})`：成品图对准建筑正面、最有辨识度的一侧。

## 规模（不要盲目做大）

- 成本跟脚本长度走，不跟方块数走。作品变大时，脚本不应该跟着变长。
- 单体建筑（长边 ≤ 60 格）直接用组合构件写。
- 组群和村落（60–200 格）：主体手写，重复的次要建筑用 `prefab` 定义一次，再用 `layout` 沿路、成环或散布批量摆放；每栋用 `v.pick` / `v.int` 做出差异。
- 长边超过约 90 格时，成品图上的细节会看不清：用 `focal` 标出主入口、主体这类要被看清的地方，成品会额外出特写。
- 分区多的大作品容易每个区都只有体块。每个区用一个 `focal` 标出来（最多 4 个），`voxel_build` 会逐区统计细节并点名最朴素的区；重复的次要建筑用 `variants` 混几种户型。
- 比起堆更多方块，宁可把主体做精：大而空泛的作品不比小而精的好。

## 材质与配色

- `mix()` 只混**同一色调**的方块，变体占比 ≤ 20%。地板、墙面这类大平面宁可用单一材质，再用 `weather` 加少量同色系变体。
- 灯笼、萤石、海晶灯、点亮的红石灯/铜灯在渲染里自发光，檐下、门口、室内的光源会被看见。
- 墙面与屋面、柱与墙要拉开明度：浅墙深顶、深柱浅墙是最稳的组合。`dark_oak` 在渲染里偏中褐，想要近黑屋面用 `blackstone` / `deepslate_tile`（日式预设的 `hiwada`）。
- 风格配色要点见 `materials.md`；各预设已给出一套可用的默认值。

## 常见坑

- 方块用原版 1.21 id（或 `game` 段里这局游戏的模组方块 id）；拼错时 issues 会给出候选。
- 楼梯、原木、门的朝向由原语自动设置；手动 `set` 时自己传 `{facing:"east"}` 等。`door` 的 `facing` 是门朝外的方向。
- 先有地面，再建依赖地面的东西。`bottom:"ground"` 的柱子会插入地面 1 格。
- `hall` 的 `y` 是室内地面（地板在 y-1）；与它相接的平台 `stilts({top: y-1})`，地板才齐平。
- 多边形 `walls` 的 `door.edge` / `windows.skip` 是边的下标：先 `b.footprint(fp).edges` 看每条边的朝向 `out` 再选。
- 方块上限 40 万个，脚本执行超时 20 秒（`scanSite` 很快，可以放心调用）。

## 读图须知

- 合图四格：
  - FRONT：从南往北看，横轴 x。
  - SIDE：从东往西看，横轴 z，向右递减。
  - TOP：北在上，横轴 x，纵轴 z 向下递增。
  - PERSPECTIVE：从东南俯视。
- 正交图刻度是**方块坐标**，可直接对照脚本里的数字。坐标系：+x=东，+z=南，+y=上。
