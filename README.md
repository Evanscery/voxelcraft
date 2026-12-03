# VoxelCraft

一个 Claude Code 插件：让 Claude 用 **DSL 脚本**生成体素 / Minecraft 建筑。插件用 three.js 渲染多视图，把「图片 + 诊断 JSON」返回给 Claude，由它看图修改，形成迭代循环。循环受服务端硬性预算约束，不会无限跑下去。

```
Claude 写 JS 脚本（DSL） ─► 沙箱执行 → 体素 + 自动检查 ─► 无头 three.js 渲染四视图 ─► 返回 Claude 看图修改
                                                                    ▲                            │
                                                                    └──── Edit 脚本，下一轮 ◄──────┘
```

> **在 Minecraft 里使用（NeoForge 1.21.1 mod）**：见 [docs/getting-started.md](docs/getting-started.md)。可以用 Claude Code 或 Antigravity CLI（Gemini）作为 AI harness，切换方法见 [docs/agents.md](docs/agents.md)。

## 安装

```bash
npm install
npx playwright-core install chromium-headless-shell
scripts/setup-syslibs.sh        # 免 sudo 补齐无头 Chromium 缺的系统库（已装齐时会直接跳过）
npm run build                   # 生成 dist/
node dist/cli.js textures       # 下载 Mojang 官方 1.21.11 客户端，只提取方块贴图到 ~/.cache/voxelcraft（仅本地渲染用）
claude --plugin-dir /path/to/voxelcraft
```

有 sudo 时，可以用 `sudo npx playwright install-deps chromium` 代替 `setup-syslibs.sh`。

## 使用

- `/voxelcraft:build 一座带回廊的中式二层阁楼 --max-iter 6`
- 或直接描述需求，`voxel-build` skill 会自动触发。
- 每个任务的所有产物都在 `./voxel-runs/<run_id>/` 下：每轮的脚本、诊断、四视图，成品图 `final.jpg`，以及可交互的 `viewer.html`。

## MCP 工具

| 工具 | 作用 |
|---|---|
| `voxel_start` | 创建 run，返回脚本路径和预算 |
| `voxel_build` | 执行脚本，返回诊断 JSON 和四视图合图（正 / 侧 / 顶正交带坐标刻度 + 透视） |
| `voxel_render` | 补充渲染：单视图大图、剖面、任意角度透视 |
| `voxel_finish` | 定稿，生成成品图和 viewer |

## 防止无限循环

- **迭代预算**：成功构建次数上限默认 6、最多 10；脚本失败最多 4 次；每轮补充渲染最多 3 次；每个 run 最长 30 分钟墙钟。全部由服务端强制执行，超出后工具会拒绝，并要求 finish。
- **停滞检测**：连续两轮改动小于 0.5% 且问题没有减少时，返回 `stagnant: true`，要求 finish。
- **资源上限**：脚本在子进程里运行，超时 20 秒，堆内存 1 GB，最多 40 万个方块。渲染超时 90 秒。
- **不使用阻止退出的 Stop hook**。

## 基准

`scripts/bench.sh [标签]` 会用固定提示词（`bench/kiyomizu.prompt.md`，复刻京都清水寺本堂与舞台）跑一遍：
1. 在全新的 `claude -p` 会话里加载插件完成构建。
2. 另一个全新会话只看成品图，按 `bench/rubric.md` 打分（5 项 × 10 分）。
3. 结果追加到 `bench/HISTORY.md`。

## 开发

```bash
npm test                                            # vitest 单元测试
node dist/cli.js build script.js outDir             # 直接执行脚本
node dist/cli.js render outDir/model.json out.jpg [sheet|single|beauty] [view]
```

代码结构：`src/core`（方块、状态、世界）、`src/dsl`（DSL 与屋顶算法）、`src/runner`（沙箱）、`src/analyze`（自动检查）、`src/render`（图集 + 网格 + three.js 页面 + 无头驱动）、`src/server.ts`（MCP）。
