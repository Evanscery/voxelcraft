# VoxelCraft DSL 参考

脚本是普通 JS（同步执行），全局可用 `b`（或 `const b = build()`），以及 `range / mix / noise / fbm / smoothstep / lerp / clamp / rand / log / groundY` 这几个函数（等同于 `b.range` 等）。无 import，无文件/网络访问。
**坐标**：`[x,y,z]`，+x=东，+z=南，+y=上。**矩形**：`[[x1,z1],[x2,z2]]`，两端都包含。一格默认 0.5 m。
**方块**：原版 1.21 id，可带属性：`"spruce_stairs[facing=east,half=top]"`。也可传函数 `(x,y,z)=>"stone"|null` 按位置选材质。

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

## 结构构件

### `pillar({at:[x,z], top, bottom?, block?, size?, base?, baseHeight=1})`
竖柱。`base` 为础石方块（如 `"polished_andesite"`、`"stone"`），替换柱脚最下 `baseHeight` 格（落地柱含埋入地面的那一格）；清水寺舞台、木构殿堂的柱子都应有础石。`bottom` 为数字，或 `"ground"`（默认），表示自动落到地面并插入地表 1 格。原木自动 `axis=y`。`size:2` 为 2×2 粗柱，at 为西北角。返回 `{x,z,bottom,top,size}`。

### `pillarGrid({xs:[...], zs:[...], top, bottom?, block?, size?, skip?:[[x,z],...]})`
柱网，xs×zs 的每个交点立一根柱，返回柱子数组。坡地上每根柱子各自落地，所以长度不同。

### `beam(from, to, block?, {onlyEmpty?})`
梁（两点连线）。沿 x/z 轴时，原木方向自动设置。

### `tieBeams({pillars, levels:[y...], block?, extend=1, dirs?:["x","z"]})`
穿枋 / 贯：在每个高度把同一行的柱子横向串起来，两端各伸出 `extend` 格。只连接该高度上存在的柱子（坡地上低处的贯自动变短）。不会覆盖柱子。

### `floor({rect, y, block, pattern?, alt?, every?})`
一层平板。`pattern` 配合 `alt` 方块做纹样：`"border"` 镶边、`"stripes-x"` / `"stripes-z"` 条纹（木地板的铺向，`every` 为条宽，默认 2）、`"checker"` 棋盘。大面积地板（舞台、广场）用条纹或镶边会有方向感、不显得单调。

### `deck({rect, y, block, railing?, edge?, openings?:[[x,z]...]})`
平台 = 地板 + 周边栏杆（在 y+1）。`railing:false` 不要栏杆；`edge` 在地板下一圈加封边；`openings` 指定栏杆留口的位置。

### `railing({path:[[x,z],...], y, block?, closed?, gaps?, cap?, style?, post?, every=4})`
沿折线放栏杆（各段必须轴对齐），默认 `spruce_fence`。`cap` 在栏杆上再加一层（如 `spruce_slab`）作扶手。
- `style:"balustrade"`：栅栏 + 台阶扶手 + 每 `every` 格一根两格高的望柱（`post`，默认同族去皮原木，顶上再压一片台阶）。远看有体量、轮廓清楚，**舞台、回廊、桥推荐用它**。
- `style:"parapet"`：实心矮墙（`block` 用整块或墙，`cap` 压顶），适合石台、城墙。

### `wall({from:[x,z], to:[x,z], y, height, block, frame?, windows?})`
直墙（轴对齐，含两端）。
- `frame:{block, every, beams?}`：每 `every` 格一根竖框，加上顶/底横梁（木构框架）。
- `windows:{every, width, height, sill, block?, offset?}`：每 `every` 格开一扇窗，默认 `glass_pane`；`sill` 为窗台离墙底的高度。

### `room({rect, y, height, wall, floor?, frame?, windows?, doors?:[{side, at, width?, block?}]})`
四面墙围合，可选地板（放在 y-1）。门的 `side` 取 north/south/east/west，`at` 为沿墙的 x 或 z 坐标。

