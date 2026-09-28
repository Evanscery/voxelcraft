---
name: voxel-build
description: 用 VoxelCraft DSL 生成体素 / Minecraft 建筑并通过多视图渲染迭代修正。当用户要求建造、复刻、设计 Minecraft 建筑或任何体素模型时使用。
---

# VoxelCraft 建筑工作流

你通过写 **JS 脚本**（调用 DSL）来生成体素建筑。不要逐个手写方块坐标，要用原语组合、循环和对称。
工具：`voxel_start` → `voxel_build`（返回诊断 JSON + 四视图）→ 可选 `voxel_render` → `voxel_finish`。
辅助工具（不耗预算）：`voxel_materials` 按颜色/类别检索 1.21.1 全部方块；`voxel_palette` 渲染候选材质色板，用眼睛选材；`voxel_critique` 请一位独立评论员看图挑毛病。

## 流程

1. **设计说明**（写在回复里，不调用工具）：
   - 尺度：默认 1 格 = 0.5 m，除非用户另有要求。把关键尺寸换算成格数。
   - 组成：主体、结构、屋顶、地形、附属物，各部分给出包围盒坐标。
   - 材质调色板：3–6 种主材质，写出具体方块 id。
   - 该建筑最有辨识度的 3 个特征，它们是评判成败的标准。
   - **需求清单**：把用户需求里每一条明确要求（颜色、尺寸、构件、环境等）逐条编号列出。
2. `voxel_start({name, prompt, site?})`，得到 `run_id` 和 `script_path`。**需求里给了场地时必须传 `site`**，返回里会有场地摘要和高程图（见「场地任务」）。
3. 用 Write 把完整脚本写到 `script_path`，然后调用 `voxel_build({run_id, script_path})`。
4. **看图 + 看诊断**，按下面的「质量清单」逐项写出本轮评审，并给出严格自评分（见评分尺度）：
   - 诊断里的 `issues`、`floating`、`pillars.ungrounded` 必须清零。
   - **逐条核对需求清单，以「在渲染图里看得见」为准**，脚本里写了不算：放在檐下阴影里、被树挡住、面积太小的点缀，评委都看不到。看不到就加大面积、换到显眼位置，或者换更醒目的颜色。
   - 用评委的眼光看成品视角：画面中心最显眼的瑕疵是什么？先修它。
   - 列出**最多 3 条**本轮要改的点，按对整体观感的影响排序。优先改轮廓和比例，其次是结构，最后是细节。
   - 每轮至少用一次 `voxel_render` 看细节（换角度的 beauty 图，或关键部位的 single 大图），四视图太小，看不出细节问题。
5. 用 **Edit** 修改脚本（不要整份重写），再 `voxel_build`。重复第 4–5 步。
6. **何时 finish**：
   - 只有当清单全部通过、且严格自评 ≥ 9 时，才允许提前 finish；否则一直用到预算用完。
   - 返回 `remaining: 0`、`stagnant: true` 或「预算已用尽」时立即 finish，不要反复重试。

## 质量清单（每轮对照）

1. **轮廓与比例**：远看剪影是否一眼可辨？主次体量关系、高宽比是否与需求（或实物）一致？
2. **结构逻辑**：荷载路径清楚（柱、梁、托架、基座），没有悬空，承重构件与地形交接合理。
3. **层次与进深**：墙面退在柱/梁后面，屋檐有厚度和阴影（`fascia`、`corbels`、`overhang`），立面不是一张平板。
4. **材质与色彩**：3–6 种主材，明暗对比清楚，有点缀色；大面积表面加入少量同色系变化（`mix`），但不要花哨成噪点。
5. **人尺度细节**：栏杆（加 `cap` 做扶手，远看才看得见）、门窗、灯笼、台阶、檐下细节。
6. **地形与环境**：坡度有变化、自然过渡（自动材质），有岩石露头；植被成簇、疏密有致（用 `forest`），不要排成行，也不要挡住主体；近景撒 `groundCover`。
7. **（场地任务）地形融合**：看 `site_integration` 指标与图——建筑顺着原地形落脚，挖填量适度，没有半截树，改动过的地面与周边自然衔接。

## 评分尺度（自评要严格）

- 6 分：可辨认但明显业余（形体对，但平板、缺细节、有瑕疵）。
- 8 分：熟练的 Minecraft 建筑师水平（层次丰富，细节到位，没有明显问题）。
- 10 分：专业作品级。

`voxel_render` 用于看清细节，每轮最多 3 次，常用：
- `{views:["iso"]}`：单张大透视图
- `{section:{axis:"y", at:20}}`：y≤20 的水平剖面，检查内部与柱网
- `{kind:"beauty", yaw:-45}`：从西南方向看

