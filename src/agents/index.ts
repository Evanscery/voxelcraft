// harness 注册表 + 通用的起会话函数。
//   选择：显式参数 > VOXELCRAFT_AGENT（默认 claude）；可执行文件：显式参数 > 各 harness 的环境变量（VOXELCRAFT_CLAUDE / VOXELCRAFT_AGY）> 默认命令。
//   新增 harness：写一个实现 AgentRuntime 的文件，加进 RUNTIMES 即可。
import { spawn, type ChildProcess } from "node:child_process";
import { agy } from "./agy.js";
import { claude } from "./claude.js";
import type { AgentRuntime, RunSpec, SessionStats } from "./types.js";
import { launch, voxelTool } from "./util.js";

export type { AgentRuntime, RunSpec, SessionStats, Role, ToolCall, AuthStatus } from "./types.js";
export { launch, voxelTool } from "./util.js";

export const RUNTIMES: Record<string, AgentRuntime> = { claude, agy };

export function getRuntime(id?: string): AgentRuntime {
  const k = (id || process.env.VOXELCRAFT_AGENT || "claude").trim().toLowerCase();
  const rt = RUNTIMES[k];
  if (!rt) throw new Error(`未知的 agent harness「${k}」，可选：${Object.keys(RUNTIMES).join(" / ")}`);
  return rt;
}

export function binOf(rt: AgentRuntime, override?: string): string {
  return override || process.env[rt.binEnv] || rt.defaultBin;
}

export interface Session {
  child: ChildProcess;
  /** 结束后：退出码、stdout 全文（builder 为 stream-json）、统计、正文（评论员 / 评委） */
  done: Promise<{ code: number | null; stdout: string; stderr: string; stats: SessionStats; text: string; error?: string }>;
}

/** 起一个无头会话。onLine 收到 stdout 的每一行（builder 用来看进度、写 transcript） */
export function startSession(rt: AgentRuntime, spec: RunSpec, o: { bin?: string; onLine?: (line: string) => void } = {}): Session {
  rt.prepare?.(spec);
  const inv = rt.invocation(spec, binOf(rt, o.bin));
  const l = launch(inv.bin, inv.args, inv.env);
  const child = spawn(l.file, l.args, { cwd: spec.cwd, env: inv.env, stdio: ["pipe", "pipe", "pipe"], windowsVerbatimArguments: l.verbatim, windowsHide: true });
  child.stdin!.on("error", () => {});
  child.stdin!.end(inv.stdin ?? "");
  let out = "", err = "", buf = "";
  const lines: string[] = [];
  const take = (line: string) => { lines.push(line); o.onLine?.(line); };
  child.stdout!.on("data", d => {
    const s = String(d); out += s; buf += s;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) { take(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  });
  child.stderr!.on("data", d => (err = (err + d).slice(-4000)));
  const timer = spec.timeoutMin ? setTimeout(() => child.kill("SIGKILL"), spec.timeoutMin * 60_000) : null;
  const done = new Promise<Awaited<Session["done"]>>(res => {
    let settled = false;
    const fin = (code: number | null, error?: string) => {
      if (settled) return; settled = true;
      if (timer) clearTimeout(timer);
      if (buf) { take(buf); buf = ""; }
      res({ code, stdout: out, stderr: err, stats: rt.stats(lines), text: spec.role === "builder" ? "" : rt.finalText(out), error });
    };
    child.on("close", code => fin(code));
    child.on("error", e => fin(null, `无法启动 ${inv.bin}：${e.message}`));
  });
  return { child, done };
}

/** builder 的 stream-json → 各 voxel_* 工具的调用次数（同一调用的开始 / 结束事件只算一次） */
export function countVoxelTools(rt: AgentRuntime, lines: string[]): Record<string, number> {
  const seen = new Set<string>(), out: Record<string, number> = {};
  for (const line of lines) for (const c of rt.toolCalls(line)) {
    const t = voxelTool(c.name);
    if (!t) continue;
    if (c.key) { if (seen.has(c.key)) continue; seen.add(c.key); }
    out[t] = (out[t] ?? 0) + 1;
  }
  return out;
}
