# VoxelCraft DSL 参考

脚本是普通 JS（同步执行），全局可用 `b`（或 `const b = build()`），以及 `range / mix / noise / fbm / smoothstep / lerp / clamp / rand / log / groundY / siteY / slopeAt / scanSite / prefab / layout / variants / focal` 这几个函数（等同于 `b.range` 等）。无 import，无文件/网络访问。
**坐标**：`[x,y,z]`，+x=东，+z=南，+y=上。**矩形**：`[[x1,z1],[x2,z2]]`，两端都包含。一格默认 0.5 m。
**方块**：原版 1.21 id，可带属性：`"spruce_stairs[facing=east,half=top]"`。也可传函数 `(x,y,z)=>"stone"|null` 按位置选材质。建造只能用原版方块（场地里的模组方块原样保留）。
**材料缺省值**来自当前风格 `b.style(...)`（见「风格」）：下文写「默认按风格」的参数不传时取风格里的木、柱、石、墙面、屋面、栏杆、玻璃、门。

## 核心

| 方法 | 说明 |
|---|---|
| `set([x,y,z], block, props?)` | 放一个方块；`block=null` 删除 |
| `fill(a, c, block, {hollow?, onlyEmpty?, props?})` | 长方体（含两角）；`hollow` 只留外壳；`onlyEmpty` 不覆盖已有 |
| `clear(a, c)` | 删除区域 |
| `replace(a, c, fromName, to)` | 区域内替换某种方块 |
| `line(a, c, block)` | 3D 直线 |
| `cylinder({base, radius, height, block, hollow?})` | 竖直圆柱，base 为底面中心 |
| `ellipsoid({center, radii:[rx,ry,rz], block, hollow?})` | 椭球 |
| `get([x,y,z])` / `isEmpty([x,y,z])` | 读方块（字符串或 null） |
| `groundY(x, z, fromY?)` | 该列 fromY 以下最高的实体方块 y（跳过树叶、花草），没有则 null |
| `range(a, c, step=1)` | 含两端的等差数组：`range(0,12,4)` → `[0,4,8,12]` |
| `mix({cobblestone:3, mossy_cobblestone:1})` | 返回按权重混搭的方块函数（按坐标确定，可复现） |
| `noise(x, z, scale=16, seed=0)` | 平滑噪声 [0,1) |
| `fbm(x, z, scale=24, octaves=4, seed=0)` | 分形噪声 [0,1)，多个倍频叠加，比 noise 更自然，适合地形起伏 |
| `smoothstep(a, b, x)` / `lerp(a, b, t)` / `clamp(v, lo, hi)` | 塑形用的数学工具：smoothstep 在 x 从 a 到 b 时由 0 平滑过渡到 1 |
| `rand(x,y,z)` | 确定性随机 [0,1) |
| `log(...)` | 输出调试信息（出现在 voxel_build 结果的 logs 里） |

### 变换（朝向属性会随之自动旋转/镜像）

```js
b.with({ offset:[20,0,0], rotate:90, mirror:"x" }, b => { ... })  // 先镜像→再绕 y 顺时针旋转(俯视)→再平移
b.symmetric({ axis:"x", center:15.5 }, b => { ... })               // 执行一次后，再以 x=15.5 为镜面执行一次（.5 用于偶数宽度）
b.repeat(5, [6,0,0], (b, i) => { ... })                            // 重复 5 次，每次偏移 [6,0,0]
```

### 风格 `style(preset | {...})`
`b.style("gothic")` 设定之后所有构件的缺省材料与构造习惯；`b.style({ roof:"deepslate_tile", glass:"glass" })` 在当前风格上覆盖个别字段；`b.styles()` 列出预设：`generic`（默认）/ `japanese` / `chinese` / `medieval` / `gothic` / `fantasy` / `steampunk`（深色木 + 砖 + 上蜡铜屋面、铜门、铜点缀）。返回当前风格对象。
字段：`wood`（木材族，派生 planks/stairs/slab/fence/door/trapdoor）、`post`（柱）、`beam`（梁、贯、半木构框）、`stone`（础石、勒脚）、`masonry`（砌体墙）、`plaster`（抹灰墙）、`backing`（格子窗衬底）、`roof`（屋面材料族）、`roofType`（gable/hip/irimoya/pyramid）、`roofProfile`（举折风格，空 = 直坡）、`pitch`、`railing`、`glass`、`door`、`accent`、`window`（lattice/shoji/glass/arched：立面开间缺省填充）、`furniture`（east/west：`furnish` 家具体系）、`brackets`（檐下斗栱）。

### 悬浮物 `aloft(() => { ... })`
在空中的整体（飞艇、浮空岛、吊在空中的船）放在 `b.aloft(() => {...})` 里建：回调里新放的方块自成一组，悬空检查只要求这一组**连成一体**（组里最大的连通块算有支撑），与主体断开的碎块仍报 `floating`。返回回调的返回值。缆绳、锚链、系泊塔把它和地面连起来也可以，但不是必须。`ship()` 自动按此处理。

### 实体 `entity(id, pos, {yaw?, nbt?})`
放一个实体（盔甲架、船、物品展示框…）：`pos` 可带小数，`yaw` 0=朝南、90=朝西，随 `with()` 旋转。实体会进渲染和蓝图导出。船用 `boat()` 更方便。

## 平面形状（多边形 footprint）

凡是写 `fp` 的参数都接受下面任一种平面（格心落在多边形内的格算在内；正多边形保持对称）：
- 矩形 `[[x1,z1],[x2,z2]]` 或 `{rect}`；
- 任意多边形 `{poly:[[x,z],...]}`；
- 正多边形 `b.regular(center, r, sides, rot?)`（八角塔 `sides:8`、六角亭 `sides:6`；r 为外接圆半径，`rot` 度）；
- 圆 `b.circle(center, r)`。

| 方法 | 说明 |
|---|---|
| `footprint(fp)` | `{cells, ring, center, bbox, edges:[{a, b, mid, out, len}], corners}`：`ring` 为 4 连通的边界格，`edges[i].out` 是第 i 条边最接近的外朝向 |
| `walls({fp, y, height, block, corners?, windows?, door?, cap?})` | 沿轮廓砌墙（斜边呈阶梯状不漏缝）。`corners` 顶点角柱；`windows:{width=1, height=2, sill=1, perEdge=1, block?, skip?:[边下标], count?}` 每条边居中开窗（斜边用整块玻璃；圆形平面按 `count`，默认 4，等角度开窗）；`door:{edge, width?:1|2, block?}` 在第 edge 条边中点开门；`cap` 顶部压顶。返回 `{ring, cells, top}` |
| `ringPillars({fp, top, bottom?, block?, every?, base?, inset?})` | 沿轮廓立柱：顶点各一根，边上每 `every` 格加一根；`inset` 向内收进 |
| `floor / deck / foundation / pool / moat / battlements` | 都接受 `fp`（代替 `rect`） |
| `roof({footprint, type:"pyramid"\|"hip"\|"cone"\|"flat", finial?, hips?})` | 多边形屋顶：屋檐沿轮廓外挑 `overhang`，楼梯朝外；≤12 边时每个檐角到顶点有一道整块戗脊（`hips` 可指定方块，`false` 不要） |

## 组合构件（优先使用：构造逻辑和细部都已做好）

