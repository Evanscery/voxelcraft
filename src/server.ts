// VoxelCraft MCP 服务：voxel_start / voxel_build / voxel_render / voxel_finish
// 每个 run 的状态落盘在 <runsRoot>/<run_id>/run.json；迭代预算、失败次数、墙钟、停滞检测都在服务端强制执行。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { VoxelWorld, type ModelData } from "./core/world.js";
import { hasVanillaTextures, fetchVanillaTextures } from "./textures/fetch-vanilla.js";
import { focusFor, render, renderBrief } from "./render/headless.js";
import { paletteModel, searchMaterials } from "./core/materials.js";
import { runScript } from "./runner/sandbox.js";
import { writeViewer } from "./viewer/viewer.js";
import { loadSite, siteSummary } from "./site/site.js";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const RUNS = resolve(process.env.VOXELCRAFT_RUNS ?? join(process.cwd(), "voxel-runs"));
const LIMITS = { defaultIter: 6, maxIter: 10, maxFailures: 4, rendersPerIter: 3, wallMinutes: Number(process.env.VOXELCRAFT_WALL_MINUTES ?? 30) };

interface IterRec { iter: number; blocks: number; issues: number; changed: number; ratio: number }
interface RunState {
  id: string; name: string; prompt: string; created: number; maxIterations: number;
  iteration: number; failures: number; rendersThisIter: number; stagnantStreak: number;
  finished: boolean; history: IterRec[]; lastModel?: string;
  /** 场地文件（预载的真实地形） */
  site?: string;
  /** 已请求过评论的迭代号（每轮最多一次） */
  critiqued?: number;
}

const runDir = (id: string) => join(RUNS, id);
function load(id: string): RunState {
  const p = join(runDir(id), "run.json");
  if (!existsSync(p)) throw new Error(`run_id 不存在: ${id}。先调用 voxel_start`);
  return JSON.parse(readFileSync(p, "utf8"));
}
const save = (s: RunState) => writeFileSync(join(runDir(s.id), "run.json"), JSON.stringify(s, null, 1));

/** 预算检查：返回拒绝原因或 null */
function budgetError(s: RunState, forBuild: boolean): string | null {
  if (s.finished) return "该 run 已 finish，不能再修改。如需继续请 voxel_start 新 run。";
  if ((Date.now() - s.created) / 60000 > LIMITS.wallMinutes) return `已超过 ${LIMITS.wallMinutes} 分钟墙钟上限。请立即调用 voxel_finish 定稿。`;
  if (forBuild && s.iteration >= s.maxIterations) return `迭代预算已用尽（${s.iteration}/${s.maxIterations}）。请立即调用 voxel_finish 定稿，不要再构建。`;
  if (forBuild && s.failures >= LIMITS.maxFailures) return `脚本失败次数已达上限（${LIMITS.maxFailures}）。请用最后一次成功的结果调用 voxel_finish。`;
  return null;
}

function diffModels(prev: ModelData | null, next: ModelData) {
  if (!prev) return { added: next.count, removed: 0, changed: 0 };
  const a = VoxelWorld.fromModel(prev), b = VoxelWorld.fromModel(next);
  let added = 0, removed = 0, changed = 0;
  for (const [k, id] of b.blocks) {
    const o = a.blocks.get(k);
    if (o === undefined) added++; else if (a.palette[o] !== b.palette[id]) changed++;
  }
  for (const k of a.blocks.keys()) if (!b.blocks.has(k)) removed++;
  return { added, removed, changed };
}

/** 缩进 JSON，但纯数值/字符串数组保持一行，省 token */
const compact = (o: unknown) => JSON.stringify(o, null, 1).replace(/\[\s+([^\[\]{}]*?)\s+\]/g, (_, inner: string) => `[${inner.replace(/\s*\n\s*/g, " ")}]`);
const text = (o: unknown) => ({ type: "text" as const, text: typeof o === "string" ? o : compact(o) });
const image = (buf: Buffer) => ({ type: "image" as const, data: buf.toString("base64"), mimeType: "image/jpeg" });
const fail = (msg: string) => ({ content: [text(msg)], isError: true });

