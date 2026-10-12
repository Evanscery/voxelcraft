# Mod 对接（选型：NeoForge 1.21.1）

目标形态：游戏内一个 mod 负责**扫描地形**和**用机器建造**，VoxelCraft 负责中间的设计（builder 写 DSL 脚本 → 检查 → 渲染 → 导出）。本仓库只固定两端的接口和 mod 的实现要点，mod 本身尚未编写。

```
[mod: /voxelcraft scan] --scan@1--> [VoxelCraft: voxel_start(site) … voxel_finish] --.nbt + 材料清单 (+ 机械报告)--> [mod: 建造机器 / Create 蓝图炮]
```

## 选型

| 项 | 取值 | 理由 |
|---|---|---|
| 加载器 | **NeoForge**（1.21.1，21.1.x） | 1.21.1 上 Create 6、MineColonies 等主流整合包模组都以它为主；事件总线和注册 API 稳定 |
| Minecraft | 1.21.1，DataVersion 3955 | 与扫描格式、导出蓝图（`MinecraftDataVersion`）、渲染贴图一致 |
| 构建 | Gradle + ModDevGradle（`net.neoforged.moddev`），Java 21 | NeoForge 官方 MDK 模板 |
| mod id | `voxelcraft` | 元数据（`neoforge.mods.toml`）只写 mod 名和描述，不写个人署名 |

开发环境：JDK 21（Temurin）已装在项目的 `.tools/jdk-21/`（不用 sudo，见 `.tools/INSTALLED.md`）。用 MDK 自带的 Gradle wrapper 构建：`JAVA_HOME=$PWD/.tools/jdk-21 ./gradlew build`。

## 入口：mod 输出 scan@1

格式见 [scan-format.md](scan-format.md)。命令 `/voxelcraft scan <from> <to> [name]`（`RegisterCommandsEvent` 注册，权限等级 2），在服务端线程里逐格读取。每个字段对应的 1.21.1 API：

| scan@1 字段 | API |
|---|---|
| `palette[].state` | `BlockStateParser.serialize(state)`，输出 `ns:id[k=v,…]`，属性要按键名排序 |
| `palette[].tags` | `state.getTags().map(t -> t.location().toString())` |
| `palette[].color` | `state.getMapColor(level, pos).col`，格式化成 `#rrggbb` |
| `palette[].fluid` | `state.getFluidState()` 非空时取 `BuiltInRegistries.FLUID.getKey(fs.getType())` |
| `blockEntities[].nbt` | `level.getBlockEntity(pos).saveWithFullMetadata(level.registryAccess())`，按需 |
| `meta.dataVersion` | `SharedConstants.getCurrentVersion().getDataVersion().getVersion()` |
| `meta.loader` / `meta.mods` | `"neoforge"`；`ModList.get().getMods()` → `getModId()` / `getVersion()` |
| `meta.dimension` | `level.dimension().location()` |
| `meta.origin` / `size` | 扫描框最小角的世界坐标、框尺寸 |
| `meta.scanner` | `{id:"voxelcraft", version:<mod 版本>}` |

其他要点：
- **编码**：体素按 `yzx` 顺序做 `rle-varint` 编码；整体 gzip 后写到 `<gameDir>/voxelcraft/scans/<name>.scan.json.gz`（游戏目录取 `FMLPaths.GAMEDIR`）。
- **读取范围**：只读已加载的区块。范围大时按区块分批读，每 tick 读一部分，避免卡服。
- **使用**：把文件交给 `voxel_start({site:"<路径>"})`，或放进 `bench/sites/`。

不写 mod 也能产出 scan@1：可以用 Litematica 存区域、WorldEdit `//schem save`，或直接读存档（见 scan-format.md「产出途径」）。

## 出口：mod 读取导出结果

`voxel_finish` 在 run 目录写出以下文件（实现在 `src/blueprint/`，CLI：`node dist/cli.js export <runDir> <outDir>`）：