### `door({at:[x,y,z], facing, block?, hinge?})`
两格高的门。`facing` 为门朝外的方向。

### `stairs({from:[x,y,z], dir, steps, width?, block, solid?})`
楼梯：从 from 开始朝 dir 方向每格升高 1，`width` 向右侧加宽，`solid` 用该方块填实楼梯下方。

### `roof({...})` 屋顶
| 参数 | 说明 |
|---|---|
| `rect` | 墙体外轮廓，屋檐在此基础上外挑 `overhang` |
| `y` | 墙线处屋面方块的 y（通常 = 墙顶 + 1，屋顶压在墙上）；出檐部分会按坡度自然低于它 |
| `type` | `gable` 双坡 / `hip` 四坡 / `irimoya` 歇山（入母屋：下部四坡、上部两端山墙）/ `pyramid` 攒尖 / `shed` 单坡 / `flat` |
| `ridge` | 屋脊方向 `"x"`/`"z"`，默认沿长边 |
| `style` | **举折风格**（推荐东亚屋顶都设置）：`tang` 唐（舒展平缓、出檐远）/ `song` 宋 / `japanese` 和式（深出檐、缓起步、陡收脊）/ `ming` 明 / `qing` 清（冲刺区长、高耸峻拔）/ `auto`。不设 style 时为直坡 |
| `pitch` | 平均坡度 = 总升高 / 水平半跨。有 style 时默认按风格（tang 0.45 … qing 0.85），无 style 时默认 1（45° 直坡）。直坡时 0.5≈27°、1=45° |
| `columns` | `{outer, inner}`：三区边界（从檐口量起的格数）。起步区＝檐口→外柱（默认 = overhang），缓冲区＝外柱→内柱，冲刺区＝内柱→屋脊 |
| `segs` | 高级：直接给出从檐口到屋脊逐格的屋段 1..6（见下），相邻只差一级，否则会警告「骨折」 |
| `overhang` | 出檐（格），默认 1。东亚大殿常用 3–5 |
| `curve` | 旧参数：>0 且未设 style 时按 `auto` 举折处理 |
| `cornerLift` | 翼角起翘高度（格）：只抬出檐部分，从檐口中段到角部逐级升起，墙线处归零。1–3 常用 |
| `gableInset` | 仅 irimoya：山墙距墙体端部的水平距离，默认约为半跨的 0.6 减去出檐 |
| `rafters` | 檐下椽子：`true` 用 fascia 同族木材的上半台阶，或传方块名（`"spruce_trapdoor"`、`"stripped_spruce_log"`）。出檐下每隔一格一根，给檐下阴影和层次 |
| `material` | 材料族名（`"dark_oak"`、`"spruce"`、`"stone_brick"`、`"deepslate_tile"`…），会自动使用对应的 _stairs/_slab/整块；也可显式传 `{stairs, slab, full}` |
| `gableBlock` | 山墙三角面方块，默认用材料整块 |
| `ridgeHeight` / `ridgeBlock` | 屋脊加高层数（默认 1），最上层用 slab |
| `thickness` | 屋面厚度，默认 1 |
| `ridgeEnds` | 屋脊两端加高的格数（鬼瓦式收头，并向外挑出），默认 1 |
| `fascia` | 檐口封边方块：最外一圈屋檐的底层换成它（如 `stripped_spruce_log`），做出与屋面对比的厚檐口线 |
| `gableRecess` | 山墙退进格数，形成出际阴影；irimoya 默认 1 |
| `rise` | 仅 shed：升高方向 |

返回 `{eaveRect, ridge, peakY}`。楼梯/台阶/整块的选择和楼梯朝向都自动计算。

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

### `foundation({rect, top, block})`
每列从地面填到 top（基座、台基）。

