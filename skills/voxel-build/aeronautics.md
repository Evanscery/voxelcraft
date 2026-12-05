# Create Aeronautics 飞艇（只在 voxel_start 返回 `game.aeronautics` 时读）

场地来自装了 Create Aeronautics 的游戏时，`voxel_start` 的 `game` 段会列出这局游戏的模组和每个角色可用的**真实方块 id**。这时飞艇要能在游戏里组装起来、真的飞，而不只是看起来像飞艇。`b.craft({kind:"airship"})` 会自动改用游戏的真实规则核算（`mech.physics` 为 `"aeronautics"`），问题以 `aero_*` 报出。

**数值都来自这局游戏**：每个方块的质量读自游戏数据包（Sable 的 `physics_block_properties`，单位 kpg，没有规则的方块算默认值 1），levitite 的托举力读自 `floating_materials`。不要自己估重量，用 `b.weigh()`。

## 方块 id：`b.aeroBlock(角色, 偏好词?)`
不要凭记忆写模组方块 id，用 `b.aeroBlock` 取；目录里没有这个角色会直接报错，并列出有的角色。`b.gameBlocks("关键字")` 可以搜这局游戏的任意模组方块。

| 角色 | 是什么 | 规则 |
|---|---|---|
| `assembler` | 物理组装器 | **必需**。放在船体上。组装器只带走面或棱相接、用胶粘在一起的方块 |
| `levitite` | 悬浮材料 | 每块托举 = 游戏数据里的 lift_strength（常见 10）。**最多托住自重**：只能停在组装时的高度，不能爬升 |
| `burner` | 热气燃烧器 | 每台满红石最多供 500 m³ 热气。正上方必须直接是气囊内部的空气 |
| `vent` | 蒸汽口 | 每个最多 5000 m³ |
| `envelope` | 气囊方块 | 围出封闭的气囊；也计质量，并带来阻力 |
| `propeller` / `bearing` + `sail` | 螺旋桨 / 桨叶轴承加帆 | 要接到转动动力源。沿船轴放 = 前进 / 倒退（由转向决定），朝上放 = 升力，横放 = 转向 |
| `source` | 动力源（马达、蒸汽机、便携引擎、水车…） | 推进器所在的转动网络里至少一个 |
| `kinetic` | 传动轴、齿轮、齿轮箱 | 面相接连成网络 |
| `helm` | 舵轮、节流杆、导航桌 | 驾驶舱放一个 |
| `sensor` | 平衡 / 高度传感器 | 可选：自动配平、定高 |

## 怎么算（`mech` 里都有）
- **重量**：Σ 方块质量 × 重力 11。`mech.mass` 给 kpg、重心和最重的几种方块。
- **热气升力** = 1.5 × 热气体积 × 气压 p(y)。热气体积 = min(气囊封闭的空气格数, Σ燃烧器 500 + Σ蒸汽口 5000)。
- **气压** p：y63 为 1，y150 约 0.71，y263 约 0.45，y320 为 0。升力随高度下降，所以热气囊飞艇会停在升力 = 重量的高度（`mech.altitude.equilibriumY`）。
- **levitite** 托 min(Σlift_strength, 自重)；升力不够的部分要由热气或朝上的螺旋桨补。
- **推进**：螺旋桨推力约 RPM × (1 − v / (0.1·RPM)) × p，所以极速 ≈ 0.1·RPM；桨叶轴承推力 0.2 · 帆数^1.5 · RPM。气囊和羊毛块越多阻力越大（0.33/块）。`craft({rpm})` 设转速，缺省 64。
- **平衡**：Sable 按真实刚体模拟。升力中心与重心前后偏差超过船长的 8% 会报 `aero_trim`（会抬头 / 低头）；升力中心低于重心会报 `aero_top_heavy`（会翻）。

## 流程
```js
b.craft({ kind:"airship", name:"…", facing:"north" }, () => {
  // 1. 船体、舱室、货物、发动机：先放重的
  …
  // 2. 称重，定升力的量与位置
  const w = b.weigh();                       // w.aero.levitite.blocks / w.aero.hotAir.m3 / w.aero.hotAir.burners，w.com 是重心
  const lev = b.aeroBlock("levitite");
  // levitite 铺在重心正上方、对称；数量 = w.aero.levitite.blocks
  // 3. 想能升降：气囊（envelope 围成封闭空腔）+ 燃烧器在气囊开口正下方，数量 ≥ w.aero.hotAir.burners
  // 4. 推进：source → kinetic → propeller，面相接；舵轮放驾驶舱；组装器放在船体上
});
```
建完看 `mech.lift.canFly`、`mech.altitude`、`mech.propulsion.topSpeed` 和 `aero_*`。

## 常见问题
- `aero_no_assembler`：没有组装器。
- `aero_disconnected`：有些部分和船体不相连，组装时会留在原地。
- `aero_cannot_lift`：升力不够，消息里给了要加多少 levitite 或多少 m³ 气囊。
- `aero_hover_only`：只有 levitite，只能悬停。要能升降就加热气囊或朝上的螺旋桨。
- `aero_balloon_open`：气囊没封口，热气漏光。
- `aero_burner_short`：燃烧器太少，充不满气囊。
- `aero_burner_blocked`：燃烧器正上方被方块挡住。
- `aero_unpowered`：螺旋桨没接到动力源。
- `aero_no_axial`：没有沿船轴的螺旋桨，飞艇不能前进。
- `aero_trim` / `aero_top_heavy`：配平问题。
- `aero_no_helm`：没有操纵台。
- `aero_no_item`：用了生存模式拿不到的方块。

组装前，玩家要在游戏里给船体上胶（Honey Glue 之类）。这一步你做不了，写进 `b.note`。