## 读图须知

- 合图四格：FRONT（从南往北看，横轴 x）、SIDE（从东往西看，横轴 z、向右递减）、TOP（北在上，横轴 x、纵轴 z 向下递增）、PERSPECTIVE（从东南俯视）。
- 正交图的刻度是**方块坐标**，可以直接对照脚本里的数字。
- 坐标系：+x=东，+z=南，+y=上。

## DSL 速查（完整说明见 dsl-reference.md，第一次使用前务必先读）

```js
const b = build();                       // 全局也有 b
// 地形优先：后面的 pillar/tree/foundation 会自动落到地面
b.terrain({ rect:[[0,0],[47,39]], height:(x,z)=> 6 + Math.round(b.noise(x,z,14)*3), surface:"grass_block" });
b.foundation({ rect:[[10,10],[30,24]], top:9, block:"cobblestone" });
b.room({ rect:[[10,10],[30,24]], y:10, height:5, wall:"oak_planks", floor:"spruce_planks",
         frame:{ block:"stripped_oak_log", every:5 }, windows:{ every:5, width:2, height:2, sill:1 },
         doors:[{ side:"south", at:19, width:2 }] });
b.roof({ rect:[[10,10],[30,24]], y:15, type:"gable", pitch:1, overhang:1, material:"spruce", gableBlock:"oak_planks" });
b.symmetric({ axis:"x", center:20 }, b => b.set([12,11,25], "lantern"));   // 画一半，另一半自动镜像
b.tree({ at:[4,32], kind:"oak" });
```
```

核心：`set / fill / clear / replace / line / cylinder / ellipsoid / with / symmetric / repeat / range / mix / noise / groundY / get / log`
构件：`pillar / pillarGrid / beam / tieBeams / floor / deck / railing / wall / room / door / stairs / corbels / roof / bridge / foundation / terrain / tree / forest / groundCover`
曲线：`profile / cliffProfile`；场地：`siteY / slopeAt / siteInfo / grade / excavate / embank / clearVegetation / retainingWall`

## 场地任务（在给定的真实地形上建造）

`voxel_start({..., site:"mountain-1"})` 会把一块从 Minecraft 世界裁出的真实地形（128×128，局部坐标 x,z ∈ [0,127]，y 是真实高度，常在 60–130）预载为地形方块，**不要再用 `terrain()` 另造地形**。返回：
- 场地摘要：地面高程范围、四边平均高度与下坡方向（`downhill`，视野开阔的一侧）、坡度分布、树木与水体覆盖、`flatCandidates`（平缓候选区，含高程范围）。
- 高程图：色带 + 等高线（4 格一条，16 格加粗），红框为平缓候选区 F1…，坐标网格每 16 格。

做法：
1. **选址**：对照需求在图上选位置和朝向。例如舞台类建筑应建在坡面上、面向下坡方向、背靠山体；聚落和院落选平缓处。在设计说明里写出选址理由和建筑占地坐标。
2. **读地形**：脚本里用 `siteY(x,z)`（原地面高度，不含树和水）和 `slopeAt(x,z)`（坡度）来算柱高、台基、台阶长度，**不要猜高度**。例如柱子 `bottom:"ground"` 会自动落地；平台高度可取 `siteY` 在占地范围的最大值 + 若干。
3. **场地处理**（尽量少动土，顺应地形）：
   - `b.clearVegetation({rect, margin})`：先清掉建筑占地内的树（整棵清除，不会留半截）。
   - `b.grade({rect, y, blend})`：平整台地，外圈 `blend` 格自然过渡；`b.excavate` 只挖、`b.embank` 只填。
   - `b.retainingWall({path, top})`：高差大的台地边缘用挡土墙，比一大片填方自然。
   - 坡地上优先用**吊脚柱 / 舞台造 / 台基随坡跌落**，而不是把山削平。
   - **靠山一侧要坐实，架空只在下坡一侧**：主殿后部（上坡侧）用 `grade`/`excavate` 切出一级台地，让地板贴近原地面（架空 ≤ 2–3 格，或用石台基），懸造柱网只出现在向下坡伸出的舞台/前部。整座建筑都架在高柱上，读起来就是「漂浮」，评委会重罚。可以对照东、西剖面图检查：后墙脚应当接近地面。
   - 懸造柱网要有主次：舞台下最高、最密，本堂下随坡变短，直到在台地上消失。
4. **检查 `site_integration`**（voxel_build 返回）：
   - `cut` / `fill`：挖方、填方方块数，`earthworkPerFootprint` > 3 说明大挖大填。
   - `changedPct`：地形改动面积占比。
   - `trees.partial`：被建筑切成半截的树，**必须为 0**。有的话用 `clearVegetation` 清掉，或挪开建筑。
5. 四视图和 beauty 图会自动只画建筑周边的地形。最后的 `voxel_finish` 另有一张整块场地的鸟瞰图。

## 构图

- **场地留白适度**：地形范围一般只比建筑占地每边多出建筑尺寸的 20–35%，足以交代山坡、崖、植被的环境关系即可。场地过大，建筑在画面里就会变小，大片空地和地形剖面会抢戏。
- 成品图按建筑本体取景，场地边缘的剖面（沙盘侧面）尽量不要是整面笔直的岩壁，可以让地形在边缘前稍稍下降、带一点起伏。
- 主体前方（视线方向）不要种高树挡住关键构件。
- **尺度**：动手前用真实尺寸 ×2 换算成格数（1 格 ≈ 0.5 m）并写进设计说明，完工后在四视图上量一遍。附属体（翼廊、舞台）和主体的比例比绝对尺寸更要紧：舞台要是一个宽而深的平台，不能是夹在两翼之间的窄条。
- `voxel_finish({yaw})`：成品图对准建筑正面、最有辨识度的一侧（如清水寺的舞台）。缺省时，场地任务从下坡一侧斜 45° 拍。

## 材质与配色

- `mix()` 只混**同一色调**的方块（如 `stone_bricks` + `mossy_stone_bricks`，或 `spruce_planks` + `stripped_spruce_wood`），变体占比 ≤ 20%。深浅差别大的组合（`oak_planks` + `birch_planks`）远看就是噪点。地板、墙面这类大平面宁可用单一材质。
- 常用配色（按风格）：
  - 日式寺社：屋面 `dark_oak`（最深的木色）；在渲染里 `dark_oak` 仍偏中褐，**桧皮葺/深褐近黑的屋面**请用 `deepslate_tile` 或 `blackstone` 作屋面主材、`dark_oak` 作封檐和翼角；柱与贯用 `stripped_spruce_log` / `spruce`；白壁 `white_concrete` / `calcite`；朱漆 `red_concrete`（鲜）/ `red_terracotta`（暗）/ `mangrove_planks`；石基 `stone_bricks` / `polished_andesite`。
  - 中式殿阁：屋面 `deepslate_tile` / `mud_brick`；朱柱 `red_concrete` / `crimson_planks`；金黄点缀 `gold_block` / `yellow_terracotta`。
  - 欧式中世纪：`cobblestone` / `stone_bricks` 墙基，`oak` / `spruce` 木框 + `white_terracotta` 填充，屋面 `spruce` / `deepslate_tile`。
- 点缀色要放在**阳光能照到、视线正对**的地方（立面柱子、栏杆、檐口外沿），不要只放在深檐下面。

## 构件技巧

- 细的横向构件（贯、檩、栏杆扶手）用 `_slab` 更通透；粗的承重构件用 `_log` / `stripped_*_log`，也可以用 size:2 的粗柱。
- 格构不宜过密，否则远看像实心木箱。层距一般 4–6 格，并确认透过格构能看见后面的柱子。
- 屋檐三件套：`overhang` 深出檐 + `fascia` 檐口线 + 墙顶下方的 `corbels`。再加 `rafters:true` 椽子，檐下更有层次。
- **东亚屋顶一定要设 `style`（举折）**：`japanese`（日式寺社）/ `tang`、`song`（舒展）/ `ming`、`qing`（高耸）。屋面会由缓到陡连续变化，不再是一个斜面；再配 `cornerLift:1~3` 起翘翼角。
- 栏杆用 `style:"balustrade"`（有望柱和扶手），柱子加 `base` 础石，大面积地板用 `pattern` 做铺向或镶边，斗栱用 `corbels({style:"bracket", every:3~5})`。
- 地形先用函数塑形，默认的自动材质会处理草、土、岩的过渡，植被用 `forest` 撒。塑形要点：
  - 用 `fbm(x,z,scale)` 加起伏，别让平台是一块完全平整的方块。
  - 用 `smoothstep` 把坡顶、坡脚做圆，避免直角转折。
  - 大体块两侧也要有高差变化（山谷、山脊），而不是笔直的剖面。

## 常见坑

- 方块用原版 1.21 id（`spruce_planks`、`dark_oak_stairs`、`stripped_spruce_log`）。拼错时 issues 会给出候选。
- 楼梯、原木、门的朝向由原语自动设置；手动 `set` 时自己传 `{facing:"east"}` 等。
- 先建地形，再建依赖地面的东西。`bottom:"ground"` 的柱子会插入地面 1 格。
- 大面积重复结构用循环或 `repeat`/`symmetric`，不要复制粘贴。
- 方块上限 40 万个，脚本执行超时 20 秒。