async function ensureTextures() {
  if (!hasVanillaTextures()) { try { await fetchVanillaTextures(); } catch { /* 回退为程序化颜色 */ } }
}

/** 有场地时只画建筑周边 margin 格内的地形（远处地形会挡住正交视图，也拖慢渲染） */
function clipFor(b: { min: number[]; max: number[] } | null | undefined, margin?: number) {
  if (!b || margin === undefined) return undefined;
  return { min: [b.min[0] - margin, b.min[1] - Math.max(12, margin / 2), b.min[2] - margin], max: [b.max[0] + margin, 4096, b.max[2] + margin] };
}

const server = new McpServer({ name: "voxelcraft", version: "0.1.0" });

server.registerTool("voxel_start", {
  description: "开始一个体素建筑任务（run）。返回 run_id、脚本路径与迭代预算。每个建筑任务只调用一次。",
  inputSchema: {
    name: z.string().describe("简短英文名，如 kiyomizu"),
    prompt: z.string().describe("用户的建筑需求原文"),
    max_iterations: z.number().int().min(1).max(LIMITS.maxIter).optional().describe(`成功构建次数上限，默认 ${LIMITS.defaultIter}，最大 ${LIMITS.maxIter}`),
    site: z.string().optional().describe("场地：内置场地名（如 mountain-1）或 .site.json(.gz) 路径。给定后每次构建都会先预载这块真实地形，建筑要融入其中"),
  },
}, async ({ name, prompt, max_iterations, site }) => {
  await ensureTextures();
  const ts = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32)}-${ts}`;
  mkdirSync(runDir(id), { recursive: true });
  let sitePath: string | undefined;
  if (site) {
    sitePath = /[\/]|\.json/.test(site) ? resolve(site) : join(PLUGIN_ROOT, "bench", "sites", `${site}.site.json.gz`);
    if (!existsSync(sitePath)) return fail(`找不到场地 ${site}（${sitePath}）`);
  }
  const s: RunState = { id, name, prompt, created: Date.now(), maxIterations: max_iterations ?? LIMITS.defaultIter, iteration: 0, failures: 0, rendersThisIter: 0, stagnantStreak: 0, finished: false, history: [], site: sitePath };
  save(s);
  const content: any[] = [text({
    run_id: id, script_path: join(runDir(id), "build.js"),
    budget: { iterations: s.maxIterations, script_failures: LIMITS.maxFailures, extra_renders_per_iteration: LIMITS.rendersPerIter, wall_minutes: LIMITS.wallMinutes },
    next: sitePath
      ? "已加载场地（见下方摘要与高程图）：先选址（看坡向、平缓区、树木、水体），再用 Write 写脚本到 script_path 并 voxel_build。场地方块已预载为地形，脚本里用 siteY(x,z)/slopeAt(x,z) 查询原地形，用 b.grade/excavate/embank/clearVegetation/retainingWall 做场地处理。"
      : "用 Write 把建筑脚本写到 script_path，再调用 voxel_build({run_id, script_path})。之后每轮用 Edit 修改该文件再构建。",
  })];
  if (sitePath) {
    const data = loadSite(sitePath), sum = siteSummary(data);
    content.push(text({ site: sum }));
    try {
      const img = await renderBrief({ size: data.size, ground: data.ground, water: data.water, trees: data.trees, flat: sum.flatCandidates, title: data.name });
      writeFileSync(join(runDir(id), "site-brief.jpg"), img);
      content.push(image(img));
    } catch (e: any) { content.push(text(`场地简报图渲染失败: ${e.message}`)); }
  }
  return { content };
});

server.registerTool("voxel_build", {
  description: "执行建筑脚本（JS，使用 DSL），返回诊断 JSON 与四视图合图（正/侧/顶正交 + 透视）。每次成功构建消耗 1 次迭代预算。",
  inputSchema: {
    run_id: z.string(),
    script_path: z.string().optional().describe("脚本文件路径（推荐：用 Edit 增量修改）"),
    script: z.string().optional().describe("或直接传脚本源码"),
    render: z.boolean().optional().describe("是否返回四视图，默认 true"),
  },
}, async ({ run_id, script_path, script, render: doRender }) => {
  let s: RunState;
  try { s = load(run_id); } catch (e: any) { return fail(e.message); }
  const why = budgetError(s, true);
  if (why) return fail(why);
  const src = script ?? (script_path && existsSync(script_path) ? readFileSync(script_path, "utf8") : null);
  if (!src) return fail("需要 script 或存在的 script_path");

  // 先在临时目录执行；成功记为 iter-N，失败记为 iter-N-failK，便于复盘
  const iterNo = s.iteration + 1;
  const dir = join(runDir(run_id), `iter-${iterNo}-pending`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "script.js"), src);
  const r = await runScript(join(dir, "script.js"), dir, { site: s.site });
  if (!r.ok || r.report.fatal) {
    s.failures++; save(s);
    renameSync(dir, join(runDir(run_id), `iter-${iterNo}-fail${s.failures}`));
    const f = r.ok ? r.report.fatal : { message: r.error };
    return fail(compact({ error: "脚本执行失败（不消耗迭代预算，但计入失败次数）", ...f, issues: r.report?.issues?.slice(0, 10), failures: `${s.failures}/${LIMITS.maxFailures}` }));
  }
  const okDir = join(runDir(run_id), `iter-${iterNo}`);
  rmSync(okDir, { recursive: true, force: true });
  renameSync(dir, okDir);
  const model: ModelData = JSON.parse(readFileSync(join(okDir, "model.json"), "utf8"));
  const prev: ModelData | null = s.lastModel && existsSync(s.lastModel) ? JSON.parse(readFileSync(s.lastModel, "utf8")) : null;
  const diff = diffModels(prev, model);
  const ratio = model.count ? (diff.added + diff.removed + diff.changed) / model.count : 0;
  const a = r.report.analysis;
  const issueCount = r.report.issues.length + (a.floating.blocks ? 1 : 0) + (a.pillars.ungrounded ? 1 : 0);
  const last = s.history[s.history.length - 1];
  s.stagnantStreak = last && ratio < 0.005 && issueCount >= last.issues ? s.stagnantStreak + 1 : 0;
  s.iteration = iterNo; s.rendersThisIter = 0; s.lastModel = join(okDir, "model.json");
  s.history.push({ iter: iterNo, blocks: model.count, issues: issueCount, changed: diff.added + diff.removed + diff.changed, ratio: Math.round(ratio * 1000) / 1000 });
  save(s);

  const remaining = s.maxIterations - s.iteration;
  const stagnant = s.stagnantStreak >= 2;
  const summary = {
    iteration: `${s.iteration}/${s.maxIterations}`, remaining,
    blocks: model.count, terrain_blocks: a.terrainCount, building: a.building, bbox: a.bounds,
    palette_top: a.paletteTop.slice(0, 8),
    issues: r.report.issues.slice(0, 12),
    floating: a.floating.blocks ? a.floating : undefined,
    pillars: a.pillars, symmetry: a.symmetry,
    ...(a.site ? { site_integration: a.site } : {}),
    diff: { ...diff, ratio: Math.round(ratio * 1000) / 1000 },
    logs: r.report.logs.length ? r.report.logs : undefined,
    exec_ms: r.report.execMs,
    ...(stagnant ? { stagnant: true } : {}),
    next: stagnant ? "连续两轮几乎没有变化且问题未减少：停止迭代，立即调用 voxel_finish。"
      : remaining === 0 ? "预算已用完：立即调用 voxel_finish。"
      : remaining === 1 ? "只剩最后 1 次构建：只修最重要的问题，之后必须 finish。"
      : "对照图片与 issues 列出本轮最多 3 条修改目标，再 Edit 脚本并 voxel_build；已满意则 voxel_finish。",
  };
  const content: any[] = [text(summary)];
  if (doRender !== false) {
    try {
      const img = await render(model, { kind: "sheet", focus: a.building ?? undefined, clip: clipFor(a.building, s.site ? 10 : undefined), title: `${s.name}  iter ${s.iteration}/${s.maxIterations}  ${model.count} blocks` });
      writeFileSync(join(okDir, "sheet.jpg"), img);
      content.push(image(img));
    }
    catch (e: any) { content.push(text(`渲染失败: ${e.message}`)); }
  }
  return { content };
});

server.registerTool("voxel_render", {
  description: "对最近一次成功构建补充渲染：单视图放大、剖面、或自定义角度透视。每轮迭代最多 3 次。",
  inputSchema: {
    run_id: z.string(),
    kind: z.enum(["sheet", "single", "beauty"]).optional().describe("sheet=多视图合图, single=单视图大图, beauty=成品透视"),
    views: z.array(z.enum(["front", "back", "east", "west", "top", "iso", "iso_nw"])).optional(),
    section: z.object({ axis: z.enum(["x", "y", "z"]), at: z.number().int() }).optional().describe("剖切：y 只画 y<=at；x 只画 x>=at；z 只画 z<=at"),
    yaw: z.number().optional().describe("beauty 视角方位角（度），45=东南，-45=西南，135=东北"),
    pitch: z.number().optional().describe("beauty 俯角（度）"),
  },
}, async ({ run_id, kind, views, section, yaw, pitch }) => {
  let s: RunState;
  try { s = load(run_id); } catch (e: any) { return fail(e.message); }
  const why = budgetError(s, false);
  if (why) return fail(why);
  if (!s.lastModel) return fail("还没有成功的构建");
  if (s.rendersThisIter >= LIMITS.rendersPerIter) return fail(`本轮补充渲染已达上限（${LIMITS.rendersPerIter}）。请修改脚本后重新 voxel_build，或 voxel_finish。`);
  s.rendersThisIter++; save(s);
  const model = JSON.parse(readFileSync(s.lastModel, "utf8"));
  try {
    const focus = focusFor(s.lastModel);
    const img = await render(model, { kind: kind ?? (views?.length === 1 ? "single" : "sheet"), views, section, yaw, pitch, focus, clip: clipFor(focus, s.site ? (kind === "beauty" ? 40 : 10) : undefined), panel: kind === "single" || views?.length === 1 ? 1000 : 600, title: s.name });
    return { content: [text({ renders_left_this_iteration: LIMITS.rendersPerIter - s.rendersThisIter }), image(img)] };
  } catch (e: any) { return fail(`渲染失败: ${e.message}`); }
});

// 独立评论员：另起一个只能读图的 claude 会话，只看图和需求挑毛病（弥补自评偏松）。VOXELCRAFT_CRITIQUE=0 关闭
if (process.env.VOXELCRAFT_CRITIQUE !== "0") server.registerTool("voxel_critique", {
  description: "请一位独立的建筑评论员只看最近一次构建的渲染图（两张成品视角 + 四视图）和需求原文，指出最影响观感的问题并严格打分。每轮迭代最多 1 次，不消耗构建预算，约需 1–2 分钟。建议在自认为接近完成、或不确定下一步改什么时使用。",
  inputSchema: {
    run_id: z.string(),
    focus: z.string().optional().describe("希望评论员特别关注的方面（可选），如「屋顶曲线」「与山坡的衔接」"),
  },
}, async ({ run_id, focus }) => {
  let s: RunState;
  try { s = load(run_id); } catch (e: any) { return fail(e.message); }
  const why = budgetError(s, false);
  if (why) return fail(why);
  if (!s.lastModel) return fail("还没有成功的构建");
  if (s.critiqued === s.iteration) return fail("本轮已经请求过评论。请根据意见修改并重新 voxel_build 后再请求。");
  s.critiqued = s.iteration; save(s);
  const iterDir = dirname(s.lastModel), model: ModelData = JSON.parse(readFileSync(s.lastModel, "utf8"));
  const focusBox = focusFor(s.lastModel), clip = clipFor(focusBox, s.site ? 40 : undefined);
  const imgs = [join(iterDir, "critic-se.jpg"), join(iterDir, "critic-nw.jpg"), join(iterDir, "sheet.jpg")];
  try {
    writeFileSync(imgs[0], await render(model, { kind: "beauty", width: 1400, height: 900, focus: focusBox, clip }));
    writeFileSync(imgs[1], await render(model, { kind: "beauty", width: 1400, height: 900, yaw: -135, focus: focusBox, clip }));
  } catch (e: any) { return fail(`渲染失败: ${e.message}`); }
  const metrics = existsSync(join(iterDir, "build.json")) ? JSON.parse(readFileSync(join(iterDir, "build.json"), "utf8")).analysis?.site : undefined;
  const prompt = [
    "你是一位严格、直言不讳的建筑评论员，同时精通 Minecraft 建筑。下面是一个体素建筑的需求原文，以及它当前的渲染图。",
    "", "【需求】", s.prompt, "",
    `请用 Read 工具查看这些图片：${imgs.filter(existsSync).join("、")}（前两张为东南、西北方向的成品透视，第三张为正/侧/顶正交 + 透视四视图，刻度为方块坐标，+x 东、+z 南）。`,
    metrics ? `
