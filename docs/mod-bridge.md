# Mod 对接点（未实现，预留）

目标形态：游戏内一个 mod 负责**扫描地形**和**用机器建造**，VoxelCraft 负责中间的设计（builder 写 DSL 脚本 → 检查 → 渲染 → 导出）。本阶段不写 mod，只把两端的接口固定下来。

```
[mod: 扫描器方块/物品] --scan@1--> [VoxelCraft: voxel_start(site) … voxel_finish] --蓝图 + 材料清单--> [mod: 建造机器 / Create 蓝图炮]
```

## 入口：mod 输出 scan@1

- 格式见 [scan-format.md](scan-format.md)。mod 侧能拿到原生信息，应全部填上：
  - `palette[].tags`：`BlockState#getTags()`。分类因此对整合包里的模组方块也准确。
  - `palette[].color`：`BlockState#getMapColor()`。用于渲染没有原版贴图的模组方块。
  - `palette[].fluid`：`FluidState` 非空时填液体 id。
  - `meta.mods` / `meta.loader`：模组列表与加载器。
  - `blockEntities`、`entities`：按需填写。
- `meta.scanner.id` 写 mod id，`meta.origin` 写扫描框最小角的世界坐标。
- 文件放到服务器可读的位置后，`voxel_start({site:"<路径>"})` 即可使用；或放进 `bench/sites/<name>.scan.json.gz` 用名字引用。

## 出口：mod 读取导出结果

`voxel_finish` 在 run 目录写出（实现：`src/blueprint/`，CLI：`node dist/cli.js export <runDir> <outDir>`）：

| 文件 | 用途 |
|---|---|
| `final.litematic` | Litematica 投影 / 打印 |
| `final.schem` | WorldEdit / FAWE / Axiom 粘贴（Sponge v3） |
| `final.nbt` | 原版结构方块、**Create 蓝图炮**；机器建造优先用它（未改动的格省略，不会覆盖原地形） |
| `final.blueprint` | Structurize / MineColonies |
| `final-materials.json` | 材料清单 `{origin, size, total, items:[{id, count}]}`，机器按它向箱子 / 网络请求材料 |

约定：
- **导出是相对扫描的 diff**：建筑放置的方块 + 被建筑挖掉的原地形格（写 `minecraft:air`）。未改动的格在 `.nbt` 中省略、在 `.blueprint` 中写 `structure_void`；`.litematic` / `.schem` 是稠密格式，未改动格按空气写出，粘贴时应选「不粘贴空气」。
- **原点**：蓝图内部坐标从 (0,0,0) 起；世界坐标原点记录在 `final-materials.json` 的 `origin`（schem 另写在 `Metadata.VoxelcraftOrigin`），机器按它原位放置。
- **建造顺序**：机器应按 y 升序逐层放置；同一层先放实心方块，再放依附类方块（火把、门、楼梯半砖、含水方块、液体最后），避免掉落和液体外流。
- **方块**：builder 只用原版方块；地形中的模组方块原样透传（`required_mods` / `RequiredMods` 由调色板命名空间自动汇总）。
- **实体**（船、盔甲架）写入 litematic / schem / nbt 的实体列表。

## 嵌入：在 mod 里直接跑 DSL

- `src/dsl` 及其传递依赖不使用任何 node 内置模块（`test/guards.test.ts` 守护），便于将来嵌进 JVM 的 JS 引擎（GraalJS 等）在游戏内执行 builder 脚本。
- 需要的宿主能力只有：方块名校验（`isKnown` / `suggest`）和场地数据（`SiteData`），通过构造参数（`isKnown` / `suggest`）和 `loadSite()` 注入。
- 渲染、检查报告、LLM 调用留在外部服务（MCP server）。

## 新增格式 / 协议

`src/blueprint/registry.ts` 的 `FORMATS` 就是插口：新增一个实现 `{id, ext, mods, read?, write, check?}` 的文件并登记即可，CLI、`voxel_finish` 和导入器都会自动使用。预留：Axiom `.bp`、Building Gadgets 2 模板、mod 直连的网络协议（同样产出/消费 scan@1 与 Volume）。