### `hall({rect, y, height=7, front="south", bay=4, wood?, post?, plaster?, accent?, infill?, veranda?, open?, floor?, base="auto", podiumMax=2, baseBlock?, stilts?, brackets?, roof?, rooms?, wings?})`
木构殿堂 / 大厅，一次生成（材料与构造习惯按当前风格）：
- **台基**：逐列量地板下的空隙。离原地面 ≤ `podiumMax` 格的列砌石台基（外圈每高 3 格收分一圈，楼梯收口）；更深的列在柱列位置自动出柱网（含贯）。`base:"podium"|"stilts"|"none"` 可强制。
- **地板与回廊**：地板在 `y-1`；`veranda` 格外廊（东方风格默认 2，其余 0），边上 `balustrade` 栏杆，正面中间留口。`open:["south"]` 让某一边不设栏杆（接平台）。
- **立面**：四面按开间 `bay` 用 `facade` 生成；默认正面中间门，其余开间按风格填充（东方蔀戸/格子，西方玻璃窗或拱窗），两侧墙窗交替，背面墙。可用 `infill:{front, back, sides}` 覆盖。
- **斗栱** `brackets`：默认按风格（东方有）。
- **点缀色** `accent`：用在立面横梁和栏杆望柱上。
- **屋顶**：按风格的 `roofType`、`roof` 材料与举折（东方风格深出檐、翼角起翘、椽子；西方风格直坡、出檐 1–2）。`roof:{...}` 覆盖任意参数，`roof:false` 不要屋顶。
- **室内**：`rooms` 同 `floorplan` 的 rooms（坐标按墙线，外墙即 rect 的边）。
- **翼楼** `wings:true | {width, depth, height}`：正面两端各伸出一座低矮的小殿，自带台基/柱网、立面与屋顶。

`y` 是室内地面（柱、墙从这一层起）。地板若低于大片原地面，会报 `hall_buried`，这时应抬高 `y`，或用 `scanSite` 给出的 `y`。
返回 `{floorY, wallTop, veranda, podium, stilts:{count,min,max}, roof:{eaveRect, peakY}, grid:{xs,zs}, wings:[{veranda, roof}]}`。`grid` 是殿堂柱网，可传给相邻平台 `stilts({align})`。

### `stilts({rect, top, every=6, xs?, zs?, align?, block?, size=2, base?, nuki=7, nukiBlock?, deck?})`
柱网 + 平台（吊脚楼、悬挑平台、栈道、高脚屋）：
- **柱**：在 `rect` 上按柱距 `every`（默认 6，最少 2；可给 `[x向, z向]`，或用 `xs/zs` 显式给柱位）排成规整柱网，默认 2×2 粗柱（`block` 默认按风格的柱）。每根柱沿坡落到地面，长度各不相同，柱脚有础石 `base`。地面离平台不到 2 格处省略该柱。
- **对齐**：`align: h.grid`（`hall()` 的返回值）让平台柱列与殿堂下的柱网对齐。
- **大梁**：柱顶（`top-1`）沿柱网纵横各一道。
- **贯**：横向拉结（`nukiBlock` 默认按风格的梁），从平台下一格往下每 `nuki` 格一层（最少 3），只连接相邻且都在空中的两柱，不穿过山体。
- **平台**：地板在 `top`，缺省是顺着伸出方向交替铺的木板条纹；`deck.block` 可换成单一材质。外圈一道封边。`deck.open:["north"]` 为不设栏杆的边；`deck.railing` 换栏杆材质；`deck.accent` 望柱点缀色；`deck:false` 只要柱网。

logs 会报告柱数、柱长范围和贯层数。返回 `{pillars, legs:{count,min,max,mean}, levels, xs, zs}`。

### `facade({from, to, y, height, out, bay=4, posts?, infill?, post?, beam?, wood?, plaster?, sill=1, lattice?, window?, windowStyle?, backing?, recess=0, nageshi?, relief=true})`
按开间组织的立面，用于墙面细化：
- **柱**：每 `bay` 格一根通高的柱（或用 `posts` 给出沿墙的偏移）。
- **长押**：檐下一道；墙高 ≥ 5 时在腰部（y+2）再加一道，外侧挑出一道半砖线脚；墙高 ≥ 8 时约 0.6 墙高处再加一道内法长押，其上到檐下是一条白色小壁，格子、窗、欄間只在长押之间（立面上下分层，不是一整面密格子）。
- **开间填充** `infill`：可以是单个值、循环数组，或 `(i, n) => 类型`：

| 类型 | 做法 |
|---|---|
| `plaster` | 白壁，下部 `sill` 格木腰板 |
| `board` | 板壁 + 竖向压条 |
| `lattice` | 格子（竖立的活板门，可透视） |
| `shitomi` | 蔀戸：格子 + 内侧暗色背板 |
| `door` | 居中板门（开间宽 ≥ 4 为双扇）+ 门上欄間格子 |
| `window` | 墙上开窗 + 外挑窗台。`windowStyle`（默认按风格）：`lattice`/`shoji` 竖棂连子窗，`glass` 玻璃窗，`arched` 上角收圆的拱窗 |
| `panel` | 下半木板、上半白壁 |
| `open` | 开敞，不砌 |

`out` 是墙外侧朝向（必须垂直于墙）。木材、柱、墙面默认按风格。竖棂窗后默认衬一格白色障子（`shoji`，默认同 `plaster`，`false` 不衬）；玻璃窗不衬。格子默认用贴图有镂空的活板门：云杉、白桦、深色橡木的活板门是实心木板，这三种木材会自动改用 `oak_trapdoor`。`recess:1` 让填充退进一格，柱与长押凸出，立面更有阴影。欧式木构框架可用 `wood:"oak"`、`plaster:"white_terracotta"`、`infill:"panel"`。

### `floorplan({rect | clip, y, height=5, rooms:[{name, use?, rect, back?, door?, decor?}], wall?, wood?, doors=true, furnish=true, decor=0.5, theme?})`
按用途划分室内空间：
- **坐标**：`rect` 为建筑外墙轮廓（外墙由 facade/room/hall 砌）。每个房间的 `rect` 含四周墙线，相邻房间共用一条墙线。
- **不规则平面**：`clip` 传可用格列表（如 `hull().levels[i].cells`、圆塔内圈），代替 `rect`：隔墙、门洞、家具只落在这些格里，之外当外墙；靠墙的家具顺着弯曲的外壳摆。房间 `rect` 可以比外壳宽，登记（报告、平面图标签）时只算落在 `clip` 里的部分。
- **隔墙与门洞**：砌出房间之间的隔墙（角上立柱），相邻房间共用墙段的中点自动开 1×2 的门洞；`doors:"door"` 装上风格的门（朝向自动）。房间的 `door:"south"`（或数组）在该侧墙中点开门，外墙也行——走廊尽头、外门用它。
- **软装**：摆完家具后自动 `decorate`（见下），`decor` 为密度（0–1，`false` 不要），单间可用 `rooms[i].decor` 覆盖；`theme` 默认跟随风格。
- **家具**：按 `use` 布置，沿墙和中央摆放，门洞旁、楼梯上下口留空（`back` 为里侧墙）。两向净宽都 ≥ 14 的大房间，会按 6 格网格在厅中间补同用途的家具组（工作台组、箱桶堆、书架、锅炉筒、晶柱等），组间留 4 格通道：

| use | 布置 |
|---|---|
| `worship` | 东方风格：须弥坛 + 厨子 + 金像 + 灯笼 + 红毯；西方风格同 `chapel` |
| `chapel` | 里侧抬高的圣坛区（一级台阶）+ 石祭坛（白布、蜡烛）+ 后墙金十字；两排长椅，中央红毯通道，房间够宽时两侧留侧廊 |
| `living` | 东方：榻榻米 + 矮桌 + 行灯；西方：客厅（桌椅、地毯、书架） |
| `dining` | 长桌 + 两侧椅子 |
| `tavern` | 吧台 + 酒桶 + 散座桌椅 |
| `library` | 满墙书架 + 读书桌 + 讲台 |
| `throne` | 里侧高台王座 + 红毯 + 两侧旗帜 |
| `smithy` | 熔炉、铁砧、砂轮、水槽 |
| `bedroom` | 床靠里墙 + 箱子 |
| `kitchen` | 灶、熏炉、工作台、釜、桶 |
| `storage` | 满墙木桶和箱子 |
| `shop` | 柜台 + 货架 |
| `study` | 书架 + 讲台 |
| `helm` | 驾驶舱 / 舰桥：前墙一排仪表（观察者、拉杆）、中央舵轮台、海图桌、讲台、铃 |
| `engine` | 轮机舱：里墙一排锅炉（高炉 + 铜块 + 通到天花的铜管）、中央锅炉筒、侧墙活塞与红石灯 |
| `cabin` | 船长室 / 主卧：床、箱子、书架、海图桌、地毯 |
| `bunks` | 船员舱 / 营房：成排双层铺（层高 ≥ 4 时上铺）+ 箱子 |
| `arcane` | 魔法室：附魔台 + 紫毯、书架、酿造台、炼药锅、紫水晶簇、晶柱（紫水晶 + 海晶灯 + 末地烛） |
| `observation` | 观景廊：面朝前墙（窗）的成排长椅、盆栽、望远镜台 |
| `workshop` | 工坊：工作台、锻造台、切石机、砂轮、织布机、铁砧 |
| `corridor` | 空 |

