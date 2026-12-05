# Agent harness（运行 builder / 评论员 / 评委的 CLI）

所有模型会话都从 `src/agents/` 发起：
- **bench**：`scripts/bench.sh` → `node dist/cli.js agent builder|judge …`
- **评论员**：`src/server.ts` 的 `critique()`
- **mod 桥接**：`src/bridge/jobs.ts`

调用方只认 `AgentRuntime` 接口（`src/agents/types.ts`），不关心具体是哪个 CLI。

| id | CLI | 插件加载 | 权限 | 输出解析 |
|---|---|---|---|---|
| `claude`（默认） | Claude Code `claude -p`（订阅） | `--plugin-dir <仓库根>`（`.claude-plugin/` + `.mcp.json` + `skills/`） | bench：`--dangerously-skip-permissions`；桥接：`acceptEdits` + `--allowedTools`（不给 Bash）；评论员 / 评委：`--allowedTools Read` | stream-json 的 `assistant.tool_use` 与 `result`（含美元费用） |
| `agy` | Google Antigravity CLI `agy -p`（Gemini 等，`agy models` 查看可用模型） | 在会话目录写工作区插件 `.agents/plugins/voxelcraft/`（`plugin.json`、`mcp_config.json`、`skills/`）。MCP 的环境变量写在 `mcp_config.json` 里，因为 MCP 服务端由 agy 的语言服务拉起 | bench：`--dangerously-skip-permissions`；桥接和评论员 / 评委：会话级 `--settings` 写 `permissions` 的 allow/deny 规则（禁 `command(*)`） | stream-json 的 `step_update.tool_info.name` 与 `result`（turns、时长、token，没有美元） |

## 切换
- **bench**：
  - `AGENT=agy MODEL=gemini-4-neon-high scripts/bench.sh t1-kiyomizu-site gem`
  - 评委默认仍用 claude（`JUDGE_AGENT`），这样分数能和历史比较。
  - 评论员跟随 builder 的 harness，可用 `CRITIC_AGENT` / `CRITIC_MODEL` 单独指定。
- **mod**：在 `config/voxelcraft-common.toml` 里设 `bridge.agent`、`bridge.agentPath`、`bridge.model`、`bridge.effort`。
- **命令行**：`node dist/cli.js serve --agent agy …`；`node dist/cli.js doctor --agent agy`（不调用模型，只检查登录）。
- **可执行文件**：在 `--bin` 或 `bridge.agentPath` 里指定，否则用 `VOXELCRAFT_CLAUDE` / `VOXELCRAFT_AGY` 环境变量，再否则用 PATH 上的 `claude` / `agy`。

## 新增一种 harness
1. 新建 `src/agents/<id>.ts`，实现 `AgentRuntime`：
   - `invocation(spec, bin)`：按 `spec.role`（builder / critic / judge）和 `spec.access`（full / safe）拼参数；提示走 stdin 或参数都可以。
   - `prepare(spec)`（可选）：该 CLI 没有「本次会话加载插件目录」的参数时，在 `spec.cwd` 写配置，参考 `agy.ts` 的 `writeWorkspacePlugin`。
   - `toolCalls(line)`：stream 输出的一行里有哪些工具调用。同一次调用的开始和结束事件给相同的 `key`，计数时只算一次。
   - `stats(lines)`：从输出里取轮数、时长、费用或 token，以及错误（如额度用尽）。
   - `finalText(stdout)`：评委和评论员的回复正文。
   - `auth(bin)`：不调用模型的登录检查。
   - `readTool`：提示里对「看图片文件」那个工具的称呼。提示模板里的 `{{READ_TOOL}}` 会被替换成它。
2. 在 `src/agents/index.ts` 的 `RUNTIMES` 里登记。
3. 在 `test/agents.test.ts` 里用一个假可执行文件（node 脚本，模拟该 CLI 的输出格式）测参数、解析和 bench 入口，不调用真实模型。
4. 如果要在 mod 里用，`bridge.agent` 直接填新的 id 即可，Java 端不用改。

## 启动进程（Windows）
所有 harness 都经 `src/agents/util.ts` 的 `launch` 启动，从不使用 `shell: true`，也不拼命令字符串：
- 裸命令名（`claude`、`agy`）按 `PATH` 加 `PATHEXT` 查找。
- 找到 `.exe` 就直接启动，参数原样传入，路径里有空格（例如游戏目录）也没关系。
- 找到 `.cmd` / `.bat` 时，用 `cmd.exe /d /s /c "…"` 加 `windowsVerbatimArguments` 启动：每个参数按 CommandLineToArgvW 规则加引号，cmd 元字符 `( ) % ! ^ " < > & |` 等用 `^` 转义两次（`.cmd` 里的 `%*` 会再解析一遍）。
- 提示不走命令行：claude 经 stdin 传入。agy 经 cmd 启动时（换行过不了 cmd），提示写到工作目录的 `.voxelcraft-prompt.md`，命令行只放一句「读这个文件」。
- 登录检查（`auth`）同样走 `execLaunch`。
测试见 `test/agents.test.ts` 的「Windows 启动方式」。

## 已知限制
- agy 没有 `--max-turns`，只能靠 `--print-timeout` 和墙钟限制。agy 不报美元费用，HISTORY 里改为显示 token 数。
- agy 会同时加载用户全局的 `~/.gemini/config` 插件和规则。为了 bench 可比，跑 bench 前最好禁用与任务无关的全局插件。
- agy 的 stream-json 格式是按官方文档写的解析，可以容忍外层包装不同。第一次真实运行后，如果 `session.json` 里的工具计数或轮数为空，按 transcript 调整 `agy.ts` 的 `findStep` / `findResult`。
