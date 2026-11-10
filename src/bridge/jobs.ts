// 桥接任务队列：游戏 mod 提交「设计 / 修改」任务 → 串行起 `claude -p` 会话跑现有 MCP 流程（voxel_start → build ×2 → finish）。
// 订阅有速率限制，所以同一时间只跑一个任务；任务状态落盘在 <root>/jobs.json，重启后仍可查询（运行中的任务记为失败）。
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export interface JobInput {
  kind: "design" | "revise";
  /** 建筑需求（design）或修改意见（revise） */
  prompt: string;
  /** design：scan@1 文件路径（游戏扫描的地形） */
  scan?: string;
  /** revise：在哪个任务的最终脚本上改 */
  parent?: string;
  /** 发起者（mod 填玩家名），只用于显示 */
  owner?: string;
}
export interface Job extends JobInput {
  id: string; status: JobStatus; phase: string; created: number; started?: number; ended?: number;
  error?: string; runDir?: string;
  result?: { nbt: string; materials: string; image?: string; summary?: string; origin?: number[]; size?: number[] };
}
export interface JobView extends Job {
  iteration?: number; maxIterations?: number;
  /** 最新一张预览图（JPEG 路径）：成品 > 评论员透视 > 四视图 */
  preview?: string;
  critique?: string;
}
export interface QueueOpts {
  root: string;
  /** 插件根目录（含 .claude-plugin、.mcp.json、skills、dist） */
  pluginDir: string;
  claude?: string;
  maxTurns?: number;
  timeoutMin?: number;
}

const TOOL_PHASE: Record<string, string> = { voxel_start: "start", voxel_build: "build", voxel_render: "render", voxel_finish: "finish", voxel_materials: "materials", voxel_palette: "materials" };

export class JobQueue {
  jobs: Job[] = [];
  private child: ChildProcess | null = null;
  private running: string | null = null;
  private seq = 0;
  constructor(readonly o: QueueOpts) {
    mkdirSync(o.root, { recursive: true });
    const p = join(o.root, "jobs.json");
    if (existsSync(p)) {
      this.jobs = JSON.parse(readFileSync(p, "utf8"));
      for (const j of this.jobs) if (j.status === "running" || j.status === "queued") { j.status = "failed"; j.error = "桥接重启，任务中断"; j.ended = Date.now(); }
      this.save();
    }
  }
  private save() { writeFileSync(join(this.o.root, "jobs.json"), JSON.stringify(this.jobs, null, 1)); }