别名：`bridge / cockpit / wheelhouse`→helm、`cargo / hold`→storage、`galley`→kitchen、`mess`→dining、`quarters / crew / barracks`→bunks、`captain`→cabin、`lab / laboratory / alchemy`→arcane、`lounge / gallery`→observation、`boiler / machinery`→engine、`forge`→smithy。
有 `height` 时每个房间中央的天花板下自动挂一盏灯（`furnish` 的 `light`：方块名或 `false`）。

房间登记后，`voxel_build` 的 `rooms` 会报告每间的面积，以及能否从外面走进去（可达性按层算：楼上甲板/露台不受下面房间影响）。逐间检查并报问题：
- `room_unreachable` 走不进；`room_blocked` 家具把房间隔断，有一部分走不到。
- `room_unfurnished` 看不出用途：缺这类房间的必需物（卧室的床、厨房的灶、驾驶舱的舵轮与前窗…），会列出缺什么。
- `room_dark` 光照按原版规则算（灯 15 级、每格衰减 1、整块不透明方块挡光），报黑格比例和最暗处坐标。
- `room_sparse` 大房间东西太少（只数地面上 3 格内的陈设，天花梁、吊灯不算）；`room_cramped` 家具占满，没处走。
- `zoning`：房间重叠、重名、厨房与餐厅不相邻、卧室贴着轮机舱/铁匠铺/工坊。有房间时，`voxel_finish` 另出分层平面图 `final-plan.jpg`（每层一张，标房间名）、沿长轴的纵剖面 `final-section.jpg` 和剖切透视 `final-interior.jpg`——房间名就是图上的标签，起有意义的名字。
单独布置一个房间用 `furnish({rect(可用室内), y, use, back?, height?, mask?, light?})`。

### `decorate({rect, y, height=4, use?, theme?, density=0.6, mask?, light=true, rug?, beams?, wall?, corners?, tables?, seed?})` 室内软装
在已摆家具的房间里补"有人住"的细节，只放进空格、不覆盖已有方块，同一脚本结果固定：
- 地毯（带边框色；大厅里切成几块、块间露出地板）、墙面装饰轮换（画按墙面空位挑尺寸、旗帜、挂轴、挂框里放与用途相关的器物、壁架 + 蜡烛、铜管、晶簇）、墙角（盆栽、杂物）、桌面蜡烛与花、天花梁。
- 补灯：按网格从天花吊灯（锁链 + 灯）补到没有黑格；`light:false` 不补。楼梯井上方不挂梁、不吊灯（免得挡头）。
- `theme`：`generic / medieval / japanese / chinese / gothic / steampunk / fantasy`（`b.themes()` 列出），或覆盖字段 `{rug:["red","yellow"], lamp, plants, flowers, art, banner, candle, clutter, beams, ivy}`。日式不铺地毯、挂白色挂轴；奇幻挂晶簇；蒸汽朋克挂铜管。
- 走廊只补灯。返回各类数量。

### `adorn({rect | fp, y0, y1, items?, theme?, density=0.6, seed?})` 外立面点缀
沿外墙找窗和门：窗下花箱（台阶 + 盆花）、窗两侧百叶（打开的活板门）、门两侧吊灯、门楣旗帜、墙面爬藤（藤蔓或发光地衣）。`items` 选子集：`window_boxes / shutters / lamps / banners / ivy`。墙、窗、门砌好之后调用。

### `stairwell({from:[x,y,z], dir, to, width=2, block?})`
楼梯间：从 from 升到上层地面 `to`，清出每级上方 3 格净空（穿过上层楼板即开洞），两侧带扶手栏杆。多层建筑用它连接楼层。

## 结构构件

### `pillar({at:[x,z], top, bottom?, block?, size?, base?, baseHeight=1})`
竖柱（默认按风格的柱）。`base` 为础石方块（如 `"polished_andesite"`、`"stone"`），替换柱脚最下 `baseHeight` 格（落地柱含埋入地面的那一格）；木构柱子落地处都应有础石。`bottom` 为数字，或 `"ground"`（默认），表示自动落到地面并插入地表 1 格。原木自动 `axis=y`。`size:2` 为 2×2 粗柱，at 为西北角。返回 `{x,z,bottom,top,size}`。

### `pillarGrid({xs:[...], zs:[...], top, bottom?, block?, size?, skip?:[[x,z],...]})`
柱网，xs×zs 的每个交点立一根柱，返回柱子数组。坡地上每根柱子各自落地，所以长度不同。

### `beam(from, to, block?, {onlyEmpty?})`
梁（两点连线）。沿 x/z 轴时，原木方向自动设置。

### `tieBeams({pillars, levels:[y...], block?, extend=1, dirs?:["x","z"], clip=true})`
穿枋 / 贯：在每个高度只连接同一行里相邻、且在该高度都存在的两根柱子（坡地上低处的贯自动变短），两端各伸出 `extend` 格（只伸进空中）。`clip` 时整段会穿过山体的贯不放。不会覆盖柱子。

### `floor({rect | fp, y, block, pattern?, alt?, every?})`
一层平板。`pattern` 配合 `alt` 方块做纹样：`"border"` 镶边、`"stripes-x"` / `"stripes-z"` 条纹（木地板的铺向，`every` 为条宽，默认 2）、`"checker"` 棋盘。大面积地板（平台、广场）用条纹或镶边会有方向感、不显得单调。

### `deck({rect | fp, y, block, pattern?, alt?, railing?, edge?, openings?:[[x,z]...], cap?})`
平台 = 地板 + 周边栏杆（在 y+1，默认按风格的栏杆）。`railing:false` 不要栏杆；`edge` 在地板下一圈加封边；`openings` 指定栏杆留口的位置。

### `railing({path:[[x,z],...], y, block?, closed?, gaps?, cap?, style?, post?, every=4})`
沿折线放栏杆（各段必须轴对齐），默认按风格的栏杆。`cap` 在栏杆上再加一层（如 `spruce_slab`）作扶手。
- `style:"balustrade"`：2 格高——栅栏 + 顺栏杆横放的去皮原木扶手（`cap` 可换成半砖），每 `every` 格（默认 6）一根与扶手齐平的望柱（`post`，默认同族去皮原木）；凸出或过密的望柱远看像一排城垛。远看有体量、轮廓清楚，平台、回廊、桥推荐用它。
- `style:"parapet"`：实心矮墙（`block` 用整块或墙，`cap` 压顶），适合石台、城墙。

### `wall({from:[x,z], to:[x,z], y, height, block, frame?, windows?})`
直墙（轴对齐，含两端）。
- `frame:{block, every, beams?}`：每 `every` 格一根竖框，加上顶/底横梁（木构框架）。
- `windows:{every, width, height, sill, block?, offset?}`：每 `every` 格开一扇窗，默认 `glass_pane`；`sill` 为窗台离墙底的高度。

