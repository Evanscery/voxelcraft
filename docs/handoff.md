# 交接指南：在装了游戏的电脑上诊断（给本地 agent）

你在用户自己的电脑上，有游戏和显卡。仓库是在一台没有显卡、没装 Create Aeronautics 的 Linux 机器上开发的，所以下面这些只有你能验证。读完本文再动手，按 A → E 的顺序做，每一步的结果都记进报告（见文末"交回什么"）。

## 这次交付了什么

两批改动，都在同一次提交里：

1. **mod 界面重做**（之前的问题：界面分散、"修改建议"之后任务丢失）。
   - 规划杖和蓝图现在共用一个界面 `VoxelScreen`，分三个标签页：概览、材料、放置。
   - 修改任务（revise）挂在原任务下，从蓝图界面也能看到。
   - 建造机：放下后是"待启动"状态，要点"启动"才开始干活。缺材料时会列出来；可以选"清空区域"。
   - 完整的用户流程有自动化测试，在 `mod/src/main/java/voxelcraft/mod/gametest/FlowGameTests.java`，用的是假 bridge。
2. **Create Aeronautics 适配**（可插拔）：
   - mod 每次扫描都导出游戏目录 `<游戏目录>/voxelcraft/catalog.json`，内容包括：
     - 全部方块，模组方块还带属性；
     - Sable 方块质量，读自数据包 `physics_block_properties`；
     - levitite 升力，读自数据包 `floating_materials`。
   - AI 设计时可以用目录里的模组方块。
   - 飞艇按 Aeronautics 规则核算：重量、levitite 和热气囊升力、气压随高度变化、螺旋桨动力链、平衡（升力中心对重心）、组装器、操纵台、连通性。

**现成的 jar**：`release/voxelcraft-0.1.0.jar` 和源码同一次提交，不用重新编译 mod。只有你改了 Java 代码时才需要重建：`cd mod; .\gradlew.bat jar`，产物在 `mod\build\libs\`。

## 已验证 / 未验证

| 项 | 状态 |
|---|---|
| vitest 231 项（含 `test/aero.test.ts` 15 项） | 开发机通过 |
| GameTest 7 项（含完整流程 `designReviseBuild`、目录解析 `catalogResolvesPhysicsData`） | 开发机通过 |
| 无 LLM 的端到端构建：扫描场地 + 目录 + 用 `b.aeroBlock` 的脚本 → 模组 id 被接受、按地图色渲染、导出时 id 保留 | 开发机通过 |
| 客户端界面（VoxelScreen、建造机界面、幽灵方块预览） | **未验证**：开发机没有显卡 |
| 真实 Aeronautics 方块 id、数据包格式、角色识别 | **未验证**：测试用的是手写目录，id 是猜的 |
| 核算结果和游戏实际飞行是否一致 | **未验证** |
| 真实 AI 设计一艘 Aeronautics 飞艇 | **未跑** |

## A. 安装

1. 前提：游戏实例是 NeoForge 1.21.1，装了 Create、Create Aeronautics 以及它的依赖（Sable / Simulated）。
2. 把 `release\voxelcraft-0.1.0.jar` 复制到实例的 `mods\`；有旧版本就先删掉。
3. 安装 bridge（这一步会自动执行 `npm run build`）：

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install-bridge.ps1 -GameDir "<游戏目录>"
   ```

4. 进游戏执行 `/voxelcraft bridge status`，应显示 READY。如果不是，看 `logs\latest.log` 里带 `[voxelcraft]` 的行，再运行：

   ```powershell
   node "<游戏目录>\voxelcraft\bridge\dist\cli.js" doctor
   ```

## B. 界面流程（docs/mod-guide.md 的"用户测试清单"）

按清单逐条走一遍。重点看两个之前出过问题的地方：

- 用 Shift + 右键打开已有蓝图，填修改建议并提交。任务应出现在同一个界面的列表里，并标为这张蓝图的修改；关掉界面再打开，它还在。
- 修改完成后点"用这个版本"：蓝图应原地替换，位置不变。

## C. 游戏目录（最重要）

1. 在游戏里用规划杖随便框一块地，做一次扫描（发起一次设计就会触发扫描）。
2. 确认目录文件 `<游戏目录>\voxelcraft\catalog.json` 生成了，再跑诊断：

   ```powershell
   node "<游戏目录>\voxelcraft\bridge\dist\cli.js" catalog "<游戏目录>\voxelcraft\catalog.json" > catalog-report.json
   ```

3. 检查 `catalog-report.json`：

   - `mods` 里有 `aeronautics`、`sable`（或 Sable 的实际 mod id）、`create`。
   - `physics.engine` 是 `"sable"`，`massRules.blocksWithMass` 大于 0。等于 0 说明 Sable 质量数据包的目录名或格式和预期不同，见下面的"可能出错的地方 1"。
   - `floating` 里有 levitite，`lift` 约为 10。为空见"可能出错的地方 2"。
   - `roles` 里每个角色都有对应方块：`assembler`、`burner`、`envelope`、`propeller`、`bearing`、`source`、`kinetic`、`helm`。
   - `unclassified` 列出 aeronautics、simulated、sable 命名空间里没认出角色的方块。大多数是装饰块，属于正常；但如果燃烧器、气囊、螺旋桨、组装器、舵轮之类出现在这里，就是角色正则漏了。

4. 对照游戏里的实际方块，核对 `roles` 分得对不对。比如 `burner` 里不应出现 Create 的 `blaze_burner`，`helm` 里不应混进不相干的方块。

## D. 端到端：让 AI 设计一艘飞艇

