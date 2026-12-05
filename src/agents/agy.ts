// Google Antigravity CLI（`agy -p`，Gemini 等模型）。
// agy 没有 --plugin-dir：在会话目录写一个工作区插件 .agents/plugins/voxelcraft/（plugin.json + mcp_config.json + skills/），
// agy 从 cwd 向上查找 .agents/ 时会加载它。MCP 服务端由 agy 的语言服务进程拉起，不一定继承本进程环境，所以环境变量写进 mcp_config.json。
// 输出（--output-format stream-json）：init → step_update…（tool_info.name / tool_name）→ result（num_turns、duration_seconds、usage、status）。
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentRuntime, AuthStatus, Invocation, RunSpec, SessionStats, ToolCall } from "./types.js";
import { baseEnv, execLaunch, launch, parseJson } from "./util.js";

/** 传给 MCP 服务端的环境变量：VOXELCRAFT_*（除 token）+ 找可执行文件和缓存目录需要的系统变量 */
const PASS = ["PATH", "Path", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "XDG_CACHE_HOME", "PLAYWRIGHT_BROWSERS_PATH", "LD_LIBRARY_PATH"];
export function mcpEnv(extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v != null && (PASS.includes(k) || (k.startsWith("VOXELCRAFT_") && k !== "VOXELCRAFT_TOKEN"))) out[k] = v;
  return { ...out, ...extra };
}

/** 在 cwd 写工作区插件：voxelcraft MCP 服务端 + voxel-build skill */
export function writeWorkspacePlugin(cwd: string, pluginRoot: string, env: Record<string, string>): string {
  const dir = join(cwd, ".agents", "plugins", "voxelcraft");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "skills"), { recursive: true });
  writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name: "voxelcraft", description: "VoxelCraft：用 DSL 脚本生成体素 / Minecraft 建筑，渲染多视图迭代修正。" }, null, 1));
  writeFileSync(join(dir, "mcp_config.json"), JSON.stringify({ mcpServers: { voxelcraft: { command: process.execPath, args: [join(pluginRoot, "dist", "server.js")], env: mcpEnv(env) } } }, null, 1));
  const skills = join(pluginRoot, "skills");
  if (existsSync(skills)) cpSync(skills, join(dir, "skills"), { recursive: true });
  return dir;
}

/** 提示写进 cwd 里的文件（agy 经 cmd.exe 启动时用），返回给 -p 的一行短指令 */
export function promptViaFile(s: RunSpec): string {
  const f = join(s.cwd, ".voxelcraft-prompt.md");
  writeFileSync(f, s.prompt);
  return `Read the file ${f} with the file viewing tool and follow the task in it exactly.`;
}

/** 本次会话的权限（--settings，只对这次会话生效，不写用户配置） */
function permissions(s: RunSpec): string | null {
  if (s.role === "builder") {
    if (s.access !== "safe") return null;
    // 不给 shell；可调 MCP、读文件，只能在任务目录里写
    return JSON.stringify({ permissions: { allow: ["mcp(*)", "read_file(*)", `write_file(${s.cwd})`], deny: ["command(*)"] } });
  }
  return JSON.stringify({ permissions: { allow: ["read_file(*)"], deny: ["command(*)", "write_file(*)"] } });
}

/** stream-json 一行里的步骤对象（容忍外层包装：{type, payload} / {step_update} / 平铺） */
function findStep(o: any, depth = 0): any {
  if (!o || typeof o !== "object" || depth > 3) return null;
  if (o.tool_info || o.tool_name || o.step_type) return o;
  for (const k of ["payload", "step_update", "data", "event"]) { const r = findStep(o[k], depth + 1); if (r) return r; }
  return null;
}

function findResult(o: any): any {
  if (!o || typeof o !== "object") return null;
  if (o.type === "result") return typeof o.payload === "object" ? o.payload : typeof o.result === "object" ? o.result : o;
  if ("num_turns" in o && ("status" in o || "duration_seconds" in o)) return o;
  return null;
}

export const agy: AgentRuntime = {
  id: "agy",
  label: "Antigravity CLI",
  binEnv: "VOXELCRAFT_AGY",
  defaultBin: "agy",
  readTool: "文件查看工具（view_file，可直接查看图片）",

  prepare(s: RunSpec) {
    if (s.role === "builder") writeWorkspacePlugin(s.cwd, s.pluginRoot ?? ".", s.env ?? {});
  },

  invocation(s: RunSpec, bin: string): Invocation {
    const a: string[] = [];
    if (s.model) a.push("--model", s.model);
    if (s.effort) a.push("--effort", s.effort);
    if (s.timeoutMin) a.push("--print-timeout", `${s.timeoutMin}m`);
    if (s.role === "builder" && s.access !== "safe") a.push("--dangerously-skip-permissions");
    const p = permissions(s);
    if (p) a.push("--settings", p);
    for (const d of s.readDirs ?? []) a.push("--add-dir", d);
    a.push("--output-format", s.role === "builder" ? "stream-json" : s.role === "judge" ? "json" : "text");
    // Go 的 flag 解析遇到第一个非 flag 参数就停：提示放最后。
    // agy 通常是原生 .exe，提示原样作参数；若是 .cmd/.bat（要经 cmd.exe，放不了换行、% 会被展开），提示写进文件，参数里只让它去读
    a.push("-p", launch(bin, []).viaCmd ? promptViaFile(s) : s.prompt);
    return { bin, args: a, env: baseEnv(s.role === "builder" ? s.env : undefined) };
  },

  toolCalls(line: string): ToolCall[] {
    const st = findStep(parseJson(line));
    if (!st || (st.step_type && st.step_type !== "tool")) return [];
    const name = st.tool_info?.name ?? st.tool_name;
    if (!name) return [];
    return [{ name: String(name), key: st.step_index != null ? `${st.conversation_id ?? ""}#${st.step_index}` : undefined, started: st.state !== "DONE" }];
  },

  finalText(stdout: string): string {
    const j = parseJson(stdout.trim());
    if (j && typeof j === "object") { const r = j.response ?? j.result; if (typeof r === "string") return r; }
    return stdout.trim();
  },

  stats(lines: string[]): SessionStats {
    let s: SessionStats = {};
    for (const line of lines) {
      const p = findResult(parseJson(line));
      if (!p) continue;
      const u = p.usage ?? {};
      const err = p.error ? String(p.error.message ?? p.error) : p.status && p.status !== "SUCCESS" ? String(p.status) : undefined;
      s = {
        turns: p.num_turns, minutes: p.duration_seconds != null ? +(p.duration_seconds / 60).toFixed(1) : undefined, stop: p.status, error: err,
        tokens: { input: u.input_tokens, output: u.output_tokens, thinking: u.thinking_tokens, cache_read: u.cache_read_tokens, total: u.total_tokens },
      };
    }
    return s;
  },

  auth(bin: string): Promise<AuthStatus> {
    // `agy usage` 只查额度，不调用模型
    return new Promise(res => execLaunch(bin, ["usage"], 30_000, (e, out) => {
      const lines = String(out ?? "").split("\n").filter(l => /limit/i.test(l));
      if (!e && lines.length) res({ loggedIn: true, detail: lines.map(l => l.trim().replace(/\s+/g, " ")).slice(0, 2).join("；") });
      else res({ loggedIn: false, detail: `找不到 ${bin} 或未登录（先运行一次 agy 登录）：${(e?.message ?? out ?? "").split("\n")[0]}` });
    }));
  },
};