### `room({rect, y, height, wall, floor?, frame?, windows?, doors?:[{side, at, width?, block?}]})`
四面墙围合，可选地板（放在 y-1）。门的 `side` 取 north/south/east/west，`at` 为沿墙的 x 或 z 坐标。

### `door({at:[x,y,z], facing, block?, hinge?})`
两格高的门。`facing` 为门朝外的方向。

### `stairs({from:[x,y,z], dir, steps, width?, block, solid?, railing?, sides?, carve?})`
楼梯：从 from 开始朝 dir 方向每格升高 1，`width` 向右侧（沿 dir 看的右手）加宽，`solid` 用该方块填实楼梯下方。
- `railing:true`：两侧加栏杆，按踏步材质自动配套。
  - 木梯：栅栏 + 斜扶手，两端去皮原木望柱，顶上灯笼。
  - 石阶：墙式栏杆 + 斜压顶，两端雕纹方块（`chiseled_*`）端柱，顶上半砖。
  - 可用 `{rail, cap, post, top}` 自定义；`sides:"left"|"right"` 只做一侧。
- `carve`（随 railing 默认开）：木梯侧帮下沿做一道锯齿线脚；实心石阶侧面每 3 级嵌一块雕纹方块。
- 返回 `{top}`：最上一级的坐标。

### `roof({...})` 屋顶
| 参数 | 说明 |
|---|---|
| `rect` | 墙体外轮廓，屋檐在此基础上外挑 `overhang` |
| `footprint` | 代替 rect 的多边形平面（八角、六角、圆…，见「平面形状」）：只支持 `pyramid` / `hip` / `cone` / `flat` |
| `finial` | 顶尖叠放的方块，如 `["gold_block","lightning_rod"]` |
| `y` | 墙线处屋面方块的 y（通常 = 墙顶 + 1，屋顶压在墙上）；出檐部分会按坡度自然低于它 |
| `type` | 默认按风格。`gable` 双坡 / `hip` 四坡 / `irimoya` 歇山（入母屋：下部四坡、上部两端山墙）/ `pyramid` 攒尖 / `cone` 锥顶（多边形、圆平面）/ `mansard` 孟莎（四面下陡上缓）/ `gambrel` 复折双坡（谷仓式）/ `shed` 单坡 / `flat` |
| `ridge` | 屋脊方向 `"x"`/`"z"`，默认沿长边 |
| `style` | **举折风格**（推荐东亚屋顶都设置）：`tang` 唐（舒展平缓、出檐远）/ `song` 宋 / `japanese` 和式（深出檐，0.25→0.5→0.75→1 四档大致均分，整条坡逐渐变陡的凹曲线）/ `ming` 明 / `qing` 清（冲刺区长、高耸峻拔）/ `auto`。不设 style 时为直坡 |
| `pitch` | 平均坡度 = 总升高 / 水平半跨。有 style 时默认按举折（tang 0.45 … qing 0.85），否则取当前风格的 pitch（generic 1 = 45°，gothic 1.6）。直坡时 0.5≈27°、1=45° |
| `columns` | `{outer, inner}`：三区边界（从檐口量起的格数）。起步区＝檐口→外柱（默认 = overhang），缓冲区＝外柱→内柱，冲刺区＝内柱→屋脊 |
| `segs` | 高级：直接给出从檐口到屋脊逐格的屋段 1..6（见下），相邻只差一级，否则会警告「骨折」 |
| `overhang` | 出檐（格），默认 1。东亚大殿常用 3–5 |
| `curve` | 旧参数：>0 且未设 style 时按 `auto` 举折处理 |
| `cornerLift` | 翼角起翘高度（格）：只抬出檐部分，从檐口中段到角部逐级升起，墙线处归零。不超过出檐的一半；`style:"japanese"` 最多 2 格（再高像中式尖钩）；起翘集中在离角「出檐 + 3」格内按 t² 缓升 |
| `gableInset` | 仅 irimoya：山墙距墙体端部的水平距离。默认让端部四坡先升到屋面总高的约 36% 再起山墙（半跨的 0.36–0.52）：退得太深时正面读成四坡顶，起得太早则屋面读成上陡下缓的两段。一般不用设 |
| `rafters` | 檐下椽子：`true` 用 fascia 同族木材的上半台阶，或传方块名（`"spruce_trapdoor"`、`"stripped_spruce_log"`）。出檐下每隔一格一根，给檐下阴影和层次 |
| `material` | 默认按风格。预设 `"hiwada"`（桧皮葺，近黑，blackstone）/ `"kawara"`（本瓦，深灰，deepslate_tile）/ `"kokera"`（柿葺，spruce）；或材料族名（`"dark_oak"`、`"stone_brick"`…），会自动使用对应的 _stairs/_slab/整块；也可显式传 `{stairs, slab, full}` |
| `gableBlock` | 山墙三角面方块。不给时 irimoya 默认做狐格子山墙：中褐木板 + 深色竖向压条，破风板用 `fascia` 勾边，与近黑屋面拉开明度；其余类型用材料整块 |
| `hafu` | 破风板：山墙斜边的封边方块，默认与屋面同材（封边木材只用在檐口，不会在屋面上露出木条） |
| `ridgeHeight` / `ridgeBlock` | 屋脊加高层数：跨度 ≥ 24 格默认 2，否则 1；最上层用 slab |
| `thickness` | 屋面厚度，默认 1 |
| `ridgeEnds` | 屋脊两端收头（鬼瓦）：1（默认）端部屋脊最上一层换成朝外翘的楼梯（半格翘头）；0 不做；最多 1 |
| `fascia` | 檐口封边方块：最外一圈屋檐的底层换成它（如 `stripped_spruce_log`），做出与屋面对比的厚檐口线 |
| `gableRecess` | 山墙退进格数，形成出际阴影；irimoya 默认 1 |
| `rise` | 仅 shed：升高方向 |

返回 `{eaveRect, ridge, peakY}`。楼梯/台阶/整块的选择和楼梯朝向都自动计算：整格面的上坡邻格更高时自动换成楼梯，屋面以半格一阶过渡，不会出现整块的横向台阶线。

**举折（分段曲线）**：屋面从檐口到屋脊由六种屋段逐级变陡，相邻屋段只差一级（跳级会「骨折」，看起来像折断）：

| 屋段 | 每格升高 | 铺法 |
|---|---|---|
| ① 最平 | 0 | 平铺 |
| ② 缓 | 0.25 | 每 2 格升半格（台阶交替） |
| ③ 较缓 | 0.5 | 每格升半格（台阶 ↔ 整块交替） |
| ④ 较陡 | 0.75 | 半格、整格交替 |
| ⑤ 陡 | 1 | 楼梯（45°） |
| ⑥ 非常陡 | 2 | 整块叠高 |

三区：起步区用 ①②，缓冲区用 ③④，冲刺区用 ⑤⑥。唐宋的起步区和缓冲区长，屋面舒展；明清的冲刺区长，屋面高耸。同一套工具也可以用 `b.profile()` 给别的构件造曲线（见「曲线工具」）。

```js
// 和式入母屋：深出檐 + 翼角 + 椽子 + 破风板（fascia 同时用作山墙边的破风板）
b.roof({ rect:[[0,0],[20,14]], y:7, type:"irimoya", style:"japanese", overhang:4, cornerLift:2,
  material:"deepslate_tile", gableBlock:"dark_oak_planks", fascia:"stripped_dark_oak_log", rafters:true });
```

### `corbels({rect, y, block, depth=2, every=1, style?, arm?})`
`style:"bracket"` 时每朵托架最外层再向左右各伸一臂（一斗三升，T 形），配合 `every:3~5` 做出一朵一朵的斗栱；`arm` 可换成别的楼梯材质。
斗栱 / 挑檐托架：沿矩形外周，从墙线向外逐层挑出倒置楼梯（第 d 层挑出 d 格、升高 d-1 格），承托屋檐。`every=1` 为连续的叠涩檐口，`every=3~4` 为一朵朵的托架。常放在墙顶下方 1–2 格，与屋顶的 overhang 配合使用。

