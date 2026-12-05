# Mod 对接（NeoForge 1.21.1，已实现）

游戏内 mod（`mod/`，mod id `voxelcraft`）负责**扫描地形、预览/编辑蓝图、用机器建造**；中间的设计由本仓库的 builder（claude 写 DSL → 检查 → 渲染 → 导出）完成。两者通过同机的 **Node 桥接**连接。玩家使用说明见 [mod-guide.md](mod-guide.md)。

```
[客户端] 规划杖选区 · VoxelCraft 界面（新设计 / 任务：概览·材料·放置） · 蓝图虚影/工具 · 建造机 GUI（材料核对）
   ⇅ CustomPacketPayload（net/Payloads.java）
[服务端 mod] ScanTask(分 tick) → scan@1 ─┐        BlueprintStore(<world>/voxelcraft/blueprints)
   BridgeManager ── HTTP 127.0.0.1 + Bearer token ──┤
[桥接 node dist/cli.js serve] JobQueue(FIFO 串行) → agent 会话（claude -p / agy -p，见 src/agents）→ MCP voxel_start … voxel_finish
   → final.nbt + final-materials.json + 预览图 → mod 导入为蓝图
```

## 选型

| 项 | 取值 |
|---|---|
| 加载器 / MC | NeoForge 21.1.x / Minecraft 1.21.1（DataVersion 3955） |
| 构建 | ModDevGradle 2，Java 21（`.tools/jdk-21`），`disableRecompilation=true`（低内存机器不反编译 MC） |
| 依赖 | 纯原版风格，无 Create 等前置；builder 只用原版方块 |
| 元数据 | `neoforge.mods.toml` 只写 mod 名和描述，不写个人署名 |

## 桥接（`src/bridge/`）

- **启动**：mod 在服务器启动时执行 `node <bridgeDir>/dist/cli.js serve --root <gameDir>/voxelcraft/jobs --max-turns N --timeout-min M`。
  - 环境变量：`VOXELCRAFT_TOKEN`（随机 token）、`VOXELCRAFT_CLAUDE` / `VOXELCRAFT_AGY`（可选，可执行文件路径；mod 也可用 `--bin` 传入）；harness、模型和推理强度用 `serve --agent claude|agy --model M --effort E` 传入、`VOXELCRAFT_CLIENT_JAR`（客户端带贴图的 jar，有则不下载贴图）；**删除 `ANTHROPIC_API_KEY`**，强制走订阅登录。
  - 桥接打印 `READY port=N` 后可用；stdin 关闭（游戏退出）即退出。异常退出时 mod 最多自动重启 3 次。
- **HTTP**（只监听 127.0.0.1，所有请求带 `Authorization: Bearer <token>`，否则 401）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | `{ok, agent, auth:{loggedIn, detail}, …}`（不调用模型的登录检查：`claude auth status` / `agy usage`，缓存 60 秒） |
| POST | `/jobs` | `{kind:"design", scan, prompt, owner}` 或 `{kind:"revise", parent, prompt, owner}` → job |
| GET | `/jobs`、`/jobs/:id` | 状态 `queued/running/done/failed/cancelled`、phase（当前 `voxel_*` 工具）、轮次、评审文字、预览图路径、结果路径 |
| DELETE | `/jobs/:id` | 取消（杀掉 agent 进程） |

- **任务**：FIFO，一次只跑一个（订阅有速率限制）。每个任务在自己的 job 目录里起一个 builder 会话。agy：在 job 目录写工作区插件 `.agents/plugins/voxelcraft/`（mcp_config.json + skills），用会话级 `--settings` 权限：允许 MCP 和读文件，只能写 job 目录，禁止 shell。claude：执行 `claude -p`（提示经 stdin 传入；不经 shell 启动，见 agents.md）：`--plugin-dir <bridgeDir> --max-turns N --permission-mode acceptEdits --output-format stream-json --verbose --allowedTools Read Skill ToolSearch mcp__plugin_voxelcraft_voxelcraft`。不给 Bash；编辑权限只限 job 目录。
  - design：`voxel_start(site=<scan 文件>)` → 两轮 build（自动评审）→ `voxel_finish`。
  - revise：`voxel_start(base_script=<父任务最后的脚本>, max_iterations=1)`，只 Edit 修改 → build 1 轮 → finish。
- **结果**：`final.nbt`（结构 diff）、`final-materials.json`（`origin` = nbt (0,0,0) 的世界坐标）、预览 JPG。有扫描时，导出范围就是整个扫描框（`site.source.y` 记下扫描的 y 范围），所以蓝图的原点和尺寸与规划杖选区一致。mod 轮询到 done 后导入 `BlueprintStore`，聊天栏给出 `/voxelcraft take <id>` 链接。调色板里本游戏不存在的方块 id 会被 `NbtUtils` 读成空气；导入时跳过这些格子（不当成「挖空」），记在 `Blueprint.unknown`，并在聊天栏和界面里提示。DSL 侧在没有纹理缓存时，用内置的 1.21.1 方块表（`src/core/vanilla-blocks.ts`）校验方块 id。
- **安装**：`scripts/install-bridge.sh <gameDir>` / `scripts/install-bridge.ps1 -GameDir <dir>` 把 `dist/ skills/ commands/ .claude-plugin/ .mcp.json` 和 `playwright-core` + headless shell 装到 `<gameDir>/voxelcraft/bridge/`。自检：`node dist/cli.js doctor`。