  submit(input: JobInput): Job {
    if (input.kind === "design" && (!input.scan || !existsSync(input.scan))) throw new Error(`找不到扫描文件 ${input.scan}`);
    if (input.kind === "revise") {
      const p = this.jobs.find(j => j.id === input.parent);
      if (!p || p.status !== "done") throw new Error(`父任务 ${input.parent} 不存在或未完成`);
    }
    if (!input.prompt?.trim()) throw new Error("prompt 为空");
    const id = `${new Date().toISOString().replace(/\D/g, "").slice(2, 14)}-${(++this.seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const job: Job = { ...input, id, status: "queued", phase: "queued", created: Date.now() };
    this.jobs.push(job); this.save();
    this.pump();
    return job;
  }

  get(id: string): JobView | undefined {
    const j = this.jobs.find(x => x.id === id);
    return j && { ...j, ...runSnapshot(j.runDir ?? findRun(this.dir(j))) };
  }

  cancel(id: string): boolean {
    const j = this.jobs.find(x => x.id === id);
    if (!j || (j.status !== "queued" && j.status !== "running")) return false;
    if (j.status === "running") this.child?.kill("SIGTERM");
    j.status = "cancelled"; j.ended = Date.now(); this.save();
    return true;
  }

  shutdown() { this.child?.kill("SIGTERM"); }

  private dir(j: Job) { return join(this.o.root, j.id); }

  private pump() {
    if (this.running) return;
    const j = this.jobs.find(x => x.status === "queued");
    if (!j) return;
    this.running = j.id;
    j.status = "running"; j.phase = "start"; j.started = Date.now(); this.save();
    const dir = this.dir(j); mkdirSync(dir, { recursive: true });
    const env: NodeJS.ProcessEnv = { ...process.env, VOXELCRAFT_RUNS: dir, VOXELCRAFT_CRITIQUE: "1" };
    // 走 Claude 订阅：环境里的 API key 会让 claude 改用按量计费的 API
    delete env.ANTHROPIC_API_KEY;
    const args = ["-p", "--plugin-dir", this.o.pluginDir, "--max-turns", String(this.o.maxTurns ?? 60),
      // 不给 Bash；Write/Edit 由 acceptEdits 放行，且只限任务目录（cwd，脚本也在这里）
      "--permission-mode", "acceptEdits", "--allowedTools", "Read", "Skill", "ToolSearch", "mcp__plugin_voxelcraft_voxelcraft",
      "--output-format", "stream-json", "--verbose"];
    const p = spawn(this.o.claude ?? process.env.VOXELCRAFT_CLAUDE ?? "claude", args, { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"], shell: process.platform === "win32" });
    this.child = p;
    // 提示走 stdin：Windows 上 claude 可能是 .cmd，要经 shell，多行中文放在参数里会被拆坏
    p.stdin!.on("error", () => {}); p.stdin!.end(this.prompt(j));
    let buf = "", err = "";
    const log = join(dir, "transcript.jsonl");
    writeFileSync(log, "");
    p.stdout!.on("data", d => {
      buf += d;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        writeFileSync(log, line + "\n", { flag: "a" });
        const ph = phaseOf(line);
        if (ph && j.status === "running") { j.phase = ph; this.save(); }
      }
    });
    p.stderr!.on("data", d => (err = (err + d).slice(-2000)));
    const timer = setTimeout(() => p.kill("SIGKILL"), (this.o.timeoutMin ?? 45) * 60_000);
    const done = (code: number | null, why?: string) => {
      clearTimeout(timer);
      this.child = null; this.running = null;
      if (j.status === "running") {
        const run = findRun(dir);
        j.runDir = run;
        const r = run && collectResult(run);
        if (r) { j.status = "done"; j.phase = "done"; j.result = r; }
        else { j.status = "failed"; j.phase = "failed"; j.error = why ?? `builder 未完成 finish（退出码 ${code}）${err ? "：" + err.slice(-300) : ""}`; }
        j.ended = Date.now();
      }
      this.save();
      this.pump();
    };
    p.on("exit", code => done(code));
    p.on("error", e => done(null, `无法启动 claude：${e.message}`));
  }

  /** 给 builder 的提示：设计任务与 bench 相同的格式；修改任务在父任务的最终脚本上做一次增量修改 */
  prompt(j: Job): string {
    const name = `vc-${j.id.slice(-6)}`;
    if (j.kind === "design") return [
      `使用 voxel-build skill 完成下面的建筑需求。调用 voxel_start 时 name 用 "${name}"，site 用 "${resolve(j.scan!)}"。`,
      "这块地形是玩家在 Minecraft 里扫描的真实区域；成品会作为蓝图放回原处，由游戏内的机器逐块建造（生存模式需要玩家备齐材料）。",
      "", j.prompt,
    ].join("\n");
    const parent = this.jobs.find(x => x.id === j.parent)!;
    const base = parent.runDir && lastScript(parent.runDir);
    const site = parent.runDir && JSON.parse(readFileSync(join(parent.runDir, "run.json"), "utf8")).site;
    return [
      `使用 voxel-build skill 修改一个已有设计。调用 voxel_start 时 name 用 "${name}"，max_iterations 用 1，base_script 用 "${base}"${site ? `，site 用 "${site}"` : ""}。`,
      "脚本已复制到 script_path：只用 Edit 改需要动的段落，voxel_build 一次，然后 voxel_finish。",
      "", "【原需求】", parent.prompt, "", "【修改意见】", j.prompt,
    ].join("\n");
  }
}

/** stream-json 一行 → 当前阶段（看 builder 正在调用哪个 voxel_* 工具） */
export function phaseOf(line: string): string | null {
  let m: any;
  try { m = JSON.parse(line); } catch { return null; }
  if (m.type !== "assistant") return null;
  for (const c of m.message?.content ?? []) {
    if (c.type !== "tool_use") continue;
    const t = String(c.name).split("__").pop()!;
    if (TOOL_PHASE[t]) return TOOL_PHASE[t];
  }
  return null;
}

/** 任务目录下由 voxel_start 建出的 run 目录（含 run.json） */
export function findRun(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const runs = readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && existsSync(join(dir, e.name, "run.json"))).map(e => join(dir, e.name));
  return runs.sort().pop();
}

function lastScript(run: string): string | undefined {
  const s = JSON.parse(readFileSync(join(run, "run.json"), "utf8"));
  return s.lastModel ? join(dirname(s.lastModel), "script.js") : undefined;
}

function collectResult(run: string): Job["result"] | undefined {
  const nbt = join(run, "final.nbt"), materials = join(run, "final-materials.json");
  if (!existsSync(nbt) || !existsSync(materials)) return undefined;
  const m = JSON.parse(readFileSync(materials, "utf8"));
  const r = existsSync(join(run, "result.json")) ? JSON.parse(readFileSync(join(run, "result.json"), "utf8")) : {};
  return { nbt, materials, image: existsSync(join(run, "final.jpg")) ? join(run, "final.jpg") : undefined, summary: r.summary, origin: m.origin, size: m.size };
}

/** run 目录的实时状态：轮次、最新预览图、评论员意见 */
export function runSnapshot(run: string | undefined): Partial<JobView> {
  if (!run || !existsSync(join(run, "run.json"))) return {};
  const s = JSON.parse(readFileSync(join(run, "run.json"), "utf8"));
  const out: Partial<JobView> = { runDir: run, iteration: s.iteration, maxIterations: s.maxIterations };
  const iters = readdirSync(run).filter(n => /^iter-\d+$/.test(n)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const last = iters.length ? join(run, iters[iters.length - 1]) : undefined;
  const cands = [join(run, "final.jpg"), ...(last ? [join(last, "critic-se.jpg"), join(last, "sheet.jpg")] : [])];
  out.preview = cands.find(existsSync);
  for (const it of [...iters].reverse()) {
    const c = join(run, it, "critique.md");
    if (existsSync(c)) { out.critique = readFileSync(c, "utf8"); break; }
  }
  return out;
}