### `foundation({rect | fp, top, block, batter?, edge?})`
每列从地面填到 top（基座、台基）。`batter:true`（或数字 n）做石垣收分：外圈每低 3（或 n）格向外多出一圈，边沿用楼梯收口（`edge` 默认按 block 推断）。高台基不再是一堵笔直的墙，与坡面过渡自然。不收分而直墙超过 6 格高会报 `tall_plinth`。

### `terrace({fp, top, rise=3, ledge=2, tiers?, wall?, cap?, surface="grass_block", hedge?})`
台地：最上层台面 `fp`（建筑落在上面，高 `top`），往外每扩 `ledge` 格降 `rise` 格，一级级退到地面。每级是一道挡土墙（`wall`，默认风格 masonry）+ 外沿压顶半砖（`cap`）+ 一圈台面（`surface`，可种植；`"same"` 与墙同材）；`hedge` 在台面外沿种一圈矮篱代替压顶。坡地上高台基优先用它，比一整块直墙更像依山而筑。返回 `{tiers:[{y, cells}]}`。

### `band({from, to, y, out, block, kind?})`
线脚：沿墙外侧（`out` 方向一格）放一道水平挑线。`kind` 可选：
- `cornice`：倒置台阶，檐口、台基压顶。
- `base`：正置台阶，勒脚、披水。
- `slab`：半砖挑线。
- `full`：整块凸线。

默认按方块形状选择。

### `weather({from:[x,y,z], to:[x,y,z], replace:{方块:{变体:比例}}, scale=4, low?, seed?})`
风化与纹理：区域内把指定方块按成簇的噪声换成同色系变体，保留朝向等属性，大面积石墙、台基、石阶不再是单调的一片。`low:n` 让离区域底部 n 格内的比例逐渐加倍（青苔从地面爬上来）。
```js
b.weather({ from:[10,60,10], to:[40,70,30], replace:{ stone_bricks:{ mossy_stone_bricks:.15, cracked_stone_bricks:.06 }, cobblestone:{ mossy_cobblestone:.2 } }, low:3 });
```

### `bridge({from:[x,z], to:[x,z], y, width=3, rise?, style?, material?, body?, thickness=2, railing?, post?, posts=4})`
石拱桥用 `bridge({kind:"stone_arch", from, to, y, width=5, spans?, block?, parapet?})`：桥面平直，下方 `spans` 个半圆拱洞，桥墩落到地面/水底，两侧矮墙。

木拱桥（太鼓桥）：from→to 轴对齐，两端桥面高 y（= 桥头地面 + 1 左右）。桥面按举折曲线升起：两端陡（楼梯踏步）、中央缓（台阶/整块），中央比两端高 `rise` 格（默认跨度 / 5）。拱身（`body`，默认桥面整块）沿曲线向下 `thickness` 格，桥下留出拱洞。材料默认按风格的木材，两侧默认同族栅栏栏杆，给了 `post` 则每 `posts` 格一根望柱。返回 `{length, rise, topY}`。

### `profile({cells, rise?, style?, zones?:{start, buffer?}, segs?})` 曲线工具
举折分段曲线（屋顶内部就用它），可用于任何「由缓到陡」的剖面：台阶式的坡道、护坡、屋脊起翘、鸱尾……返回 `{segs, heights, total}`，`heights[i]` 是第 i 格的高度（半格精度，从 0 开始），相邻屋段只差一级。

### `cliffProfile({height, width, foot=0.3, crest=0.25})`
崖壁剖面函数：`d → 高度`，从坡脚（缓 → 陡）、崖面（近乎垂直）到坡顶（陡 → 缓的圆角）。直接用在 terrain 的 height 里：
```js
const cliff = b.cliffProfile({ height: 14, width: 12 });
b.terrain({ rect, height: (x, z) => 20 + cliff(z - 30) + fbm(x, z, 20, 3) * 2 });
```

## 西式 / 通用构件

所有墙面构件的 `from/to` 在同一条轴对齐的墙线上，`out` 为墙外朝向；材料默认按风格（`masonry` / `stone` / `glass` / `beam`）。返回值里的 `top` 是构件最高一格的 y。

| 方法 | 说明 |
|---|---|
| `arch({from, to, out, y, height, kind="round", fill?, trim?, depth=1})` | 门洞 / 拱券：在墙上挖出拱形洞口（`round` 半圆 / `pointed` 尖拱 / `segmental` 弧拱 / `flat` 平过梁），`fill` 填洞（如玻璃，`null` 留空），`trim` 拱圈镶边 |
| `arcade({from, to, out, y, height, bay=4, kind?, block?, pier?, above=1, depth=1})` | 连拱廊：每 `bay` 格一个拱，拱间为墩柱 `pier`，拱上留 `above` 层墙。返回 `{top, posts}` |
| `window({at:[x,y,z], out, width=2, height=3, kind="glass", glass?, frame?, sill=true})` | 窗：`at` 为窗洞底边中点（在墙线上），`kind`：`glass` 方窗 / `arched` 半圆拱窗 / `pointed` 尖拱窗 / `rose` 圆形玫瑰窗（`width` 为直径，奇数最好）/ `leaded` 铅条格窗 / `shutter` 两侧百叶 / `lattice` 格子窗；`frame` 窗框，`sill` 外挑窗台 |
| `column({at:[x,z], y, height, block?, trim?, style="classic"})` | 柱：`plain` 光柱 / `classic` 柱础 + 柱身 + 柱头 / `tuscan` 简化 |
| `buttress({at:[x,z], out, y, height, depth?, width=1, block?, flying?:{span, rise?}, pinnacle?})` | 扶壁：贴墙外侧、向下逐级加厚（`depth` 默认 3，高 ≥ 12 时 4）；墩顶小尖塔（`pinnacle`，高 ≥ 8 默认有，`false` 不要）；`flying` 为飞扶壁（离墙 `span` 格的墩柱 + 斜撑拱） |
| `portal({from, to, out, y, height, kind="pointed", orders=2, block?, trim?, tympanum?, door?, gable=true})` | 大门门廊：墙上开拱门，外面 `orders` 圈逐圈放大的拱券向外凸出（最大的在最外，层层内收到门口，`block`/`trim` 交替），门以上拱内填山花板（`tympanum`，默认雕纹石砖），宽 2 时双开门，外圈顶上三角山花。返回 `{top, depth}` |
| `battlements({path \| fp, closed?, y, block?, merlon=1, crenel=1, cap?})` | 城垛：沿折线/轮廓交替的垛口与垛墙 |
| `timberFrame({from, to, y, height, out, beam?, infill?, every=3, brace="x", rail=true, windows?})` | 半木构墙：每 `every` 格竖框 + 上下横梁 + 斜撑（`x` 交叉 / `k` / `diagonal` / `none`），框间填 `infill`（默认按风格的 plaster）；`windows:{every, width, height, sill}` |
| `chimney({at:[x,z], y, top, block="bricks", size=1, smoke=true})` | 烟囱：y 到 top，顶部压檐 + 营火冒烟 |
| `dormer({at:[x,z], out, y, width=3, height=2, depth=3, wall?, roof?})` | 老虎窗：坡屋面上伸出的小山墙 + 窗 |
| `dome({center:[x,y,z], r, height?, block?, kind="dome", finial?})` | 穹顶 / 洋葱顶（`kind:"onion"`），`center` 为底面中心 |
| `tower({fp \| center+r+sides, y, height, block?, roof="cone", roofMaterial?, pitch?, overhang=1, finial?, floor?, windows?, door?:{edge}, battlements?, corners?, balcony?})` | 塔楼：多边形/圆平面（`sides:0` 为圆）墙体 + 屋顶（`cone` / `pyramid` / `dome` / `onion` / `flat` / `none`）+ 楼层板（`floor` 层高，默认 5）+ 每层每边一扇窗（`windows:false` 不要） + 门 + 顶部城垛。尖顶默认加顶饰（点缀色块 + 避雷针）。`balcony:{y, width=1, railing?, floor?, corbels?}` 在 y 处绕塔一圈外挑的瞭望廊（栏杆 + 倒置台阶托架）。有楼层且塔心有 5×5 空地（r ≥ 4 左右）时，自动在塔心加一部螺旋楼梯通到最高一层楼板（`stairs:false` 不要）；楼层板在 `y + floor·k`，要在塔里放房间就把 `floorplan` 的 y 对齐到这些楼层。返回 `{top, peakY, cells, stairs}` |
| `spiralStair({center:[x,z], y, to, r=2, block?, core?, clockwise?})` | 螺旋楼梯：绕中心柱从 y 升到 to，塔内用 |
| `ship({at:[x,z], facing="north", y?, length=21, beam=7, masts=2, wood?, sail="white_wool"})` | 方块砌的大船：船壳（水线下封闭）、甲板、桅杆与帆，浮在水面（`y` 默认取水面）。`at` 是船中心；船宽 `beam`、帆比船宽两侧各多约 1 格。和码头、岸边构件重叠会报 `ship_collision`。返回 `{deck, length}` |

