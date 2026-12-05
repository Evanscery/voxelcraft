import { afterAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countVoxelTools, getRuntime, launch, RUNTIMES, voxelTool } from "../src/agents/index.js";
import { resolveWinBin } from "../src/agents/util.js";
import { agentCli } from "../src/agents/run-cli.js";
import { serve } from "../src/bridge/serve.js";

// 全部用假 harness（mock 可执行文件），不调用任何真实模型。
// 假 agy：usage → 额度；-p 最后一个参数是提示；builder（stream-json）读工作区插件的 mcp_config.json，
// 像 MCP 服务端那样在 VOXELCRAFT_RUNS 下写 run 目录，并打出 init / step_update（ACTIVE+DONE 各一条）/ result。
const FAKE_AGY = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2);
if (a[0] === "usage") { console.log("Gemini Models\\tFive Hour Limit Remaining\\t100%\\t2026-12-03T17:31:37Z"); process.exit(0); }
const prompt = a[a.length - 1], fmt = a[a.indexOf("--output-format") + 1];
fs.writeFileSync(path.join(process.cwd(), "agy-args.json"), JSON.stringify({ a, prompt, cwd: process.cwd() }));
if (fmt === "json") { console.log(JSON.stringify({ conversation_id: "c1", status: "SUCCESS", response: "好\\n\`\`\`json\\n{\\"total\\": 33}\\n\`\`\`", num_turns: 2, duration_seconds: 30, usage: { total_tokens: 900 } })); process.exit(0); }
if (fmt === "text") { console.log("屋顶太平"); process.exit(0); }
const cfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".agents/plugins/voxelcraft/mcp_config.json"), "utf8")).mcpServers.voxelcraft;
const runs = cfg.env.VOXELCRAFT_RUNS, run = path.join(runs, "vc-x-1"), it = path.join(run, "iter-1");
fs.mkdirSync(it, { recursive: true });
let i = 0;
const step = (n, wrap) => { for (const state of ["ACTIVE", "DONE"]) { const p = { conversation_id: "c1", step_index: i, state, step_type: "tool", tool_info: { name: "voxelcraft_voxelcraft_" + n } }; console.log(JSON.stringify(wrap ? { type: "step_update", payload: p } : { type: "step_update", ...p })); } i++; };
console.log(JSON.stringify({ type: "init", payload: { cwd: process.cwd(), tools: ["run_command"], permission_mode: "always-proceed" } }));
step("voxel_start", true);
fs.writeFileSync(path.join(it, "script.js"), "// v1"); fs.writeFileSync(path.join(it, "sheet.jpg"), "jpg");
fs.writeFileSync(path.join(run, "run.json"), JSON.stringify({ iteration: 1, maxIterations: 2, lastModel: path.join(it, "model.json") }));
step("voxel_build", false);
step("voxel_build", true);
if (!prompt.includes("FAIL")) {
  step("voxel_finish", false);
  fs.writeFileSync(path.join(run, "final.nbt"), "nbt"); fs.writeFileSync(path.join(run, "final.jpg"), "jpg");
  fs.writeFileSync(path.join(run, "final-materials.json"), JSON.stringify({ origin: [1, 2, 3], size: [3, 4, 5], total: 1, items: [] }));
}
console.log(JSON.stringify({ type: "result", payload: { conversation_id: "c1", status: "SUCCESS", response: "done", num_turns: 7, duration_seconds: 90, usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } } }));
`;
// 假 claude：评委用的 --output-format json（{result}），并记下 stdin 收到的提示
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2), prompt = fs.readFileSync(0, "utf8");
fs.writeFileSync("claude-args.json", JSON.stringify({ a, prompt }));
console.log(JSON.stringify({ type: "result", result: "\`\`\`json\\n{\\"total\\": 30}\\n\`\`\`", num_turns: 3, total_cost_usd: 0.12, duration_ms: 60000 }));
`;

const root = mkdtempSync(join(tmpdir(), "vc-agents-"));
const exe = (name: string, body: string) => { const f = join(root, name); writeFileSync(f, body); chmodSync(f, 0o755); return f; };
const fakeAgy = exe("fake-agy.js", FAKE_AGY), fakeClaude = exe("fake-claude.js", FAKE_CLAUDE);
const plugin = join(root, "plugin");
mkdirSync(join(plugin, "skills", "voxel-build"), { recursive: true });
writeFileSync(join(plugin, "skills", "voxel-build", "SKILL.md"), "---\nname: voxel-build\n---\n");

