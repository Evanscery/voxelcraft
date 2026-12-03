import { afterAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { phaseOf, runSnapshot } from "../src/bridge/jobs.js";
import { serve } from "../src/bridge/serve.js";

// 假 claude：按 stream-json 打出 voxel_start/build/finish，并在 VOXELCRAFT_RUNS 下写出 run 目录与成品文件。
// 提示里含 "FAIL" 时不写成品（模拟 builder 未 finish）；含 "SLOW" 时等待，便于测取消。记录收到的参数与 API key 是否被去掉
const FAKE = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2);
if (a[0] === "auth") { console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })); process.exit(0); }
const prompt = fs.readFileSync(0, "utf8"), runs = process.env.VOXELCRAFT_RUNS;
fs.writeFileSync(path.join(runs, "args.json"), JSON.stringify({ a, prompt, apiKey: process.env.ANTHROPIC_API_KEY ?? null }));
const say = n => console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__plugin_voxelcraft_voxelcraft__" + n }] } }));
const run = path.join(runs, "vc-x-1"), it = path.join(run, "iter-1");
fs.mkdirSync(it, { recursive: true });
say("voxel_start");
fs.writeFileSync(path.join(it, "script.js"), "// v1");
fs.writeFileSync(path.join(it, "sheet.jpg"), "jpg");
fs.writeFileSync(path.join(it, "critique.md"), "屋顶太平");
fs.writeFileSync(path.join(run, "run.json"), JSON.stringify({ iteration: 1, maxIterations: 2, lastModel: path.join(it, "model.json"), site: "/s.scan.json.gz" }));
say("voxel_build");
const finish = () => {
  if (prompt.includes("FAIL")) process.exit(0);
  say("voxel_finish");
  fs.writeFileSync(path.join(run, "final.nbt"), "nbt"); fs.writeFileSync(path.join(run, "final.jpg"), "jpg");
  fs.writeFileSync(path.join(run, "final-materials.json"), JSON.stringify({ origin: [10, 64, -5], size: [3, 4, 5], total: 1, items: [] }));
  fs.writeFileSync(path.join(run, "result.json"), JSON.stringify({ summary: "一座小亭" }));
};
if (prompt.includes("SLOW")) setTimeout(finish, 20000); else finish();
`;

const root = mkdtempSync(join(tmpdir(), "vc-bridge-"));
const fake = join(root, "fake-claude.js");
writeFileSync(fake, FAKE); chmodSync(fake, 0o755);
const scan = join(root, "site.scan.json.gz"); writeFileSync(scan, "x");
process.env.ANTHROPIC_API_KEY = "sk-test";
const ctx = await serve({ token: "t0k", root: join(root, "jobs"), pluginDir: root, claude: fake });
const base = `http://127.0.0.1:${ctx.port}`;
const call = async (method: string, p: string, body?: unknown, token = "t0k") => {
  const r = await fetch(base + p, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { code: r.status, body: await r.json() as any };
};
const until = async (id: string, ok: (j: any) => boolean) => {
  for (let i = 0; i < 100; i++) { const j = (await call("GET", `/jobs/${id}`)).body; if (ok(j)) return j; await new Promise(r => setTimeout(r, 50)); }
  throw new Error("timeout");
};
afterAll(() => { ctx.queue.shutdown(); ctx.server.close(); });

describe("bridge", () => {
  it("token 不对返回 401；health 报告所选 harness（默认 claude）的登录状态", async () => {
    expect((await call("GET", "/health", undefined, "bad")).code).toBe(401);
    const h = await call("GET", "/health");
    expect(h.body.agent).toBe("claude");
    expect(h.body.ok).toBe(true);
    expect(h.body.auth).toMatchObject({ loggedIn: true, authMethod: "claude.ai" });
  });

  it("设计任务：跑完拿到蓝图路径、原点、预览与评论；API key 被去掉，不给 Bash", async () => {
    const j = (await call("POST", "/jobs", { kind: "design", scan, prompt: "湖边六角亭" })).body;
    expect(j.status).toMatch(/queued|running/);
    const d = await until(j.id, x => x.status === "done");
    expect(d.result.origin).toEqual([10, 64, -5]);
    expect(existsSync(d.result.nbt)).toBe(true);
    expect(d.result.summary).toBe("一座小亭");
    expect(d.preview.endsWith("final.jpg")).toBe(true);
    expect(d.critique).toBe("屋顶太平");
    const args = JSON.parse(readFileSync(join(root, "jobs", j.id, "args.json"), "utf8"));
    expect(args.apiKey).toBeNull();
    expect(args.a).not.toContain("Bash");
    expect(args.prompt).toContain(scan);
  });

  it("修改任务：提示带上父任务的最终脚本与场地，只 build 一次", async () => {
    const parent = ctx.queue.jobs.find(j => j.status === "done")!;
    const r = (await call("POST", "/jobs", { kind: "revise", parent: parent.id, prompt: "屋顶改成攒尖" })).body;
    const d = await until(r.id, x => x.status === "done");
    const prompt = JSON.parse(readFileSync(join(root, "jobs", d.id, "args.json"), "utf8")).prompt;
    expect(prompt).toContain("max_iterations 用 1");
    expect(prompt).toContain(join(parent.runDir!, "iter-1", "script.js"));
    expect(prompt).toContain("屋顶改成攒尖");
    expect(prompt).toContain("湖边六角亭");
  });

  it("未 finish 记为失败；运行中可取消；缺扫描文件直接 400", async () => {
    const f = (await call("POST", "/jobs", { kind: "design", scan, prompt: "FAIL" })).body;
    expect((await until(f.id, x => x.status !== "queued" && x.status !== "running")).status).toBe("failed");
    const s = (await call("POST", "/jobs", { kind: "design", scan, prompt: "SLOW" })).body;
    await until(s.id, x => x.status === "running" && x.iteration === 1);
    expect((await call("DELETE", `/jobs/${s.id}`)).body.cancelled).toBe(true);
    expect((await call("GET", `/jobs/${s.id}`)).body.status).toBe("cancelled");
    expect((await call("POST", "/jobs", { kind: "design", scan: "/nope", prompt: "x" })).code).toBe(400);
  });

  it("阶段解析与 run 快照", () => {
    expect(phaseOf(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__plugin_voxelcraft_voxelcraft__voxel_build" }] } }))).toBe("build");
    expect(phaseOf("not json")).toBeNull();
    expect(runSnapshot(undefined)).toEqual({});
  });
});