## 载具与机械（船体、飞艇、蒸汽机械）

站位坐标：船体和气囊沿 `facing`（船首方向）为 +s、右舷为 +w、向上为 y；返回的 `at(s, w, y)` 换算成脚本坐标，用来在船上定位桅杆、舱室、发动机。整机放进 `b.craft({kind, gas?}, () => {...})`（飞艇自动按悬浮物处理），构建后会做机械分析——用法、单位和各项检查见 `mech.md`（只在做载具或机械时读）。

| 方法 | 说明 |
|---|---|
| `hull({at:[x,z], deck, facing="north", length, beam, depth?, bow="pointed", levels?, levelHeight=4, block?, deckBlock?, floorBlock?, keel?, wale?, rail?, portholes?})` | 流线型船体（船、吊舱、飞艇的船身）：`bow`：`pointed` 尖首方尾 / `round` 两端浑圆 / `blunt` 近乎方头。船壳下部收窄、两端上翘；主甲板在 `deck`，甲板下 `levels` 层内部楼板（层高 `levelHeight`，默认 `(depth-2)/levelHeight` 层）、各层舷窗（`portholes:{every=3, block="glass"}`）、甲板下腰线 `wale`、甲板边护栏 `rail`、底部龙骨与首柱 `keel`（原木）。返回 `{deck, keel, deckRect, deckCells, levels:[{y, floor, height, cells, rect}], at(s,w,y), width(s,y), bow, stern, sMin, sMax}`——`levels[i].cells` 直接给 `floorplan({clip})` |
| `envelope({center:[x,y,z], length, radius, facing="north", block="white_wool", alt?, gores=8, squash=1, ribs?, fins?, nose?, tail?})` | 气囊（齐柏林式）：钝圆艇首、渐尖艇尾的一格厚空心壳；`alt` + `gores` 做纵向分瓣条纹，`squash<1` 压扁；`ribs:{every, block?}` 环向肋骨（`every` 默认 max(6, 长度/12)） + 顶/底纵梁（`false` 不要）；`fins:{size?, count=4\|3, block?, edge?}` 艇尾十字尾翼。返回 `{top, bottom, at(s,w,dy), bottomAt(s), nose, tailEnd}`（`bottomAt(s)` = 站位 s 处气囊底面 y，吊索从这里往下接）。蒙皮要像织物：用羊毛或浅色陶瓦，`alt` 选明显不同的颜色，分瓣才看得出；砂岩、石类会读成石头 |
| `propeller({at:[x,y,z], facing="north"\|"up", r=3, blades=4, block?, hub?, shaft=0, shaftBlock="lightning_rod", phase=45, selfPowered?})` | 螺旋桨 / 旋翼：桨毂 + 中段加宽的桨叶，桨盘垂直于 `facing`（`up` 为升力旋翼）；`shaft` 格传动轴从桨毂向后伸。要用 `shaft` 接到 `engine`，`selfPowered:true`（风车、魔法驱动）除外。桨盘从正侧面看只是一条线：`r` 取气囊半径的 0.35–0.5，装在外伸支架或艇尾，让斜视角能看到整个桨盘 |
| `engine({at:[x,y,z], facing="north", kind="steam", size=1, kW?, block?, stack?, name?})` | 动力源，`facing` 为输出轴方向：`steam` 卧式锅炉 + 炉膛 + 冒烟烟囱、`diesel` 缸体 + 活塞排 + 排气管、`arcane` 晶体柱 + 玻璃罩 + 光棒、`clockwork` 簧盒 + 两侧齿轮。`size` 1–3。返回 `{output, kW}`，`output` 是输出轴端点 |
| `shaft({path:[[x,y,z],...], block="polished_basalt", joint="copper_block"})` | 传动轴：同 `pipe` 的直角折线，把 `engine().output` 接到桨毂或机器（首尾要和它们面相接） |
| `craft({kind:"airship"\|"ship"\|"machine", gas?, realism?, facing?, name?}, fn?)` | 声明整机：`fn` 里放的就是这台机器；不传 `fn` 则整个建筑都算。详见 `mech.md` |
| `weigh()` | 称重：到这一行为止（`craft` 回调里即这台机器）已放方块的质量 `t`、重心 `com`（局部坐标）、托起它各气体要的囊内体积 `need`（m³）。先放重物再按它定气囊的位置和大小，不要自己估。装了 Create Aeronautics 时还有 `aero`：游戏真实质量（kpg）、要几块 levitite、多少 m³ 热气和几台燃烧器。详见 `mech.md` |
| `aeroBlock(role, prefer?)` | Create Aeronautics：这局游戏里该角色（`assembler` `levitite` `burner` `vent` `envelope` `propeller` `bearing` `sail` `source` `kinetic` `helm` `sensor`）的真实方块 id，来自游戏目录。没有游戏目录或没有该角色时报错。详见 `aeronautics.md` |
| `gameBlocks(query?)` | 这局游戏装的模组 `mods` 和含关键字的模组方块 id `blocks`（最多 60 个）；场地不是从游戏扫描来的时为空 |
| `part(kind, {at, cells?, name?, data?})` | 登记自建部件（自己砌的气囊、尾翼、舵、机器），`kind`：`lift / thruster / power / transmission / control_surface / hull / ballast / machine`。详见 `mech.md` |
| `gear({at:[x,y,z], axis="z", r=3, teeth?, block="copper_block", hub?, spokes=true})` | 装饰齿轮：轮缘 + 齿 + 轮辐，盘面垂直于 `axis` |
| `pipe({path:[[x,y,z],...], block="lightning_rod", joint?, carries="steam"})` | 管道：折点间直角管路（非轴对齐段自动拆成 x→z→y），细管（避雷针、末地烛、锁链、栅栏、墙）自动顺管向，折点加接头（细管默认 `copper_block`）。机械分析里管道也能把动力连过去；纯装饰的设 `carries:false` |
| `rope({from:[x,y,z], to:[x,y,z], block="chain", sag=0})` | 缆绳 / 吊索 / 锚链：两点之间面相接的阶梯折线（悬空检查认得它连着两端），锁链自动顺向；`sag` 中点下垂格数 |
| `cylinder({base, radius, height, block, hollow?, axis="y"})` | 圆柱：`axis:"x"\|"z"` 横放（锅炉、烟筒、炮管、油罐），从 base 沿该轴正向延伸 `height` 格 |

## 水景与液体

液体（`water`、`lava`）可以直接建造。规则：
- **防漏**：自建的每格液体，侧面和下方必须是实心方块或别的液体，否则进游戏会外溢，`voxel_build` 报 `fluid_leak`（附漏点坐标）。挖开紧挨场地原有水面的格也会报（breach：场地的水会灌进来）。
- **含水**：可含水方块（栅栏、墙、楼梯、半砖、活板门、玻璃板、灯笼、锁链…）放进液体格会自动 `waterlogged=true`；往这类方块上倒水也只是让它含水。
- 液体不需要支撑、也不传导支撑；睡莲和船不算悬空。

