---
name: voxel-build
description: 用 VoxelCraft DSL 生成体素 / Minecraft 建筑并通过多视图渲染迭代修正。当用户要求建造、复刻、设计 Minecraft 建筑或任何体素模型时使用。
---

# VoxelCraft 建筑工作流

你通过写 **JS 脚本**（调用 DSL）来生成体素建筑。不要逐个手写方块坐标，要用原语组合、循环和对称。
工具：`voxel_start` → `voxel_build`（返回诊断 JSON + 四视图）→ 可选 `voxel_render` → `voxel_finish`。

## 流程

1. **设计说明**（写在回复里，不调用工具）：
   - 尺度：默认 1 格 = 0.5 m，除非用户另有要求。把关键尺寸换算成格数。
   - 组成：主体、结构、屋顶、地形、附属物，各部分给出包围盒坐标。
   - 材质调色板：3–6 种主材质，写出具体方块 id。
   - 该建筑最有辨识度的 3 个特征，它们是评判成败的标准。
2. `voxel_start({name, prompt})`，得到 `run_id` 和 `script_path`。
3. 用 Write 把完整脚本写到 `script_path`，然后调用 `voxel_build({run_id, script_path})`。
4. **看图 + 看诊断**，写出本轮评审：
   - 与设计说明对照：轮廓/比例对不对？3 个关键特征是否清晰可辨？
   - 诊断：`issues`（未知方块、非法属性）、`floating`（悬空块）、`pillars.ungrounded`（柱子没落地）必须清零。
   - 列出**最多 3 条**本轮要改的点，按影响排序。
5. 用 **Edit** 修改脚本（不要整份重写），再 `voxel_build`。重复第 4–5 步。
6. 满足以下任一条件时，调用 `voxel_finish({run_id, summary, self_score})`：
   - 关键特征都到位、诊断干净；
   - 返回 `remaining: 0`、`stagnant: true`，或提示「预算已用尽」；
   - 连续两轮改进不明显。
   **不追求完美，预算是硬上限**：被拒绝后不要反复重试 build，直接 finish。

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
构件：`pillar / pillarGrid / beam / tieBeams / floor / deck / railing / wall / room / door / stairs / roof / foundation / terrain / tree`

## 常见坑

- 方块用原版 1.21 id（`spruce_planks`、`dark_oak_stairs`、`stripped_spruce_log`）。拼错时 issues 会给出候选。
- 楼梯、原木、门的朝向由原语自动设置；手动 `set` 时自己传 `{facing:"east"}` 等。
- 先建地形，再建依赖地面的东西。`bottom:"ground"` 的柱子会插入地面 1 格。
- 大面积重复结构用循环或 `repeat`/`symmetric`，不要复制粘贴。
- 方块上限 40 万个，脚本执行超时 20 秒。
