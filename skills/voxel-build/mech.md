# 机械与载具（只在做飞艇、船、机器时读）

把整机放进 `b.craft(...)`，构建后服务端会按真实的物理量级检查它：多重、浮力够不够、重心在哪、动力有没有接到螺旋桨、能跑多快、尾翼够不够、驾驶舱在哪。结果放在 `voxel_build` 的 `mech` 里，问题以 `mech_*` 列在 `issues` 里，每条都写了怎么改。**机械分析按 1 格 = 1 m 算。**

```js
b.style("steampunk");
b.craft({ kind:"airship", gas:"hydrogen", name:"云雀号" }, () => {
  const env = b.envelope({ center:[0,60,0], length:64, radius:11, facing:"north", fins:{ size:7 } });
  const deck = 60 - 11 - 6;
  const h = b.hull({ at:[0,-4], deck, facing:"north", length:20, beam:7, depth:3, bow:"round", levels:0 });
  for (const s of [-7, 7]) for (const w of [-2, 2]) b.rope({ from:h.at(s, w, deck+1), to:env.at(s, w, -env.radius) });
  const e = b.engine({ at:[0, deck+1, -2], facing:"south", kind:"steam" });   // 输出轴朝艇尾
  b.set([2, deck+1, -4], "coal_block");                                         // 燃料舱
  b.propeller({ at:[0, e.output[1], 7], facing:"north", r:3 });
  b.shaft({ path:[e.output, [0, e.output[1], 6]] });                           // 轴与桨毂面相接
  b.floorplan({ rect:[[-2,-11],[2,-7]], y:deck+1, height:3, rooms:[{ name:"驾驶舱", use:"helm", rect:[[-2,-11],[2,-7]] }] });
});
```

## 声明整机 `craft({kind, gas?, realism?, facing?, name?, crew?}, fn?)`
- `kind`：`airship` 飞艇 / 浮空船，`ship` 水面船，`machine` 地面机器（风车、磨坊、工厂），只查质量和动力链。
- `fn` 里放下的方块就是这台机器（码头、系留塔等地面设施放在 `fn` 外面）。飞艇自动按 `aloft` 处理悬空。
- `facing`：船首方向，缺省取气囊或船体的 `facing`。
- `gas`：浮升气体，每立方米能托起：

| gas | kg/m³ | 托 1 t 要的气囊内部体积 |
|---|---|---|
| `hydrogen`（默认） | 1.10 | 约 910 m³ |
| `helium` | 1.02 | 约 980 m³ |
| `hot_air` | 0.28 | 约 3600 m³ |
| `arcane`（奇幻） | 6.6 | 约 150 m³，要有看得见的魔导核心（`engine({kind:"arcane"})`） |

- `realism`：`fantasy`（默认）浮力不足时提示可以改用 arcane；`real` 只给真实方案。

## 部件
这些构件建造时会**自动登记**成部件，分析就靠它们：
- `envelope`：囊内空格是浮升体积（里面再放方块会占掉体积）；蒙皮和尾翼不论画成什么方块都按织物算重；尾翼按竖直 / 水平分别计面积。
- `hull` / `ship`：船体排水体积；`ship` 的帆算推进（风力）。
- `propeller`：推进器。推力方向由桨距决定，轴线沿船长的都算前进推力，竖直轴的算升力。
- `engine`：动力源（功率见下）。`shaft`、`pipe`、`gear`：传动，会把动力连到与它们**面相接**的部件。

自己砌的部件用 `b.part(kind, {at, cells, name?, data?})` 登记，`cells` 是格坐标数组：
- `lift`：自建气囊或气室，`cells` 为囊内空格。
- `control_surface`：自建尾翼或舵，`data:{plane:"vertical"|"horizontal"}`。
- `thruster`：自建推进器，`data:{facing, r, self?}`。
- `power`：自建动力源，`data:{source, kW}`。
- `machine`：用力的机器，`data:{kW}`，需要接到动力。名字含 helm / wheel 的算驾驶位。
- `hull`：自建船体，`cells` 为船壳包住的全部格。

## 动力与推力
- 默认功率（`size` 档按平方放大）：蒸汽 90 kW、内燃 140 kW、魔导 180 kW、发条 15 kW。
- 推力按动量理论：半径 3 的螺旋桨接 90 kW，静推力约 6 kN。最高速度看总功率与气囊大小，报告给出 km/h。
- 续航：蒸汽机烧 `coal_block`（800 kg/块），内燃机烧 `barrel`（当油桶）。燃料不够 2 小时会提示。
- 每个推进器都要接上动力：`shaft` 从 `engine().output` 拉到桨毂；`selfPowered:true` 用于风车、魔法驱动的桨。

## 平衡与操纵（设计要点）
- **重心在浮心正下方**：吊舱、发动机、燃料挂在气囊下面，前后位置对准浮心。钝头尖尾的气囊，浮心在中点略靠前。前后偏几米就会俯仰十几度（`mech_trim` 会说往哪挪多少 kg）。
- **吊舱离气囊越远越稳**（摆长）；气囊上方不放重物。
- **左右对称**：推进器成对或放在中线上，否则报 `mech_thrust_asym`。
- **尾翼**放在艇尾。竖直、水平尾翼的面积各 ≥ 0.1 × 气囊体积^⅔，`envelope` 的 `fins.size` 调大即可。
- **驾驶舱在前部**：`floorplan` 房间 `use:"helm"`，前墙开窗。
- **材料轻**：吊舱用木板、蒙皮用织物；砖石、金属块、机器都很重，报告的 `mass.heaviest` 列出最重的几类。
- **船**：
  - 排水量要大于整机重量。贴着船壳的水面就是实际水线。
  - 稳性高 GM < 0.3 m 会翻：桅杆和上层建筑太重或船太窄，就在舱底放压舱。
  - 船尾要有舵：竖直的 `control_surface`。

## 问题一览
| issue | 意思 |
|---|---|
| `mech_lift` | 浮力不足：差多少吨、要多大气囊、最重的是什么 |
| `mech_no_lift` / `mech_arcane_core` | 没有浮升部件 / 用了 arcane 却没有魔导核心 |
| `mech_trim` / `mech_roll` / `mech_top_heavy` | 前后、左右重心偏，或重心不在浮心下方 |
| `mech_unpowered` / `mech_engine_idle` / `mech_fuel` | 推进器没接动力 / 发动机空转 / 燃料不够 |
| `mech_no_thrust` / `mech_thrust_asym` | 没有前进推进 / 推力左右不对称 |
| `mech_fins` / `mech_fins_position` | 尾翼面积不够 / 尾翼不在艇尾 |
| `mech_helm` / `mech_helm_position` | 没有驾驶位 / 驾驶位在后部 |
| `mech_no_hull` / `mech_sinks` / `mech_sinks_deeper` / `mech_capsize` / `mech_rudder` | 船：没有船体 / 会沉 / 吃水比画的深 / 会翻 / 没有舵 |
