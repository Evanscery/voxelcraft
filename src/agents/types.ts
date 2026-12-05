// Agent 运行时（harness）接口：builder / 评论员 / 评委都经它起一个无头会话。
// 新增一种 harness = 实现 AgentRuntime 并在 index.ts 的 RUNTIMES 里登记；调用方（bench、server 评论员、mod 桥接）不用改。

export type Role = "builder" | "critic" | "judge";

export interface RunSpec {
  role: Role;
  prompt: string;
  /** 会话的工作目录（builder：任务目录；评论员：iter 目录；评委：run 目录） */
  cwd: string;
  model?: string;
  /** 推理强度（low…max），harness 不支持时忽略 */
  effort?: string;
  maxTurns?: number;
  timeoutMin?: number;
  /** builder：插件根目录（含 dist/server.js、skills/） */
  pluginRoot?: string;
  /** builder：传给 MCP 服务端的环境变量（VOXELCRAFT_RUNS 等） */
  env?: Record<string, string>;
  /** 评论员 / 评委：除 cwd 外还要读图的目录 */
  readDirs?: string[];
  /** builder 的权限：full = 全部放行（bench，隔离的运行目录）；safe = 不给 shell，只能在 cwd 里写（mod 桥接） */
  access?: "full" | "safe";
}

export interface Invocation {
  bin: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** 提示经 stdin 传入（为空则已在 args 里）。启动方式由 util.launch 决定（从不用 shell:true） */
  stdin?: string;
}

/** 输出里的一次工具调用；key 相同的多条事件（如开始 / 结束）只算一次 */
export interface ToolCall { name: string; key?: string; started?: boolean }

export interface SessionStats {
  turns?: number;
  /** 按量价格（harness 给出时才有） */
  cost_usd?: number;
  minutes?: number;
  stop?: string;
  /** 会话以错误结束时的说明（如额度用尽） */
  error?: string;
  tokens?: { input?: number; output?: number; thinking?: number; cache_read?: number; total?: number };
}

export interface AuthStatus { loggedIn: boolean; detail: string; authMethod?: string }

export interface AgentRuntime {
  id: string;
  label: string;
  /** 找可执行文件：环境变量名与默认命令 */
  binEnv: string;
  defaultBin: string;
  /** 提示里对「看图片文件」那个工具的称呼 */
  readTool: string;
  /** 起会话前在 cwd 里准备文件（如 agy 的工作区插件） */
  prepare?(spec: RunSpec): void;
  invocation(spec: RunSpec, bin: string): Invocation;
  /** stdout 的一行（stream-json）→ 其中的工具调用 */
  toolCalls(line: string): ToolCall[];
  /** 评论员 / 评委：stdout 全文 → 回复正文 */
  finalText(stdout: string): string;
  /** builder 的 stream-json 全部行 → 会话统计 */
  stats(lines: string[]): SessionStats;
  /** 不调用模型的登录检查 */
  auth(bin: string): Promise<AuthStatus>;
}