【地形融合自动指标】${JSON.stringify(metrics)}（cut/fill 为挖填方块数，trees.partial 为被切成半截的树）` : "",
    focus ? `
建造者希望你特别关注：${focus}` : "",
    "", "只根据图像评价（不要看任何代码或其他文件）。输出：",
    "1. 严格打分（1–10，6=可辨认但业余，8=熟练的 MC 建筑师，10=专业作品）：轮廓与比例、结构逻辑、细节与材质、" + (s.site ? "地形融合、" : "地形与环境、") + "对需求的忠实度。",
    "2. 最影响观感的 5 个问题，按严重程度排序，每条说清楚位置（用图中坐标或方位）和具体改法。",
    "3. 需求里有哪些要求在图中看不到或不像。",
    "简洁，总共不超过 400 字。",
  ].join("\n");
  const out = await new Promise<string>(res => {
    const p = spawn(process.env.VOXELCRAFT_CLAUDE ?? "claude", ["-p", prompt, "--allowedTools", "Read", "--max-turns", "8", "--output-format", "text"], { cwd: iterDir, stdio: ["ignore", "pipe", "pipe"] });
    let o = "", e = "";
    p.stdout.on("data", d => (o += d)); p.stderr.on("data", d => (e += d));
    const t = setTimeout(() => p.kill("SIGKILL"), 6 * 60_000);
    p.on("exit", code => { clearTimeout(t); res(code === 0 && o.trim() ? o.trim() : `评论员调用失败（退出码 ${code}）：${e.slice(-500)}`); });
    p.on("error", err => { clearTimeout(t); res(`评论员调用失败：${err.message}`); });
  });
  writeFileSync(join(iterDir, "critique.md"), out);
  return { content: [text(out)] };
});

server.registerTool("voxel_materials", {
  description: "检索方块材质（Minecraft 1.21.1）：按关键词、类别、色相、明度或目标颜色（Lab 距离）筛选，返回平均色和可用变体（stairs/slab/wall…）。不消耗迭代预算。",
  inputSchema: {
    query: z.string().optional().describe("名称关键词，空格分隔为「且」，如 'brick' 或 'dark oak'"),
    category: z.enum(["wood", "stone", "brick", "soil", "color", "metal", "glass", "plant", "light", "decor", "utility", "nature"]).optional(),
    hue: z.enum(["white", "gray", "black", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "magenta", "pink", "brown"]).optional(),
    near_color: z.string().optional().describe("目标颜色 #rrggbb，按色差排序，如朱漆 #c0392b"),
    lightness: z.tuple([z.number(), z.number()]).optional().describe("明度范围 [min,max]，0 黑 100 白"),
    forms: z.array(z.string()).optional().describe("必须具备的变体，如 [\"stairs\",\"slab\"]"),
    limit: z.number().int().min(1).max(100).optional(),
  },
}, async q => {
  await ensureTextures();
  return { content: [text(searchMaterials(q))] };
});

server.registerTool("voxel_palette", {
  description: "渲染材质色板图：每种材质展示整块、楼梯、台阶和墙/栅栏，并标注名称，用于直观比较和选材。最多 12 种，不消耗迭代预算。",
  inputSchema: { blocks: z.array(z.string()).min(1).max(12) },
}, async ({ blocks }) => {
  await ensureTextures();
  const { model, labels, unknown } = paletteModel(blocks);
  try {
    const img = await render(model, { kind: "beauty", width: Math.min(1600, 300 + blocks.length * 150), height: 620, yaw: 0, pitch: 30, labels });
    return { content: [...(unknown.length ? [text({ unknown })] : []), image(img)] };
  } catch (e: any) { return fail(`渲染失败: ${e.message}`); }
});

server.registerTool("voxel_finish", {
  description: "定稿：生成成品渲染图 final.jpg 与可交互 viewer.html，并结束该 run。",
  inputSchema: {
    run_id: z.string(),
    summary: z.string().describe("一两句话说明最终结果与已知不足"),
    self_score: z.number().min(0).max(10).describe("对照需求的自评分 0-10"),
    yaw: z.number().optional().describe("final.jpg 的方位角（度），应对准建筑正面/最具辨识度的一侧；45=东南，-45=西南，135=东北，-135=西北。场地任务缺省取下坡一侧的斜 45°"),
  },
}, async ({ run_id, summary, self_score, yaw: frontYaw }) => {
  let s: RunState;
  try { s = load(run_id); } catch (e: any) { return fail(e.message); }
  if (s.finished) return fail("该 run 已经 finish 过");
  if (!s.lastModel) { s.finished = true; save(s); return fail("没有任何成功构建，run 已关闭"); }
  const dir = runDir(run_id), model: ModelData = JSON.parse(readFileSync(s.lastModel, "utf8"));
  copyFileSync(s.lastModel, join(dir, "final-model.json"));
  const lastBuild = join(dirname(s.lastModel), "build.json");
  if (existsSync(lastBuild)) copyFileSync(lastBuild, join(dir, "final-build.json"));
  const content: any[] = [];
  try {
    const focus = focusFor(s.lastModel);
    const clip = clipFor(focus, s.site ? 40 : undefined);
    const downhill = s.site ? siteSummary(loadSite(s.site)).downhill : undefined;
    const yaw0 = frontYaw ?? (downhill ? ({ north: 135, south: 45, east: 45, west: -45 } as Record<string, number>)[downhill] : undefined);
    const img = await render(model, { kind: "beauty", width: 1600, height: 1000, yaw: yaw0, focus, clip, title: `${s.name} — ${model.count} blocks` });
    writeFileSync(join(dir, "final.jpg"), img);
    const img2 = await render(model, { kind: "beauty", width: 1600, height: 1000, yaw: -135, focus, clip, title: `${s.name} (north-west)` });
    writeFileSync(join(dir, "final-nw.jpg"), img2);
    content.push(image(img));
    // 场地任务再出一张全场地鸟瞰：看建筑在整座山里的位置与尺度
    if (s.site) {
      // 从下坡（视野开阔）一侧拍：建筑与身后的山体、脚下的谷地同框
      const yaw = ({ north: 160, south: -20, east: 70, west: -110 } as Record<string, number>)[downhill!] ?? 45;
      writeFileSync(join(dir, "final-site.jpg"), await render(model, { kind: "beauty", width: 1600, height: 1000, yaw, pitch: 30, title: `${s.name} — site overview` }));
    }
  } catch (e: any) { content.push(text(`成品渲染失败: ${e.message}`)); }
  writeViewer(model, join(dir, "viewer.html"), s.name);
  s.finished = true; save(s);
  writeFileSync(join(dir, "result.json"), JSON.stringify({ id: s.id, summary, self_score, iterations: s.iteration, failures: s.failures, history: s.history, blocks: model.count }, null, 1));
  content.unshift(text({ finished: true, final_image: join(dir, "final.jpg"), viewer: join(dir, "viewer.html"), iterations_used: s.iteration, history: s.history }));
  return { content };
});

await server.connect(new StdioServerTransport());