### `bridge({from:[x,z], to:[x,z], y, width=3, rise?, style?, material?, body?, thickness=2, railing?, post?, posts=4})`
拱桥（太鼓桥）：from→to 轴对齐，两端桥面高 y（= 桥头地面 + 1 左右）。桥面按举折曲线升起：两端陡（楼梯踏步）、中央缓（台阶/整块），中央比两端高 `rise` 格（默认跨度 / 5）。拱身（`body`，默认桥面整块）沿曲线向下 `thickness` 格，桥下留出拱洞。两侧默认同族栅栏栏杆，给了 `post` 则每 `posts` 格一根望柱。返回 `{length, rise, topY}`。

### `profile({cells, rise?, style?, zones?:{start, buffer?}, segs?})` 曲线工具
举折分段曲线（屋顶内部就用它），可用于任何「由缓到陡」的剖面：台阶式的坡道、护坡、屋脊起翘、鸱尾……返回 `{segs, heights, total}`，`heights[i]` 是第 i 格的高度（半格精度，从 0 开始），相邻屋段只差一级。

### `cliffProfile({height, width, foot=0.3, crest=0.25})`
崖壁剖面函数：`d → 高度`，从坡脚（缓 → 陡）、崖面（近乎垂直）到坡顶（陡 → 缓的圆角）。直接用在 terrain 的 height 里：
```js
const cliff = b.cliffProfile({ height: 14, width: 12 });
b.terrain({ rect, height: (x, z) => 20 + cliff(z - 30) + fbm(x, z, 20, 3) * 2 });
```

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
| `b.grade({rect, y, blend=4, surface?, sub?})` | 平整：rect 内挖填到 y（常数或 `(x,z)=>y`），外圈 blend 格按 smoothstep 过渡回原地面；地表按坡度自动选草/砂土/岩石。返回 `{cut, fill, columns}` |
| `b.excavate({...})` / `b.embank({...})` | 同 grade，但只挖 / 只填 |
| `b.clearVegetation({rect, margin=2, plants=true})` | 清除范围内整棵树（从树干泛洪清掉原木和树叶）和地表植物，返回 `{trees, removed}` |
| `b.retainingWall({path, top, block="stone_bricks", cap?})` | 挡土墙：沿折线从地面砌到 top（常数或函数） |

`voxel_build` 返回的 `site_integration`：`cut / fill / maxCut / maxFill`（方块数、最大深度），`changedColumns / changedPct`（地面有改动的列），`footprint`（建筑占地列数），`earthworkPerFootprint`，`trees:{original, removedWhole, partial}`（partial = 被切成半截的树）。

## 自动检查（voxel_build 返回）

- `issues`：未知方块（附候选）、非法属性、找不到地面等，带脚本行号。
- `floating`：没有连到最底层的悬空块组（附包围盒）。
- `pillars.ungrounded`：柱脚下方是空的柱子。`pillars.length`：柱长分布（min/max/mean/distinct）。在坡地上，distinct 很小说明柱子没有随地形变化。
- `building`：不含地形与树的建筑包围盒，以及按 0.5 m/格换算的尺寸。
- `symmetry`：建筑本体关于包围盒中心的 x/z 镜像一致率。
- `diff`：与上一轮相比新增/删除/改变的方块数。

## 常用方块

木：`{oak,spruce,birch,dark_oak,cherry,mangrove,acacia,jungle,bamboo}_{planks,log,wood,stairs,slab,fence,fence_gate,trapdoor,door}`、`stripped_*_log`
石：`stone, cobblestone, mossy_cobblestone, stone_bricks, mossy_stone_bricks, cracked_stone_bricks, smooth_stone, andesite, polished_andesite, deepslate_tiles, deepslate_bricks, tuff_bricks, mud_bricks, bricks, sandstone`
屋面：`dark_oak / spruce / deepslate_tile / stone_brick / mud_brick / blackstone` 各自的 stairs、slab
装饰：`white_concrete, white_terracotta, terracotta, *_wool, *_carpet, glass, glass_pane, lantern, chain, iron_bars, bamboo_mosaic`
自然：`grass_block, dirt, coarse_dirt, podzol, rooted_dirt, gravel, moss_block, stone, water, *_leaves, short_grass, fern`
