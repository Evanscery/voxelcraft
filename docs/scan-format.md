# 扫描格式 voxelcraft-scan@1

一块游戏内扫描出的地形（含空气的稠密体）。它是 VoxelCraft 场地输入的唯一格式，也是将来扫描 mod 的输出契约。
实现：`src/scan/format.ts`（编解码）、`src/site/site.ts`（派生场地高度图）、`src/site/classify.ts`（方块分类）。

## 文件

`<name>.scan.json.gz`：gzip 压缩的 JSON。

```jsonc
{
  "format": "voxelcraft-scan@1",
  "meta": {
    "name": "lakeside-1",
    "mc": "1.21.1", "dataVersion": 3955,
    "loader": "neoforge",                         // 可选：整合包加载器
    "mods": [{ "id": "create", "version": "6.0.4" }],  // 可选：整合包模组列表
    "dimension": "minecraft:overworld",
    "origin": [-736, 20, 920],                    // 局部 (0,0,0) 对应的世界坐标
    "size": [96, 107, 96],                        // [W(x), H(y), D(z)]
    "scanner": { "id": "anvil", "version": "1" }, // 谁产出的：anvil / litematic / schem / structure / blueprint / <mod id>
    "scannedAt": "2026-10-09T16:43:21Z",
    "biome": "cherry_grove", "seed": "20260928"   // 可选，仅供参考
  },
  "palette": [
    { "state": "minecraft:air" },                 // palette[0] 恒为空气
    { "state": "minecraft:grass_block[snowy=false]", "tags": ["minecraft:dirt"], "color": "#7fb238" },
    { "state": "create:andesite_casing", "color": "#8a8a7d" },
    { "state": "minecraft:water[level=0]", "fluid": "minecraft:water" }
  ],
  "blocks": { "encoding": "rle-varint", "order": "yzx", "data": "<base64>" },
  "blockEntities": [{ "pos": [3, 40, 7], "id": "minecraft:chest", "nbt": {} }],   // 可选
  "entities": [{ "id": "minecraft:oak_boat", "pos": [10.5, 63.875, 4.5], "yaw": 90 }] // 可选
}
```

### palette 项
| 字段 | 必填 | 说明 |
|---|---|---|
| `state` | 是 | 完整方块状态 `ns:id[k=v,...]`，属性按键名排序。任何命名空间都合法（模组方块原样保留） |
| `tags` | 否 | 方块 tags（`minecraft:logs`、`minecraft:leaves`、`minecraft:dirt`、`c:stones`…）。有 tags 时分类以 tags 为准，模组方块因此能被正确识别为地面、树干、树叶、植物 |
| `color` | 否 | 地图色 `#rrggbb`（MapColor）。模组方块没有原版贴图，渲染时用它 |
| `fluid` | 否 | 该方块本身是液体时的液体 id（`minecraft:water`、`minecraft:lava`、`<mod>:<fluid>`）。含水方块不填，用 `waterlogged=true` 属性 |

### blocks
- 体素顺序 `yzx`：线性下标 `i = (y * D + z) * W + x`。
- 编码 `rle-varint`：`(runLength, paletteIndex)` 对的序列，两个数都是 LEB128 无符号 varint，整串 base64。总长度必须等于 `W*H*D`。
- 扫描体积应包含地表以下几格到最高树冠以上一格；空气也计入（稠密体）。

## 分类（classify）

下游（选址、挖填统计、悬空检查、渲染）只看分类，不看具体 id：`air / fluid / ground / log / leaves / plant / snow / solid / nonsolid`。优先级：
1. `palette[].tags`（按 `src/site/classify.ts` 的 TAG_CLASS 映射）；
2. `fluid` 字段或 `waterlogged`；
3. 名字规则（对模组方块同样适用：`biomesoplenty:fir_log` → log）；
4. 未知方块按形状后缀判 solid / nonsolid。

mod 扫描时请尽量填 `tags` 与 `color`；导入器（litematic/schem/nbt/存档）拿不到 tags，只能走名字规则。

## 产出途径

现在不需要自制 mod 就能产出 scan@1：

```bash
node dist/cli.js scan <worldDir> out.scan.json.gz x0,z0,x1,z1 [name]     # 直接读存档 region/*.mca
node dist/cli.js scan area.litematic out.scan.json.gz [name]           # Litematica 保存的区域
node dist/cli.js scan area.schem     out.scan.json.gz [name]           # WorldEdit //schem save
node dist/cli.js scan area.nbt       out.scan.json.gz [name]           # 结构方块 / Create 蓝图
```

示例：`bench/sites/mountain-1.scan.json.gz`（128×128 山地）、`bench/sites/lakeside-1.scan.json.gz`（96×96 湖畔）。

## 版本

`format` 字符串带版本号。新增可选字段不升版本；改变已有字段含义或编码时升为 `@2`，读取器保留对 `@1` 的支持。旧的 `voxelcraft-site@1`（高度图 + 薄壳）仍可读取。