| 方法 | 说明 |
|---|---|
| `pool({fp, y?, depth=2, lining?, floor?, rim?, fluid="water", natural?})` | 水池：`y` 为水面（默认平面内最低地面），自动砌池壁、池底、水面上一格的压顶 `rim`（`false` 不要）。`natural:true` 为自然池塘（泥/砂砾岸、无压顶、睡莲）。返回 `{cells, border, y}` |
| `stream({path, width=2, depth=1, y?, bank?, bed?, fluid?})` | 溪流 / 水渠：沿折线（上游→下游）挖槽注水、两岸砌石；水面只降不升，地面变低处自动跌水。返回 `{cells, falls, start, end}` |
| `moat({fp, width=3, gap=1, depth=3, y?, lining?, fluid?, rim?})` | 护城河：沿 `fp` 外 `gap` 格绕一圈；`fluid:"lava"` 做岩浆河 |
| `fountain({center, r=4, sides=8, tiers=2, y?, block?, trim?, fluid?, spout=true})` | 喷泉：多边形底池（`sides:0` 为圆）+ 中柱 + 逐层缩小的承水盘 + 顶部出水 |
| `well({center, size=1, depth=5, y?, block?, roof?, post?})` | 井：井口 + 井栏 + 可选井亭（`roof:false` 不要） |
| `pier({from, to, width=3, y?, block?, pilings?, every=3, railing?, bollards=true, lamps="lantern"})` | 码头 / 栈桥：from→to 轴对齐，桥面默认在 to 处水面上一格，桩柱每 `every` 格一对直插水底（栅栏桩自动含水），两侧栏杆，桩位上立系船桩，尽端两角灯柱（`lamps:false` 不要）。返回 `{y, end, rect}` |
| `boat({at:[x,z] \| [x,y,z], wood="oak", yaw=0, chest?})` | 船（实体）：浮在该列水面上；`wood:"bamboo"` 为竹筏。别停在码头正下方（报 `boat_collision`）|
| `fluidY(x, z)` | 该列最上面的液体格 y（无则 null） |

## 规模化（组群、村落、城区）

大场景靠「定义一次、到处摆」：脚本长度不随建筑数量增长。

### `prefab(name, (b, v) => {...})` 可复用构件
- 模板写法：在局部坐标里建一个，原点是落位点，正面朝南（+z）。
- `v` 提供按种子固定的变化：`v.i` 是第几次摆放，`v.rand(k?)`、`v.pick(arr)`、`v.int(lo, hi)`。用它换屋顶色、层数、烟囱有无，避免千篇一律。
- 返回 `{ place({at:[x,y,z], facing?, rotate?, mirror?, seed?}), placeAll(spots), count }`：`facing` 把模板的正面转到该方向。

### `layout({grid | ring | path | scatter, avoid?, margin=2, y="ground", seed?})` 落位点
返回 `[{x, y, z, facing, i}]`，直接交给 `prefab.placeAll`，也可以自己循环。
- `grid:{rect, every:[dx,dz], jitter?, facing?}`：网格。
- `ring:{center, r, count, inward?, phase?}`：环形，面朝外；`inward` 面朝内。
- `path:{points, every, offset, side="both"|"left"|"right", skipEnds?}`：沿路两侧，离路中心 `offset` 格，面朝路。弧长跨折点连续计数。
- `scatter:{rect, count, minDist, facing?, toward?}`：随机散布，彼此至少 `minDist`。
- `y` 默认取场地或已建地面高度 + 1；传数字则固定高度。

```js
const house = b.prefab("house", (b, v) => {
  const w = v.pick([5, 7]), h = v.int(4, 6);
  b.room({ rect:[[-w>>1, -w+1], [w>>1, 0]], y:0, height:h, wall:"white_terracotta", doors:[{ side:"south", at:0 }] });
  b.roof({ rect:[[-w>>1, -w+1], [w>>1, 0]], y:h, type:"gable", material:v.pick(["spruce", "dark_oak"]) });
});
const street = [[0, 40], [60, 40], [90, 70]];
house.placeAll(b.layout({ path:{ points:street, every:9, offset:7 }, avoid:[plaza] }));
```

### `variants([prefabA, prefabB, …], {weights?, seed?})` 几种户型轮流摆
返回的对象和单个 prefab 一样用 `place` / `placeAll`：按 `weights`（默认各 1）排成固定循环，相邻尽量不同。一条街上混摆店铺、住宅、酒馆，比一个模板换颜色更不单调。
```js
const row = b.variants([shop, house, tavern], { weights:[3, 2, 1] });
row.placeAll(b.layout({ path:{ points:street, every:10, offset:8 } }));
```

### `focal(name, [min, max] | {at, r=10})` 特写区域
作品长边超过约 90 格时，成品图上每格只剩几个像素，`voxel_finish` 和评论员会额外出特写图。用 `focal` 指定最想被看清的地方（主入口、主殿、广场），不指定时自动取方块最密处和最高处。
- 作品分成几个区（街区、广场、主殿、园林）时，**每个区标一个 focal**（最多 4 个）。标了两个以上时，`voxel_build` 会报 `districts`：每区方块数、方块种类、细节形状（楼梯/台阶/栏杆/窗格/灯/门/活板门/地毯）占比；明显比别的区单薄的报 `district_plain`，`weakest` 是最朴素的区。评论员也会逐区看特写。第二轮的修改优先花在最朴素的区上。

## 地形与植被

### `terrain({rect, height, surface?, sub?, subDepth?, core?, bottom?, auto?, rock?, scree?})`
每列从 bottom 填到 `height(x,z)`（可以是常数或函数，结果四舍五入）。放置的方块会标记为地形，分析时与建筑分开统计。
- 内部的列只填到表面以下几格（`shell`，默认 4），看不见的地下不填，以节省方块；边缘列始终填满，保证剖面完整。
- **默认按坡度自动选材质**（不传 surface 时开启）：与邻列高差 ≤1 用草地，约 2 用土石混杂（`scree`），≥3 为裸露岩石（`rock`，整列岩心外露，崖面自然）。`rock`/`scree` 可以用 `mix()` 自定义。
- 传 `surface` 时关闭自动：表层 `surface`，其下 `subDepth` 格为 `sub`（默认 dirt），再往下为 `core`（默认 stone）。
提示：陡坡、悬崖用函数表达，例如 `height:(x,z)=> z<20 ? 30 : 30 - (z-20)*1.2`，再加上 `noise` 做起伏。想要崖面，局部坡度需 ≥ 3 格/格。

### `tree({at:[x,z], kind?, height?, radius?})`
在地形上种一棵树（只认 `terrain()` 生成的地面，屋顶、平台不算）。若树干或树冠会碰到建筑构件，就跳过并报 `tree_blocked`，返回 false。kind 可选 `oak` / `spruce` / `pine` / `birch` / `cherry` / `dark_oak` / `maple`（红叶）。高度和冠幅默认按位置随机浮动；树冠由多个错位的团块组成，外沿稀疏；樱花和枫树有倾斜主干和下垂枝。

### `forest({rect, count, kinds?:{oak:2, cherry:1}, minDist=5, avoid?:[rect...], seed?, mask?})`
在区域内自然散布树木：按最小间距随机撒点，避开 `avoid` 中的矩形和任何会碰到建筑的位置，树种按权重混合。默认按平滑噪声**成簇**分布，林间自然留出空地。`mask:(x,z)=>0..1` 可自定疏密，比如只在陡坡上长树，或 `()=>1` 均匀撒点。返回种树的位置。比手写树坐标自然得多。