1. 用规划杖框一块空地，向上留足高度。需求写成："一艘小型 Create Aeronautics 飞艇，levitite 悬浮，船尾一个螺旋桨，带驾驶舱"。
2. 任务完成后，打开 `<游戏目录>\voxelcraft\jobs\<任务id>\` 下的运行目录，查看以下文件：
   - `final-mech.json`：核算结果。`physics` 应为 `"aeronautics"`，重点看 `mass`、`lift.canFly`、`altitude`、`propulsion`、`parts`。
   - `final-build.json` 的 `issues`：有没有 `aero_*` 问题没解决。
   - `transcript.jsonl`：builder 是否读了 `aeronautics.md`、是否用了 `b.aeroBlock`。如果出现 `unknown_block`，说明它写了目录里没有的 id。
3. 领取蓝图并放置，然后在游戏里给整艘船上胶，再用物理组装器组装。
4. 记录：能不能组装；能不能离地；离地后是平稳还是抬头、低头、翻倒；实际停在哪个高度（和 `altitude.equilibriumY` 对比）；螺旋桨能不能推着船走。

## E. 可能出错的地方（按可能性排序）

1. **Sable 质量数据包的格式或目录名**。代码假设文件在 `data/<ns>/physics_block_properties/*.json`，格式为 `{"selector":"#tag 或 id","priority":n,"properties":{"sable:mass":x}}`，相关代码在 `GameCatalog.massRule`。
   - 先在 Sable 的 jar 里找 `physics_block_properties`（jar 可以当 zip 打开），看实际的目录名和字段名，再改 `massRule` 和 `build()` 里的 `listResources` 目录名。
2. **floating_materials 的格式**。`GameCatalog.floating` 依次找 `block`、`blocks`、`selector`、`target` 这几个字段；都没有时，用文件名去匹配方块（`levitite.json` 对应 `*:levitite`）。
   - 打开 Aeronautics jar 里的 `data/aeronautics/floating_materials/levitite.json` 看实际字段。
3. **角色正则**，在 `src/mech/aero.ts` 的 `ROLE_RE` 和 `KIN_NS`。它们是按方块 id 的名字猜的，必须照真实 id 修正。改完同步更新 `test/aero.test.ts` 的 `FIXTURE`：把真实 id 换进去，**并把那里的"测试用 id"注释改成"取自 Aeronautics x.y.z"**。
4. **公式版本**。`AERO` 常量和 `P_TABLE` 气压表来自社区计算器对 Aeronautics 1.3.x / Sable 2.0.x 的整理，见 `src/mech/aero.ts` 文件头。如果实际飞行和核算明显对不上（平衡高度、能否离地），先核对用户的模组版本。
5. **方块颜色**：个别模组方块取地图色时可能抛异常，代码已经吞掉，只是这个方块没有 `c`，渲染时用默认色。
6. **目录没被会话用上**：`voxel_start` 的返回里应该有 `game` 段。如果没有：
   - 检查扫描文件 meta 里的 `catalog` 字段（`scans\*.scan.json.gz` 解压后看）；
   - 检查 bridge 有没有给会话设 `VOXELCRAFT_CATALOG`（见 `src/bridge/jobs.ts` 的 `catalogEnv`）。

## 代码地图

| 文件 | 作用 |
|---|---|
| `mod/.../scan/GameCatalog.java` | 导出目录；`massRule` / `floating` / `select` / `masses` 是纯函数，可以单测 |
| `mod/.../scan/ScanTask.java` | 扫描时在服务端线程构建目录，异步写盘；meta 里写入 `catalog: "../catalog.json"` |
| `src/core/game.ts`、`game-load.ts` | 当前目录、`sableMass`、读目录文件 |
| `src/core/textures.ts` | `isKnownBlock` / `suggestBlocks` / `moddedPropDomain`：DSL 接受模组 id 的入口 |
| `src/runner/child.ts` | 沙箱：激活目录，按地图色渲染模组方块 |
| `src/mech/aero.ts` | Aeronautics 核算；`analyzeCraft` 遇到飞艇且有目录时会调用它 |
| `src/dsl/mech.ts` | `weigh().aero`、`aeroBlock` |
| `src/server.ts` | `voxel_start` 返回 `game` 段；`voxel_finish` 在成品说明里附上组装提示 |
| `skills/voxel-build/aeronautics.md` | builder 学习用的文档；DSL 有改动时必须同步更新 |

## 改代码时的规则

- 测试命令：`npm test`、`npm run build`；mod 的测试在 `mod\` 下执行 `.\gradlew.bat runGameTestServer`。
- 新的界面操作要走 `ServerNet` 里的核心方法，并在 `FlowGameTests` 里加一步。
- `skills/` 里的文档要保持和具体任务无关：不写某个任务专用的数字或名字，有守卫测试会拦。
- 作者、元数据、文档、提交信息里都不写任何个人姓名或邮箱。提交身份只用仓库现有的 noreply。
- 不要一边找 bug 一边反复渲染看图：用单测验证，每处改动最多做一次检查渲染。

## 交回什么

请交回一份报告，至少包含：

1. `catalog-report.json`，或者至少它的 `mods`、`physics`、`massRules`、`floating`、`roles`、`unclassified` 这几段。
2. Sable 和 Aeronautics 数据包里各一个真实样例文件（`physics_block_properties`、`floating_materials`）。
3. B 和 D 每一步的结果，失败的附上 `latest.log` 里的 `[voxelcraft]` 行和截图。
4. D 那次运行的 `final-mech.json`，以及游戏里的实际表现：能否组装、能否离地、停在哪个高度、姿态如何、能否前进。
5. 你改过的地方和理由。如果改了代码，跑完上面的测试后单独提交。