## 扫描：mod 输出 scan@1

格式见 [scan-format.md](scan-format.md)。实现 `mod/.../scan/ScanTask.java`（每 tick 读 `limits.scanPerTick` 格，只读已加载区块）+ `ScanEncoder.java`：

| scan@1 字段 | 取值 |
|---|---|
| `palette[].state` | `ns:id[k=v,…]`，属性按键名排序（`ScanTask.stateString`） |
| `palette[].tags` / `color` | 非原版方块附带方块 tags 与 MapColor `#rrggbb`，供 builder 归类 |
| `palette[].fluid` | 流体方块的流体 id |
| `meta` | `name, mc, dataVersion, loader:"neoforge", mods[], dimension, origin, size, scanner, scannedAt` |

文件写到 `<gameDir>/voxelcraft/scans/<name>-<时间>.scan.json.gz`。每次扫描还写出 `<gameDir>/voxelcraft/catalog.json`（游戏目录 `voxelcraft-catalog@1`），扫描 meta 的 `catalog` 指向它（相对扫描文件）。内容：
- 全部已注册方块的地图色；模组方块还有属性取值与默认值、有没有物品（`noItem`）。
- 已装模组 `mods`。
- 物理数据，直接读自这局游戏的数据包：Sable 的 `physics_block_properties`（`sable:mass`，按优先级解析标签与 id，写进方块的 `m`）和 Create Aeronautics 的 `floating_materials`（`lift_strength` 等，写进方块的 `f`）。

Node 侧（`src/core/game.ts`）加载它后，DSL 接受目录里的模组方块 id，按地图色渲染。装了 Create Aeronautics 时，飞艇按 `src/mech/aero.ts` 的规则核算，见 `skills/voxel-build/aeronautics.md`。来源依次是：扫描 meta、环境变量 `VOXELCRAFT_CATALOG`（bridge 发现 `<root>/catalog.json` 时会给会话设上）。Java 单测写出的 `test/fixtures/mod-scan.scan.json.gz` 由 `test/modscan.test.ts` 用 Node 读取器解码，保证两端一致。

## 蓝图与建造（mod 侧）

- **存储**：`<world>/voxelcraft/blueprints/<id>.nbt|.json|.jpg`，物品上只存 `Placement{id, anchor, rotation, mirror}`（data component）。客户端按 id 请求，服务端分块（512 KB）下发 gzip NBT。材料替换后 revision+1，广播 `BlueprintChanged`。
- **导出是相对扫描的 diff**：air 条目 = 挖掉；未列出的格不动。
- **建造顺序**（`build/BuildOrder.java`）：先挖空（自上而下）→ 按 y 升序，同层整块先于依附方块 → 液体最后。
- **生存模式的物品需求**（`build/ItemRequirement.java`，同 Litematica/Create 规则）：双格方块只计下半；双层台阶计 2；蜡烛/海泡菜/雪层/海龟蛋/花簇按数量；耕地和土径计泥土；水/岩浆源计桶（空桶退回）；火、传送门、活塞头、基岩、刷怪笼等不建；容器内容不复制。实体（船、画、展示框、盔甲架）按拾取物品计。
- **建造机**（`block/BuilderBlockEntity.java`）：蓝图槽 + 27 格缓存 + 关联容器（任何提供 `Capabilities.ItemHandler.BLOCK` 的方块，半径 `limits.linkRadius`）。放入蓝图后处于「待启动」，玩家点「开始」才施工（换了蓝图也会回到待启动）。每 2 秒按未建部分重算材料核对（需要 / 缓存+关联容器 / 缺少），同步到 GUI。速度 `limits.builderBlocksPerSecond`，0 = 自动 `ceil(格数/180)`，限 20–400 块/秒；每 tick 最多检查 16384 格，只给前 3 块放特效。门、高草、床由下半 / 床尾付费，两半一起放，上半 / 床头从不单独放。「清空范围」把蓝图框内未列出的格子都当作空气（`build/BuildPlan`）。挖掉的方块掉落进缓存；不拆容器和不可破坏方块（计为“无法处理”）；只在已加载区块施工。缺料时“跳过并下一轮重试”或“原地等待”。红石信号使其暂停；比较器输出进度。
- **即时放置**（创造/OP）：`InstantPlace`，每 tick `limits.instantPerTick` 格，记录原状态，`/voxelcraft undo` 撤销（每人 3 层）。

## 命令

`/voxelcraft scan <from> <to> [name]` · `design <from> <to> <需求…>` · `revise <job> <意见…>` · `jobs` · `cancel <job>` · `take <blueprint>` · `blueprints` · `import <file>`（OP；相对路径在 `<gameDir>/voxelcraft/import/`）· `place <blueprint> [pos]`（OP）· `undo` · `bridge status|restart`（OP）。

设计、修改需要权限等级 `permissions.level`（默认 2；单人存档主人总可以）。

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
- 远程桥接：现在桥接只监听 127.0.0.1、与游戏同机；跨机器需要加 TLS 与鉴权后再开放。