| 文件 | 用途 |
|---|---|
| `final.nbt` | 原版结构（`StructureTemplate`）格式。**mod 建造的首选输入**，Create 蓝图炮也直接吃它。未改动的格省略，不会覆盖原地形 |
| `final.litematic` | Litematica 投影 / 打印 |
| `final.schem` | WorldEdit / FAWE / Axiom 粘贴（Sponge v3） |
| `final.blueprint` | Structurize / MineColonies |
| `final-materials.json` | 材料清单 `{origin, size, total, items:[{id, count}]}`。建造机器按它向箱子或物流网络请求材料 |
| `final-mech.json` | 声明了 `craft` 的作品才有：机械分析报告（质量与重心、浮力、动力、推进、配平、操纵面）。mod 可以拿它对照游戏内的物理载具组件 |

mod 侧建造命令 `/voxelcraft build <file> [x y z]`：
1. **读取**：`NbtIo.readCompressed` 读入 `final.nbt`。
2. **加载**：`StructureTemplate#load(level.holderLookup(Registries.BLOCK), tag)`。
3. **放置**：
   - 一次放完：`placeInWorld(level, pos, pos, new StructurePlaceSettings(), random, Block.UPDATE_CLIENTS)`。
   - 机器逐块放：按下面「建造顺序」排成队列，每 tick 放 N 块，每块先从相邻容器扣材料。
4. **原点**：缺省放回 `final-materials.json` 的 `origin`，即原位还原到扫描处。

约定：
- **导出是相对扫描的 diff**：包含建筑放置的方块，以及被建筑挖掉的原地形格（写成 `minecraft:air`）。
  - `.nbt` 省略未改动的格。
  - `.blueprint` 把未改动的格写成 `structure_void`。
  - `.litematic` / `.schem` 是稠密格式，未改动的格按空气写出，粘贴时应选「不粘贴空气」。
- **建造顺序**：
  - 按 y 升序逐层放。
  - 同一层先放整块，再放依附类方块：火把、门、楼梯、半砖、活板门、含水方块。
  - 液体最后放，挖空的 `air` 格最先处理。
  - 这样不会掉落，液体也不会外流。
- **方块**：builder 只用原版方块。地形中的模组方块原样透传，`required_mods` / `RequiredMods` 由调色板的命名空间自动汇总。
- **实体**（船、画、物品展示框、盔甲架）写进各格式的实体列表。画的 `variant`、展示框的 `Item` 和 `Facing` 都在 NBT 里。

## 嵌入：在 mod 里直接跑 DSL（远期）

- `src/dsl` 及其传递依赖不使用任何 node 内置模块，由 `test/guards.test.ts` 守护；机械分析 `src/mech` 同样只依赖 `src/core`。将来可以打包成单个 JS，在 JVM 的 JS 引擎（GraalJS）里执行 builder 脚本。
- 需要的宿主能力只有两项，都通过构造参数和 `loadSite()` 注入：
  - 方块名校验：`isKnown` / `suggest`，可以在 mod 里用 `BuiltInRegistries.BLOCK` 实现。
  - 场地数据：`SiteData`。
- 脚本是不受信代码：在独立的 GraalJS Context 里运行，关掉宿主访问和 IO，并设执行时间上限（当前子进程是 20 s）。
- 渲染、检查报告和 LLM 调用留在外部服务（MCP server）。mod 只负责扫描、放置，以及把文件交给外部服务。

## 新增格式 / 协议

`src/blueprint/registry.ts` 的 `FORMATS` 就是插口：新增一个实现 `{id, ext, mods, read?, write, check?}` 的文件并登记即可，CLI、`voxel_finish` 和导入器都会自动使用。

预留：
- Axiom `.bp`。
- Building Gadgets 2 模板。
- mod 直连的网络协议：mod 通过本地 HTTP 或 WebSocket 把 scan@1 推给 MCP server，再取回 `.nbt`。它同样产出、消费 scan@1 与导出 diff。