describe("agent 注册表", () => {
  it("默认 claude；VOXELCRAFT_AGENT 切换；未知名报错并列出可选", () => {
    expect(getRuntime().id).toBe("claude");
    expect(getRuntime("AGY").id).toBe("agy");
    expect(() => getRuntime("nope")).toThrow(/claude \/ agy/);
    expect(Object.keys(RUNTIMES)).toEqual(expect.arrayContaining(["claude", "agy"]));
  });

  it("工具名去前缀", () => {
    expect(voxelTool("mcp__plugin_voxelcraft_voxelcraft__voxel_build")).toBe("voxel_build");
    expect(voxelTool("voxelcraft_voxelcraft_voxel_finish")).toBe("voxel_finish");
    expect(voxelTool("view_file")).toBeNull();
  });
});

describe("Windows 启动方式（不经 shell:true）", () => {
  const env = { PATH: "C:\\Users\\a\\.local\\bin;C:\\npm", PATHEXT: ".COM;.EXE;.BAT;.CMD", COMSPEC: "C:\\Windows\\system32\\cmd.exe" };
  const files = new Set(["c:\\users\\a\\.local\\bin\\claude.exe", "c:\\npm\\agy.cmd"]);
  const exists = (p: string) => files.has(p.toLowerCase());
  const plugin = "F:\\Games\\Distant Horizon\\voxelcraft\\bridge";
  it("裸命令按 PATH + PATHEXT 解析；.exe 直接启动，参数原样（带空格的路径不会被截断）", () => {
    expect(resolveWinBin("claude", env, exists).toLowerCase()).toBe("c:\\users\\a\\.local\\bin\\claude.exe");
    const l = launch("claude", ["-p", "--plugin-dir", plugin], env, "win32", exists);
    expect(l.viaCmd).toBe(false); expect(l.verbatim).toBe(false);
    expect(l.file.toLowerCase().endsWith("claude.exe")).toBe(true);
    expect(l.args).toEqual(["-p", "--plugin-dir", plugin]);
  });
  it(".cmd 经 cmd.exe /d /s /c，每个参数加引号并转义元字符（& | > 不会被执行）", () => {
    const l = launch("agy", ["--add-dir", plugin, "-p", "a & del x | y > z"], env, "win32", exists);
    expect(l.viaCmd).toBe(true); expect(l.verbatim).toBe(true);
    expect(l.file).toBe(env.COMSPEC);
    expect(l.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    const line = l.args[3];
    expect(line).toContain('^^^"F:\\Games\\Distant^^^ Horizon\\voxelcraft\\bridge^^^"');
    expect(line).not.toMatch(/[^^]&/); expect(line).not.toMatch(/[^^]\|/); expect(line).not.toMatch(/[^^]>/);
  });
  it("非 Windows 原样", () => {
    expect(launch("claude", ["x y"], env, "linux")).toEqual({ file: "claude", args: ["x y"], verbatim: false, viaCmd: false });
  });
});

describe("claude 参数", () => {
  const rt = getRuntime("claude");
  it("bench builder：跳过权限 + 插件目录；桥接 builder：不给 Bash；提示走 stdin，去掉 API key", () => {
    process.env.ANTHROPIC_API_KEY = "sk-x";
    const full = rt.invocation({ role: "builder", prompt: "P", cwd: root, pluginRoot: plugin, model: "m1", effort: "high", maxTurns: 9 }, "claude");
    expect(full.args).toEqual(expect.arrayContaining(["-p", "--model", "m1", "--effort", "high", "--plugin-dir", plugin, "--dangerously-skip-permissions", "stream-json"]));
    expect(full.stdin).toBe("P");
    expect(full.env.ANTHROPIC_API_KEY).toBeUndefined();
    const safe = rt.invocation({ role: "builder", prompt: "P", cwd: root, access: "safe" }, "claude");
    expect(safe.args).not.toContain("Bash");
    expect(safe.args).not.toContain("--dangerously-skip-permissions");
    expect(safe.args).toContain("acceptEdits");
    delete process.env.ANTHROPIC_API_KEY;
  });
  it("评委只读、json 输出；正文取 result；统计取 result 行", () => {
    const j = rt.invocation({ role: "judge", prompt: "J", cwd: root }, "claude");
    expect(j.args).toEqual(expect.arrayContaining(["--allowedTools", "Read", "json"]));
    expect(rt.finalText(JSON.stringify({ result: "hi" }))).toBe("hi");
    const st = rt.stats([JSON.stringify({ type: "result", num_turns: 4, total_cost_usd: 1.5, duration_ms: 120000, subtype: "success", is_error: true, result: "You've hit your limit" })]);
    expect(st).toMatchObject({ turns: 4, cost_usd: 1.5, minutes: 2, error: "You've hit your limit" });
  });
});

describe("agy 参数与输出解析", () => {
  const rt = getRuntime("agy");
  it("提示放最后；bench builder 跳过权限；桥接 builder 用会话级 settings 禁 shell、只许写任务目录", () => {
    const full = rt.invocation({ role: "builder", prompt: "多行\n提示", cwd: root, model: "gemini-4-neon-high", timeoutMin: 30 }, "agy");
    expect(full.args.slice(-2)).toEqual(["-p", "多行\n提示"]);
    expect(full.args).toEqual(expect.arrayContaining(["--model", "gemini-4-neon-high", "--print-timeout", "30m", "--dangerously-skip-permissions", "stream-json"]));
    expect(full.stdin).toBeUndefined();
    const safe = rt.invocation({ role: "builder", prompt: "P", cwd: "/jobs/1", access: "safe" }, "agy");
    expect(safe.args).not.toContain("--dangerously-skip-permissions");
    const perm = JSON.parse(safe.args[safe.args.indexOf("--settings") + 1]).permissions;
    expect(perm.deny).toContain("command(*)");
    expect(perm.allow).toEqual(expect.arrayContaining(["mcp(*)", "write_file(/jobs/1)"]));
  });
  it("评委 / 评论员只读，可加读图目录", () => {
    const j = rt.invocation({ role: "judge", prompt: "J", cwd: root, readDirs: ["/runs/a"] }, "agy");
    expect(JSON.parse(j.args[j.args.indexOf("--settings") + 1]).permissions.deny).toEqual(expect.arrayContaining(["command(*)", "write_file(*)"]));
    expect(j.args).toEqual(expect.arrayContaining(["--add-dir", "/runs/a", "json"]));
    expect(rt.finalText(JSON.stringify({ status: "SUCCESS", response: "评语" }))).toBe("评语");
    expect(rt.finalText("纯文本\n")).toBe("纯文本");
  });
  it("step_update（平铺或 payload 包装）→ 工具调用，同一步骤的开始/结束只计一次；result → 统计", () => {
    const ev = (p: any, wrap: boolean) => JSON.stringify(wrap ? { type: "step_update", payload: p } : { type: "step_update", ...p });
    const lines = [
      ev({ step_index: 1, state: "ACTIVE", step_type: "tool", tool_info: { name: "voxelcraft_voxelcraft_voxel_build" } }, true),
      ev({ step_index: 1, state: "DONE", step_type: "tool", tool_info: { name: "voxelcraft_voxelcraft_voxel_build" } }, true),
      ev({ step_index: 2, state: "DONE", step_type: "tool", tool_name: "mcp_voxelcraft_voxel_finish" }, false),
      ev({ step_index: 3, state: "DONE", step_type: "agent_response", text_delta: "voxel_build" }, false),
      JSON.stringify({ type: "result", payload: { status: "ERROR", error: { message: "quota exhausted" }, num_turns: 5, duration_seconds: 120, usage: { total_tokens: 42 } } }),
    ];
    expect(rt.toolCalls(lines[0])[0]).toMatchObject({ name: "voxelcraft_voxelcraft_voxel_build", started: true });
    expect(countVoxelTools(rt, lines)).toEqual({ voxel_build: 1, voxel_finish: 1 });
    expect(rt.stats(lines)).toMatchObject({ turns: 5, minutes: 2, stop: "ERROR", error: "quota exhausted", tokens: { total: 42 } });
    expect(rt.stats([JSON.stringify({ conversation_id: "c", status: "SUCCESS", num_turns: 3, duration_seconds: 60 })])).toMatchObject({ turns: 3, minutes: 1 });
  });
  it("工作区插件：mcp_config 带运行环境（不含 token）、skills 拷入", () => {
    const cwd = join(root, "ws"); mkdirSync(cwd);
    process.env.VOXELCRAFT_TOKEN = "secret";
    rt.prepare!({ role: "builder", prompt: "", cwd, pluginRoot: plugin, env: { VOXELCRAFT_RUNS: "/r", VOXELCRAFT_MAX_ITER: "3" } });
    delete process.env.VOXELCRAFT_TOKEN;
    const dir = join(cwd, ".agents", "plugins", "voxelcraft");
    const srv = JSON.parse(readFileSync(join(dir, "mcp_config.json"), "utf8")).mcpServers.voxelcraft;
    expect(srv.command).toBe(process.execPath);
    expect(srv.args[0]).toBe(join(plugin, "dist", "server.js"));
    expect(srv.env).toMatchObject({ VOXELCRAFT_RUNS: "/r", VOXELCRAFT_MAX_ITER: "3" });
    expect(srv.env.VOXELCRAFT_TOKEN).toBeUndefined();
    expect(JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8")).name).toBe("voxelcraft");
    expect(existsSync(join(dir, "skills", "voxel-build", "SKILL.md"))).toBe(true);
  });
});

describe("bench 入口 agentCli（假 harness）", () => {
  it("agy builder：写 transcript 与归一化 session.json（工具计数去重）", async () => {
    const out = join(root, "bench1"), work = join(out, "work"); mkdirSync(work, { recursive: true });
    writeFileSync(join(out, "prompt.txt"), "建一座塔");
    const code = await agentCli(["builder", "--agent", "agy", "--bin", fakeAgy, "--cwd", work, "--prompt-file", join(out, "prompt.txt"), "--plugin", plugin,
      "--model", "gemini-4-neon-high", "--env", `VOXELCRAFT_RUNS=${out}`, "--transcript", join(out, "transcript.jsonl"), "--stats", join(out, "session.json")]);
    expect(code).toBe(0);
    const s = JSON.parse(readFileSync(join(out, "session.json"), "utf8"));
    expect(s).toMatchObject({ agent: "agy", model: "gemini-4-neon-high", turns: 7, minutes: 1.5, stop: "SUCCESS", exit: 0, tools: { voxel_start: 1, voxel_build: 2, voxel_finish: 1 } });
    expect(s.tokens.total).toBe(150);
    expect(existsSync(join(out, "vc-x-1", "final.nbt"))).toBe(true);
    expect(readFileSync(join(out, "transcript.jsonl"), "utf8").split("\n").filter(Boolean).length).toBeGreaterThan(5);
    // MCP 服务端环境里带上 harness 名，评论员默认跟 builder 同一 harness
    const cfg = JSON.parse(readFileSync(join(work, ".agents/plugins/voxelcraft/mcp_config.json"), "utf8"));
    expect(cfg.mcpServers.voxelcraft.env.VOXELCRAFT_AGENT).toBe("agy");
  });
  it("评委：{{READ_TOOL}} 换成各 harness 的看图工具；正文写到 --text", async () => {
    const run = join(root, "judgeRun"); mkdirSync(run);
    writeFileSync(join(run, "p.txt"), "请用{{READ_TOOL}}查看这些图");
    expect(await agentCli(["judge", "--agent", "agy", "--bin", fakeAgy, "--cwd", run, "--prompt-file", join(run, "p.txt"), "--text", join(run, "a.txt")])).toBe(0);
    expect(JSON.parse(readFileSync(join(run, "agy-args.json"), "utf8")).prompt).toContain("view_file");
    expect(readFileSync(join(run, "a.txt"), "utf8")).toContain('"total": 33');
    expect(await agentCli(["judge", "--agent", "claude", "--bin", fakeClaude, "--cwd", run, "--prompt-file", join(run, "p.txt"), "--text", join(run, "c.txt"), "--stats", join(run, "c.json")])).toBe(0);
    expect(JSON.parse(readFileSync(join(run, "claude-args.json"), "utf8")).prompt).toBe("请用Read 工具查看这些图");
    expect(readFileSync(join(run, "c.txt"), "utf8")).toContain('"total": 30');
    expect(JSON.parse(readFileSync(join(run, "c.json"), "utf8"))).toMatchObject({ agent: "claude", cost_usd: 0.12, minutes: 1 });
  });
});

describe("mod 桥接切到 agy（假 harness）", async () => {
  const scan = join(root, "site.scan.json.gz"); writeFileSync(scan, "x");
  const ctx = await serve({ token: "t", root: join(root, "jobs"), pluginDir: plugin, agent: "agy", bin: fakeAgy, model: "gemini-4-carbon-high" });
  afterAll(() => { ctx.queue.shutdown(); ctx.server.close(); });
  const call = async (method: string, p: string, body?: unknown) => (await fetch(`http://127.0.0.1:${ctx.port}${p}`, { method, headers: { authorization: "Bearer t" }, body: body ? JSON.stringify(body) : undefined })).json() as Promise<any>;

  it("health 用 agy usage 检查登录；设计任务经工作区插件跑完，阶段来自 step_update", async () => {
    const h = await call("GET", "/health");
    expect(h).toMatchObject({ ok: true, agent: "agy" });
    expect(h.auth.detail).toContain("Limit");
    const j = await call("POST", "/jobs", { kind: "design", scan, prompt: "湖边六角亭" });
    let d: any;
    for (let i = 0; i < 100; i++) { d = await call("GET", `/jobs/${j.id}`); if (d.status !== "queued" && d.status !== "running") break; await new Promise(r => setTimeout(r, 50)); }
    expect(d.status).toBe("done");
    expect(d.result.origin).toEqual([1, 2, 3]);
    const args = JSON.parse(readFileSync(join(root, "jobs", j.id, "agy-args.json"), "utf8"));
    expect(args.a).toEqual(expect.arrayContaining(["--model", "gemini-4-carbon-high"]));
    expect(args.a).not.toContain("--dangerously-skip-permissions");
    expect(args.prompt).toContain(scan);
    expect(readFileSync(join(root, "jobs", j.id, "transcript.jsonl"), "utf8")).toContain("voxel_finish");
  });
});