### `groundCover({rect, density=0.18, kinds?, mask?, avoid?, seed?})`
地被：在地形的草方块上撒草丛、蕨、高草、花和一格高的叶子灌木，默认成片分布。**近景细节非常重要**：大片纯草方块显得空和假，地形做完后通常都应调一次。`kinds` 如 `{short_grass:10, fern:3, tall_grass:2, bush:1, poppy:0.5}`，两格高的植物自动放上下两半。返回放置数量。

## 场地（voxel_start 传入 site 时可用）

场地方块已预载为地形（局部坐标 x∈[0,W)、z∈[0,D)，y 为真实高度）。

| 函数 | 说明 |
|---|---|
| `siteY(x,z)` / `b.siteY` | 原始地面高度（不含树、草、水；不受之后改动影响） |
| `slopeAt(x,z,r=2)` | 原始坡度：半径 r 内最大高差 / 距离（格/格）。≤0.5 平缓，1 约 45°，≥2 陡崖 |
| `b.siteInfo()` | `{size:[W,D], ground:{min,max}}` |
| `scanSite({main:[宽,深], front?, drop?, terrain?, water?, facing?, step=4, top=5, margin=10, maxCover=0.25})` / `b.scanSite` | **选址扫描**，见下 |
| `b.grade({rect, y, blend=4, surface?, sub?})` | 平整：rect 内挖填到 y（常数或 `(x,z)=>y`），外圈 blend 格按 smoothstep 过渡回原地面；地表按坡度自动选草/砂土/岩石。返回 `{cut, fill, columns}` |
| `b.excavate({...})` / `b.embank({...})` | 同 grade，但只挖 / 只填 |
| `b.clearVegetation({rect, margin=2, plants=true})` | 清除范围内整棵树（从树干泛洪清掉原木和树叶）和地表植物，返回 `{trees, removed}` |
| `b.retainingWall({path, top, block="stone_bricks", cap?})` | 挡土墙：沿折线从地面砌到 top（常数或函数） |

### 选址扫描 `scanSite`
枚举「主体（+ 可选的正面附属体：前院、平台、门楼…）」在场地上的位置和朝向，定量打分，返回前 `top` 个互不重叠的候选（logs 里也有）。参数都是偏好，按建筑需要给：
- `main:[宽,深]`：主体尺寸（宽沿正面）；`front:[宽,深]`：贴在主体正面伸出的附属体，可省略。
- `terrain`：`"slope"` 坐在坡上（背后有山、前方开阔加分）/ `"flat"` 平整处 / `"any"`（默认）。
- `water`：`"ok"`（默认，压水轻微扣分）/ `"avoid"` 回避水面 / `"prefer"` 临水（主体不压水，周边有水加分：码头、水边亭）。
- `drop:[min,max]`：附属体前沿离下方地面的目标净空（悬挑平台、观景台用）；不给则不考虑。
- `facing`：限定正面朝向，`"north"` 或 `["north","east"]`；`margin`：离场地边的最小距离；`maxCover`：占地超过场地这个比例时报 `too_big`。

每个候选：`{facing, back, main, front, bounds, y, drop, buried, relief, gully, hover, flank, behind, view, water, nearWater, trees, score}`：
- `main` / `front`：主体与附属体的矩形；`bounds`：外包矩形；`back`：正面的反方向。
- `y`：建议的室内地面（压在主体后部原地面上，不埋进山）。
- `buried`：埋进地面的格数；`hover`：主体要架空的比例；`flank`：两侧平均架空高度。
- `view`：正面前方地面继续下降的格数；`behind`：背后 3–12 格的地面比地板高多少。
- `water` / `nearWater`：压到的水面格数 / 周边水面格数；`trees`：占地内的树叶数。

```js
const [c] = b.scanSite({ main:[24,16], terrain:"slope" });
b.clearVegetation({ rect:c.bounds, margin:3 });
b.foundation({ rect:c.main, top:c.y - 1, block:"stone_bricks", batter:true });
```

`voxel_build` 返回的 `site_integration`：`cut / fill / maxCut / maxFill`（方块数、最大深度），`changedColumns / changedPct`（地面有改动的列），`footprint`（建筑占地列数），`earthworkPerFootprint`，`trees:{original, removedWhole, partial}`（partial = 被切成半截的树）。

## 自动检查（voxel_build 返回）

- `issues`：未知方块（附候选）、非法属性、找不到地面等，带脚本行号。
- `floating`：没有连到最底层的悬空块组（附包围盒）。
- `fluids`：`{built, leaks, samples, breaches}`，自建液体格数与漏点。
- `pillars.ungrounded`：柱脚下方是空的柱子。`pillars.length`：柱长分布（min/max/mean/distinct）。在坡地上，distinct 很小说明柱子没有随地形变化。
- `building`：不含地形与树的建筑包围盒，以及按 0.5 m/格换算的尺寸。
- `symmetry`：建筑本体关于包围盒中心的 x/z 镜像一致率。
- `diff`：与上一轮相比新增/删除/改变的方块数。
- `rooms`：floorplan 登记的房间（名称、用途、面积，走不进的标 ✗）。
- `mech`：声明了 `craft` 时的机械分析摘要（质量与重心、浮力、动力、推力与航速、配平、操纵面）。
- 整体性问题：
  - `excessive_earthwork`：每占地挖填 > 3，或最大挖深 > 12。
  - `hall_buried`：殿堂地板低于大片原地面。
  - `fluid_leak`：自建液体会外溢（附漏点），或开挖挖穿了场地原有水面的岸。
  - `ship_collision` / `boat_collision`：船与码头、岸边构件重叠，挪到开阔水面上。
  - `room_unreachable / room_blocked / room_unfurnished / room_dark / room_sparse / room_cramped / zoning`：室内问题（见 floorplan）。
  - `mech_*`：声明了 `craft` 时的机械问题（浮力、配平、动力链、推进、尾翼、驾驶位、船的浮性与稳性），见 `mech.md`。
  - `tall_plinth`：foundation 是一整堵超过 6 格的直墙——改用 `terrace`、`batter`，或柱子/吊脚落地。

## 常用方块

木：`{oak,spruce,birch,dark_oak,cherry,mangrove,acacia,jungle,bamboo}_{planks,log,wood,stairs,slab,fence,fence_gate,trapdoor,door}`、`stripped_*_log`
石：`stone, cobblestone, mossy_cobblestone, stone_bricks, mossy_stone_bricks, cracked_stone_bricks, smooth_stone, andesite, polished_andesite, deepslate_tiles, deepslate_bricks, tuff_bricks, mud_bricks, bricks, sandstone`
屋面：`dark_oak / spruce / deepslate_tile / stone_brick / mud_brick / blackstone` 各自的 stairs、slab
装饰：`white_concrete, white_terracotta, terracotta, *_wool, *_carpet, glass, glass_pane, *_stained_glass_pane, lantern, chain, iron_bars, bamboo_mosaic, bookshelf, banner`
奇幻：`calcite, smooth_quartz, amethyst_block, prismarine, end_rod, sea_lantern, warped_* / crimson_*`
机械 / 蒸汽：`waxed_copper_block, waxed_cut_copper(_stairs/_slab), waxed_copper_grate, waxed_copper_bulb[lit=true], waxed_copper_door/trapdoor, lightning_rod（细铜管）, chain, iron_block, iron_bars, observer, piston, blast_furnace[lit=true], redstone_lamp[lit=true], polished_blackstone, bricks`（用 `waxed_` 版铜：不会在游戏里氧化变绿）
光源（渲染时自发光，室内剖切图里能看到）：`lantern, soul_lantern, glowstone, sea_lantern, shroomlight, *_froglight, end_rod, redstone_lamp[lit=true], *copper_bulb[lit=true], torch, campfire`
自然：`grass_block, dirt, coarse_dirt, podzol, rooted_dirt, gravel, moss_block, stone, water, lava, lily_pad, *_leaves, short_grass, fern`
