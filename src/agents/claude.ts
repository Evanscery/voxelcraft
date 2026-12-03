// Claude Code（`claude -p`）：插件用 --plugin-dir 加载，走订阅登录。
import { execFile } from "node:child_process";
import type { AgentRuntime, AuthStatus, Invocation, RunSpec, SessionStats, ToolCall } from "./types.js";
import { baseEnv, needsShell, parseJson } from "./util.js";

export const claude: AgentRuntime = {
  id: "claude",
  label: "Claude Code",
  binEnv: "VOXELCRAFT_CLAUDE",
  defaultBin: "claude",
  readTool: "Read 工具",

  invocation(s: RunSpec, bin: string): Invocation {
    const env = baseEnv(s.env);
    // 走订阅：环境里的 API key 会让 claude 改用按量计费的 API
    delete env.ANTHROPIC_API_KEY;
    const a = ["-p", ...(s.model ? ["--model", s.model] : [])];
    if (s.role === "builder") {
      if (s.effort) a.push("--effort", s.effort);
      a.push("--plugin-dir", s.pluginRoot ?? ".", "--max-turns", String(s.maxTurns ?? 60));
      if (s.access === "safe")
        // 不给 Bash；Write/Edit 由 acceptEdits 放行，且只限任务目录（cwd，脚本也在这里）
        a.push("--permission-mode", "acceptEdits", "--allowedTools", "Read", "Skill", "ToolSearch", "mcp__plugin_voxelcraft_voxelcraft");
      else a.push("--dangerously-skip-permissions");
      a.push("--output-format", "stream-json", "--verbose");
    } else {
      // --allowedTools Read 已放行任意路径的读取，readDirs 不用另加
      a.push("--allowedTools", "Read", "--max-turns", String(s.maxTurns ?? (s.role === "critic" ? 8 : 16)), "--output-format", s.role === "judge" ? "json" : "text");
    }
    // 提示走 stdin：Windows 上 claude 可能是 .cmd，要经 shell，多行中文放在参数里会被拆坏
    return { bin, args: a, env, stdin: s.prompt, shell: needsShell(bin, true) };
  },

  toolCalls(line: string): ToolCall[] {
    const m = parseJson(line);
    if (m?.type !== "assistant") return [];
    return (m.message?.content ?? []).filter((c: any) => c.type === "tool_use").map((c: any) => ({ name: String(c.name), key: c.id, started: true }));
  },

  finalText(stdout: string): string {
    const j = parseJson(stdout.trim());
    return j && typeof j.result === "string" ? j.result : stdout.trim();
  },

  stats(lines: string[]): SessionStats {
    let s: SessionStats = {};
    for (const line of lines) {
      if (!line.includes('"type":"result"')) continue;
      const r = parseJson(line);
      if (!r) continue;
      const u = r.usage ?? {};
      s = {
        turns: r.num_turns, cost_usd: r.total_cost_usd, minutes: r.duration_ms != null ? +(r.duration_ms / 60000).toFixed(1) : undefined, stop: r.subtype,
        error: r.is_error ? String(r.result ?? r.api_error ?? "error") : undefined,
        tokens: { input: u.input_tokens, output: u.output_tokens, cache_read: u.cache_read_input_tokens },
      };
    }
    return s;
  },

  auth(bin: string): Promise<AuthStatus> {
    return new Promise(res => execFile(bin, ["auth", "status"], { timeout: 20_000, shell: needsShell(bin, true) }, (e, out) => {
      try {
        const j = JSON.parse(out);
        res({ loggedIn: !!j.loggedIn, authMethod: j.authMethod, detail: `${j.authMethod ?? "?"}${j.authMethod === "claude.ai" ? "（订阅）" : ""}` });
      } catch { res({ loggedIn: false, detail: `找不到 ${bin} 或未登录：${(e?.message ?? out).split("\n")[0]}` }); }
    }));
  },
};
