// node dist/cli.js agent <builder|judge|critic> --cwd D --prompt-file F [选项]   给 bench.sh 用的统一入口，bench 不再关心是哪个 harness。
//   --agent claude|agy（缺省 VOXELCRAFT_AGENT 或 claude） --bin 可执行文件 --model M --effort E --max-turns N --timeout-min T
//   --plugin <插件根目录>（builder） --read-dir <目录>（可重复） --env K=V（可重复，builder 传给 MCP 服务端）
//   --transcript <文件>：builder 的原始 stream-json   --text <文件>：评委 / 评论员的回复正文
//   提示里的 {{READ_TOOL}} 换成该 harness 看图片文件的工具名（"Read 工具" / "文件查看工具…"）
//   --stats <文件>：{agent, model, effort, turns, minutes, cost_usd?, tokens, stop, error?, tools, exit}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { countVoxelTools, getRuntime, startSession, type Role } from "./index.js";

export async function agentCli(argv: string[]): Promise<number> {
  const role = argv[0] as Role;
  if (!["builder", "judge", "critic"].includes(role)) throw new Error("用法：agent <builder|judge|critic> --cwd D --prompt-file F …");
  const multi = (n: string) => argv.flatMap((v, i) => (v === `--${n}` && i + 1 < argv.length ? [argv[i + 1]] : []));
  const flag = (n: string) => multi(n).pop();
  const rt = getRuntime(flag("agent"));
  const cwd = resolve(flag("cwd") ?? process.cwd());
  const promptFile = flag("prompt-file");
  if (!promptFile) throw new Error("缺少 --prompt-file");
  const env = Object.fromEntries(multi("env").map(kv => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; }));
  const num = (n: string) => (flag(n) ? Number(flag(n)) : undefined);
  const transcript = flag("transcript"), t0 = Date.now();
  if (transcript) writeFileSync(transcript, "");
  const lines: string[] = [];
  const sess = startSession(rt, {
    role, cwd, prompt: readFileSync(promptFile, "utf8").replaceAll("{{READ_TOOL}}", rt.readTool), model: flag("model"), effort: flag("effort"),
    maxTurns: num("max-turns"), timeoutMin: num("timeout-min"), pluginRoot: flag("plugin") && resolve(flag("plugin")!),
    readDirs: multi("read-dir").map(d => resolve(d)), env: { ...env, VOXELCRAFT_AGENT: env.VOXELCRAFT_AGENT ?? rt.id }, access: "full",
  }, { bin: flag("bin"), onLine: line => { lines.push(line); if (transcript) appendFileSync(transcript, line + "\n"); } });
  const r = await sess.done;
  const text = flag("text");
  if (text) writeFileSync(text, r.text);
  const stats = flag("stats");
  if (stats) writeFileSync(stats, JSON.stringify({
    agent: rt.id, model: flag("model") ?? null, effort: flag("effort") ?? null, ...r.stats,
    // harness 没报时长时用墙钟
    minutes: r.stats.minutes ?? +((Date.now() - t0) / 60000).toFixed(1),
    tools: role === "builder" ? countVoxelTools(rt, lines) : undefined, exit: r.code, error: r.stats.error ?? r.error,
  }, null, 1));
  if (r.code !== 0) process.stderr.write(`${rt.id} 退出码 ${r.code}${r.error ? "：" + r.error : ""}\n${r.stderr.slice(-1500)}\n`);
  return r.code ?? 1;
}
