// VoxelCraft MCP 服务：voxel_start / voxel_build / voxel_render / voxel_finish
// 每个 run 的状态落盘在 <runsRoot>/<run_id>/run.json；迭代预算、失败次数、墙钟、停滞检测都在服务端强制执行。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { craftYaws } from "./render/views.js";
import type { Dir } from "./core/state.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { getRuntime, startSession } from "./agents/index.js";
import { flowText } from "./flow.js";
import { z } from "zod";
import { VoxelWorld, type ModelData } from "./core/world.js";
import { hasVanillaTextures, fetchVanillaTextures } from "./textures/fetch-vanilla.js";
import { focusFor, render, renderBrief } from "./render/headless.js";
import { paletteModel, searchMaterials } from "./core/materials.js";
import { runScript } from "./runner/sandbox.js";
import { writeViewer } from "./viewer/viewer.js";
import { loadSite, siteSummary, builtinSite } from "./site/site.js";
import { activateGameCatalog } from "./core/game-load.js";
import { gameCatalog, moddedBlocks } from "./core/game.js";
import { aeroAvailable, aeroCatalog } from "./mech/aero.js";
import { writeAll } from "./blueprint/export.js";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const RUNS = resolve(process.env.VOXELCRAFT_RUNS ?? join(process.cwd(), "voxel-runs"));
// 固定两轮：第 1 轮构建 → 自动评论 → 第 2 轮修正 → finish。后续轮次收益小但耗费大，不再允许更多迭代
// 默认固定两轮（初稿 → 评审 → 修正）；VOXELCRAFT_MAX_ITER=3 时允许多一轮评审 + 修正
const LIMITS = { defaultIter: 2, maxIter: Math.min(3, Math.max(2, Number(process.env.VOXELCRAFT_MAX_ITER) || 2)), maxFailures: 4, rendersPerIter: 2, wallMinutes: Number(process.env.VOXELCRAFT_WALL_MINUTES ?? 30) };
const CRITIQUE_ON = process.env.VOXELCRAFT_CRITIQUE !== "0";
// 评论员的 harness / 模型：默认与 builder 相同（VOXELCRAFT_AGENT），可单独指定
const CRITIC = { agent: process.env.VOXELCRAFT_CRITIC_AGENT || process.env.VOXELCRAFT_AGENT, model: process.env.VOXELCRAFT_CRITIC_MODEL || undefined };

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

type RoomInfo = { name: string; use: string; y: number; height?: number; rect?: [[number, number], [number, number]] };
/** 室内图：分层平面（每层一张，标房间名）+ 沿长轴的纵剖面（正交）+ 剖切透视（看得到各层房间里的陈设）。返回写出的文件 */
async function interiorRenders(model: ModelData, rooms: RoomInfo[], focus: { min: number[]; max: number[] } | undefined, site: boolean, dir: string, prefix: string, name: string) {
  const files: string[] = [];
  if (!rooms.length) return files;
  const ys = [...new Set(rooms.map(r => r.y))].sort((a, c) => a - c), levels: number[] = [];
  for (const y of ys) if (!levels.length || y - levels[levels.length - 1] > 2) levels.push(y);
  const center = (r: RoomInfo) => r.rect ? [Math.round((r.rect[0][0] + r.rect[1][0]) / 2), r.y, Math.round((r.rect[0][1] + r.rect[1][1]) / 2)] : null;
  const labels = rooms.flatMap(r => { const c = center(r); return c ? [{ at: c, text: r.name, alt: r.use, size: 14 }] : []; });
  const plan = join(dir, `${prefix}-plan.jpg`);
  // 平面图只取房间所在范围（外扩 4 格）：飞艇的气囊、外伸支架不占画面，细长的船身按横幅排
  const rr = rooms.filter(r => r.rect), planClip = rr.length ? { min: [Math.min(...rr.map(r => r.rect![0][0])) - 4, -4096, Math.min(...rr.map(r => r.rect![0][1])) - 4], max: [Math.max(...rr.map(r => r.rect![1][0])) + 4, 4096, Math.max(...rr.map(r => r.rect![1][1])) + 4] } : clipFor(focus, site ? 4 : undefined);
  writeFileSync(plan, await render(model, { kind: "plans", levels: levels.slice(0, 6).map((y, i) => ({ at: y + 1, title: `L${i + 1}  y=${y}` })), labels, focus, clip: planClip, panel: levels.length > 1 ? 800 : 1000, title: `${name} — floor plans (${levels.length} level${levels.length > 1 ? "s" : ""})` }));
  files.push(plan);
  if (!focus) return files;
  // 纵剖：沿长轴、切在短轴中线，只保留镜头一侧的另一半
  const alongX = focus.max[0] - focus.min[0] >= focus.max[2] - focus.min[2];
  const cut = alongX ? Math.floor((focus.min[2] + focus.max[2]) / 2) : Math.ceil((focus.min[0] + focus.max[0]) / 2);
  const section = { axis: (alongX ? "z" : "x") as "z" | "x", at: cut };
  const kept = labels.filter((l, i) => { const r = rooms[i].rect; return !r || (alongX ? r[0][1] <= cut : r[1][0] >= cut); });
  const sec = join(dir, `${prefix}-section.jpg`);
  writeFileSync(sec, await render(model, { kind: "single", views: [alongX ? "front" : "west"], section, focus, clip: clipFor(focus, site ? 6 : undefined), panel: 1000, labels: kept, title: `${name} — long section` }));
  files.push(sec);
  const cutaway = join(dir, `${prefix}-interior.jpg`);
  writeFileSync(cutaway, await render(model, { kind: "beauty", width: 1600, height: 1000, yaw: alongX ? 22 : -68, pitch: 24, section, focus, clip: clipFor(focus, site ? 24 : undefined), labels: kept, title: `${name} — cutaway` }));
  files.push(cutaway);
  return files;
}

const server = new McpServer({ name: "voxelcraft", version: "0.1.0" });

server.registerTool("voxel_start", {
  description: "开始一个体素建筑任务（run）。返回 run_id、脚本路径与迭代预算。每个建筑任务只调用一次。",
  inputSchema: {
    name: z.string().describe("简短英文名，如 chapel、tower"),
    prompt: z.string().describe("用户的建筑需求原文"),
    max_iterations: z.number().int().min(1).max(LIMITS.maxIter).optional().describe(`成功构建次数上限，默认 ${LIMITS.defaultIter}（初稿 + 一次修正），最大 ${LIMITS.maxIter}`),
    base_script: z.string().optional().describe("修改已有设计时：把这份脚本复制到 script_path 作为起点（之后只用 Edit 改）"),
    site: z.string().optional().describe("场地：内置场地名（如 mountain-1）或游戏扫描文件路径（.scan.json.gz / .litematic / .schem / .nbt / .blueprint / 旧 .site.json.gz）。给定后每次构建都会先预载这块真实地形，建筑要融入其中"),
  },
}, async ({ name, prompt, max_iterations, site, base_script }) => {
  await ensureTextures();
  const ts = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32)}-${ts}`;
  mkdirSync(runDir(id), { recursive: true });
  let sitePath: string | undefined;
  if (site) {
    sitePath = /[\/.]/.test(site) ? resolve(site) : builtinSite(site);
    if (!existsSync(sitePath)) return fail(`找不到场地 ${site}（${sitePath}）`);
  }
  const s: RunState = { id, name, prompt, created: Date.now(), maxIterations: max_iterations ?? LIMITS.defaultIter, iteration: 0, failures: 0, rendersThisIter: 0, stagnantStreak: 0, finished: false, history: [], site: sitePath };
  save(s);
  if (base_script) {
    if (!existsSync(base_script)) return fail(`找不到 base_script ${base_script}`);
    copyFileSync(base_script, join(runDir(id), "build.js"));
  }
  const content: any[] = [text({
    run_id: id, script_path: join(runDir(id), "build.js"),
    budget: { iterations: s.maxIterations, script_failures: LIMITS.maxFailures, extra_renders_per_iteration: LIMITS.rendersPerIter, wall_minutes: LIMITS.wallMinutes },
    flow: s.maxIterations >= 2
      ? flowText(s.maxIterations, CRITIQUE_ON)
      : "只有 1 次构建：一次写全，构建后直接 voxel_finish。",
    next: base_script
      ? "script_path 里已经是要修改的那份脚本：先 Read 它，只用 Edit 改修改意见涉及的段落（不要 Write 重写），再 voxel_build。"
      : sitePath
      ? "已加载场地（见下方摘要与高程图）：先选址（看坡向、平缓区、树木、水体），再用 Write 写脚本到 script_path 并 voxel_build。场地方块已预载为地形，脚本里用 siteY(x,z)/slopeAt(x,z) 查询原地形，用 b.grade/excavate/embank/clearVegetation/retainingWall 做场地处理。"
      : "用 Write 把建筑脚本写到 script_path，再调用 voxel_build({run_id, script_path})。之后每轮用 Edit 修改该文件再构建。",
  })];
  if (sitePath) {
    const data = loadSite(sitePath), sum = siteSummary(data);
    content.push(text({ site: sum }));
    const cat = activateGameCatalog(data.source.catalog);
    if (cat) {
      const g = gameCatalog()!, mods = g.mods.map(m => m.id).filter(m => !["minecraft", "neoforge", "voxelcraft"].includes(m));
      const aero = aeroAvailable() ? aeroCatalog() : null;
      content.push(text({ game: { mc: g.mc, mods, moddedBlocks: moddedBlocks().length, physics: g.physics,
        note: "这局游戏的模组方块可以直接用（写全 id，如 ns:block）；b.gameBlocks(关键字) 列出可用 id。",
        ...(aero ? { aeronautics: { roles: aero, note: "装了 Create Aeronautics：飞艇按游戏真实规则核算（Read aeronautics.md）。用 b.aeroBlock(角色) 取 id" } } : {}) } }));
    }
    try {
      const img = await renderBrief({ size: data.size, ground: data.ground, water: data.water, trees: data.trees, flat: sum.flatCandidates, title: data.name });
      writeFileSync(join(runDir(id), "site-brief.jpg"), img);
      content.push(image(img));
    } catch (e: any) { content.push(text(`场地简报图渲染失败: ${e.message}`)); }
  }
  return { content };
});

server.registerTool("voxel_build", {
  description: "执行建筑脚本（JS，使用 DSL），返回诊断 JSON 与四视图合图（正/侧/顶正交 + 透视）。每次成功构建消耗 1 次迭代预算（默认共 2 次）；第 1 次之后自动附上独立评论员的意见（约 1–2 分钟）。",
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
  const issueCount = r.report.issues.length + (a.floating.blocks ? 1 : 0) + (a.pillars.ungrounded ? 1 : 0) + (a.fluids?.leaks || a.fluids?.breaches ? 1 : 0);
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
    ...(a.fluids?.leaks || a.fluids?.breaches ? { fluid_leak: { ...a.fluids, hint: "leaks=水会从这些出口流出去摊开（补池壁/池底，或让出口下方是水面）；breaches=挖开处紧挨场地原有的水，水会灌进来（留一圈挡水或填回）" } } : {}),
    pillars: a.pillars, symmetry: a.symmetry,
    ...(a.interior ? { rooms: a.interior.rooms.map((r: any) => `${r.name}(${r.use}) ${r.area}格${r.reachable ? "" : " ✗走不进"}`) } : {}),
    ...(a.site ? { site_integration: a.site } : {}),
    ...(r.report.focals ? { focals: r.report.focals.map((f: any) => f.name), focal_hint: "作品较大：成品与评论员会额外出这些区域的特写；用 b.focal(name, box) 指定最想被看清的地方" } : {}),
    ...(r.report.prefabs ? { prefabs: r.report.prefabs } : {}),
    ...(r.report.districts ? { districts: r.report.districts.map((d: any) => `${d.name} ${d.blocks}块 ${d.kinds}种 细节${Math.round(d.detail * 100)}%${d.plain ? " ←朴素" : ""}`) } : {}),
    ...(a.mech ? { mech: { ...a.mech, propulsion: a.mech.propulsion && { ...a.mech.propulsion, list: undefined } } } : {}),
    diff: { ...diff, ratio: Math.round(ratio * 1000) / 1000 },
    logs: r.report.logs.length ? r.report.logs : undefined,
    exec_ms: r.report.execMs,
    ...(stagnant ? { stagnant: true } : {}),
    next: stagnant ? "几乎没有变化且问题未减少：立即调用 voxel_finish。"
      : remaining === 0 ? "构建预算已用完：立即调用 voxel_finish，不要再构建。"
      : `还剩 ${remaining} 次构建${remaining === 1 ? "（最后一次）" : ""}。对照${CRITIQUE_ON ? "评论员意见、" : ""}图片与 issues，列出最多 5 条修改（先轮廓比例、再结构、最后细节），只用 Edit 改需要动的段落（不要用 Write 整份重写：最贵，还容易丢掉做好的部分），再 voxel_build${remaining === 1 ? "，之后 voxel_finish" : ""}。`,
  };
  const content: any[] = [text(summary)];
  // 四视图总是落盘（评论员与评委要用）；render:false 时只是不返回给 AI
  let sheetOk = false;
  try {
    const img = await render(model, { kind: "sheet", focus: a.building ?? undefined, clip: clipFor(a.building, s.site ? 10 : undefined), title: `${s.name}  iter ${s.iteration}/${s.maxIterations}  ${model.count} blocks` });
    writeFileSync(join(okDir, "sheet.jpg"), img);
    sheetOk = true;
    if (doRender !== false) content.push(image(img));
  }
  catch (e: any) { content.push(text(`渲染失败: ${e.message}`)); }
  // 两轮流程：还有构建预算时自动请评论员（每轮一次），意见直接附在结果里
  if (CRITIQUE_ON && remaining > 0 && sheetOk && !stagnant) content.push(text(`【独立评论员意见】\n${await critique(s)}`));
  if (remaining > 0) content.push(text(`下一步：从上面挑最多 5 条修改${r.report.weakest ? `（至少两条落在最朴素的分区「${r.report.weakest}」）` : ""}，只用 Edit 改 ${script_path ?? "脚本"} 里对应的段落（不要用 Write 整份重写），然后 voxel_build。`));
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

// 独立评论员：另起一个只能读图的 agent 会话（harness 见 src/agents），只看图和需求挑毛病（弥补自评偏松）。由 voxel_build 在第 1 轮后自动调用；VOXELCRAFT_CRITIQUE=0 关闭
async function critique(s: RunState): Promise<string> {
  if (!s.lastModel) return "（没有成功的构建）";
  s.critiqued = s.iteration; save(s);
  const iterDir = dirname(s.lastModel), model: ModelData = JSON.parse(readFileSync(s.lastModel, "utf8"));
  const focusBox = focusFor(s.lastModel), clip = clipFor(focusBox, s.site ? 40 : undefined);
  const imgs = [join(iterDir, "critic-se.jpg"), join(iterDir, "critic-nw.jpg"), join(iterDir, "sheet.jpg")];
  const build = existsSync(join(iterDir, "build.json")) ? JSON.parse(readFileSync(join(iterDir, "build.json"), "utf8")) : undefined;
  const analysis = build?.analysis, details: string[] = [];
  try {
    writeFileSync(imgs[0], await render(model, { kind: "beauty", width: 1400, height: 900, focus: focusBox, clip }));
    writeFileSync(imgs[1], await render(model, { kind: "beauty", width: 1400, height: 900, yaw: -135, focus: focusBox, clip }));
    for (const [i, f] of ((build?.focals ?? []) as { name: string; min: number[]; max: number[] }[]).slice(0, build?.districts ? 4 : 2).entries()) {
      const p = join(iterDir, `critic-detail-${i + 1}.jpg`);
      writeFileSync(p, await render(model, { kind: "beauty", width: 1200, height: 800, focus: f, clip: clipFor(f, 6), title: `特写：${f.name}` }));
      details.push(p);
    }
  } catch (e: any) { return `评论员渲染失败: ${e.message}`; }
  const metrics = analysis?.site;
  // 有登记房间时，评论员也看室内（分层平面、纵剖、剖切透视）
  let inner: string[] = [];
  try { if (analysis?.interior?.rooms?.length) inner = await interiorRenders(model, analysis.interior.rooms, focusBox, !!s.site, iterDir, "critic", s.name); } catch { /* 室内图失败不影响外观评论 */ }
  let rt;
  try { rt = getRuntime(CRITIC.agent); } catch (e: any) { return `评论员调用失败：${e.message}`; }
  const prompt = [
    `你是一位严格、直言不讳的建筑评论员，同时精通 Minecraft 建筑。下面是一个体素建筑的需求原文，以及它当前的渲染图。${s.maxIterations - s.iteration <= 1 ? "建造者只剩最后一次修改机会" : `建造者还有 ${s.maxIterations - s.iteration} 次修改机会（这是第 ${s.iteration} 轮评审）`}，你的意见要能直接照做。`,
    "", "【需求】", s.prompt, "",
    `请用${rt.readTool}查看这些图片：${imgs.filter(existsSync).join("、")}（前两张为东南、西北方向的成品透视，第三张为正/侧/顶正交 + 透视四视图，刻度为方块坐标，+x 东、+z 南）。`,
    details.length ? `特写图：${details.join("、")}（作品较大，整体图上细节太小；这几张是局部近景，细节与材质以它们为准）。` : "",
    inner.length ? `室内图：${inner.join("、")}（分层平面剖切，标了房间名；沿长轴的纵剖面；剖切透视）。室内也要评：分区是否合理、动线是否通、陈设能否看出房间用途、光线。` : "",
    build?.districts ? `\n【分区细节统计】${build.districts.map((d: any) => `${d.name}：${d.blocks} 块、${d.kinds} 种方块、细节形状占 ${Math.round(d.detail * 100)}%`).join("；")}。大作品容易每个区都只有体块：逐区看一眼，点名最单薄的那个区，并给它 2 条具体加细节的做法。` : "",
    analysis?.mech ? `\n【机械自动分析】${JSON.stringify(analysis.mech.physics === "aeronautics"
      ? { physics: "Create Aeronautics", mass: analysis.mech.mass, lift: analysis.mech.lift, levitite: analysis.mech.levitite, balloons: analysis.mech.balloons, propulsion: analysis.mech.propulsion, parts: analysis.mech.parts }
      : { mass: analysis.mech.mass, lift: analysis.mech.lift, hydro: analysis.mech.hydro, balance: analysis.mech.balance, vmaxKmh: analysis.mech.propulsion?.vmaxKmh, control: analysis.mech.control })}（1 格 = 1 m。数值问题已直接告诉建造者；你只评它看起来是否可信：气囊与吊舱的比例、推进器与尾翼的位置、动力从哪来、重物挂在哪）` : "",
    metrics ? `\n【地形融合自动指标】${JSON.stringify({ ...metrics, ops: undefined })}（cut/fill 为挖填方块数，trees.partial 为被切成半截的树）` : "",
    "", "只根据图像评价（不要看任何代码或其他文件）。输出：",
    "1. 做得好的 2–3 点（修改时要保住的）。",
    "2. 最影响观感的 5 个问题，按严重程度排序，每条说清楚位置（用四视图上的方块坐标或方位）、应改成什么样（尺寸用格数）。",
    "3. 需求里有哪些要求在图中看不到或不像。",
    "4. 附带一行粗略打分（1–10）：轮廓与比例、结构逻辑、细节与材质、" + (s.site ? "建筑与地形的融合、" : "地形与环境、") + "对需求的忠实度。",
    ...(s.site ? ["场地是给定的：不要评价或抱怨场地本身（坡度缓急、高差大小、位置、地貌是否有戏剧性）；只评价建筑如何利用并衔接这块地形——基础怎么落地、挖填与过渡是否自然、有无悬空、树木是否被切成半截、台阶/挡土墙/水边如何收口。"] : []),
    "简洁，总共不超过 400 字。",
  ].join("\n");
  const r = await startSession(rt, { role: "critic", prompt, cwd: iterDir, model: CRITIC.model, maxTurns: 8, timeoutMin: 6, readDirs: [dirname(iterDir)] }).done;
  const out = r.code === 0 && r.text ? r.text : `评论员调用失败（${rt.id}，退出码 ${r.code}）：${(r.error ?? r.stats.error ?? r.stderr).slice(-500)}`;
  writeFileSync(join(iterDir, "critique.md"), out);
  return out;
}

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
  description: "定稿：生成成品渲染图 final.jpg、可交互 viewer.html、蓝图（final.litematic / .schem / .nbt / .blueprint）与材料清单，并结束该 run。",
  inputSchema: {
    run_id: z.string(),
    summary: z.string().describe("一两句话说明最终结果与已知不足"),
    self_score: z.number().min(0).max(10).describe("对照需求的自评分 0-10"),
    yaw: z.number().optional().describe("final.jpg 的方位角（度），应对准建筑正面/最具辨识度的一侧；45=东南，-45=西南，135=东北，-135=西北。场地任务缺省取下坡一侧的斜 45°；载具（craft）总从船首一端拍，给的 yaw 落在船尾一侧会翻到船首一侧，第二张取对角的船尾视角"),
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
    // 取景：优先 finish 的 yaw，其次构件登记的正面朝向（note "front:dx,dz"），最后场地的下坡方向。两张成品图从正面的两个斜 45° 拍
    const notes: string[] = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).notes ?? [] : [];
    const fv = notes.find(n => n.startsWith("front:"))?.slice(6).split(",").map(Number);
    const front = fv ? (fv[0] > 0 ? "east" : fv[0] < 0 ? "west" : fv[1] > 0 ? "south" : "north") : downhill;
    let yaw0 = frontYaw ?? (front ? ({ north: 135, south: 45, east: 45, west: -45 } as Record<string, number>)[front] : undefined);
    let yaw1 = yaw0 === undefined ? -135 : front === "north" || front === "south" ? -yaw0 : 180 - yaw0;
    // 载具：成品图总从船首一端拍（从船尾看过去气囊、上层建筑会挡住船身）；第二张从对角的船尾一端，补上另一舷和尾部
    const craftFacing: string | undefined = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).analysis?.mech?.facing : undefined;
    if (craftFacing && ["north", "south", "east", "west"].includes(craftFacing)) [yaw0, yaw1] = craftYaws(craftFacing as Dir, frontYaw);
    const img = await render(model, { kind: "beauty", width: 1600, height: 1000, yaw: yaw0, focus, clip, title: `${s.name} — ${model.count} blocks` });
    writeFileSync(join(dir, "final.jpg"), img);
    const img2 = await render(model, { kind: "beauty", width: 1600, height: 1000, yaw: yaw1, focus, clip, title: `${s.name} (second view)` });
    writeFileSync(join(dir, "final-nw.jpg"), img2);
    content.push(image(img));
    // 定稿的四视图与平面图（评委看；与最后一轮构建一致）
    writeFileSync(join(dir, "final-sheet.jpg"), await render(model, { kind: "sheet", focus, clip: clipFor(focus, s.site ? 10 : undefined), title: `${s.name} — final` }));
    const rooms: RoomInfo[] | undefined = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).analysis?.interior?.rooms : undefined;
    // 室内：分层平面（final-plan.jpg）、纵剖面（final-section.jpg）、剖切透视（final-interior.jpg）
    if (rooms?.length) await interiorRenders(model, rooms, focus, !!s.site, dir, "final", s.name);
    // 大作品：特写区域（b.focal 标的，或自动挑的最密处 / 最高处）各出一张近景
    const focals: { name: string; min: number[]; max: number[] }[] = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).focals ?? [] : [];
    for (const [i, f] of focals.slice(0, 3).entries()) writeFileSync(join(dir, `final-detail-${i + 1}.jpg`), await render(model, { kind: "beauty", width: 1400, height: 900, yaw: yaw0, focus: f, clip: clipFor(f, 6), title: `${s.name} — 特写：${f.name}` }));
    // 场地任务再出一张全场地鸟瞰：看建筑在整座山里的位置与尺度
    if (s.site) {
      // 从下坡（视野开阔）一侧拍：建筑与身后的山体、脚下的谷地同框
      const yaw = ({ north: 160, south: -20, east: 70, west: -110 } as Record<string, number>)[downhill!] ?? 45;
      writeFileSync(join(dir, "final-site.jpg"), await render(model, { kind: "beauty", width: 1600, height: 1000, yaw, pitch: 30, title: `${s.name} — site overview` }));
    }
  } catch (e: any) { content.push(text(`成品渲染失败: ${e.message}`)); }
  writeViewer(model, join(dir, "viewer.html"), s.name);
  // 机械分析报告（声明了 craft 的作品）
  try { const mech = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).analysis?.mech : undefined; if (mech) writeFileSync(join(dir, "final-mech.json"), JSON.stringify(mech, null, 1)); } catch { /* 可选 */ }
  // 蓝图导出（Litematica / WorldEdit / Create / MineColonies）+ 材料清单
  let blueprints: { files: string[]; warnings: string[] } | undefined;
  const lastExport = join(dirname(s.lastModel), "export.json");
  if (existsSync(lastExport)) {
    try {
      copyFileSync(lastExport, join(dir, "final-export.json"));
      blueprints = writeAll(JSON.parse(readFileSync(lastExport, "utf8")), dir, "final", { name: s.name });
    } catch (e: any) { content.push(text(`蓝图导出失败: ${e.message}`)); }
  }
  s.finished = true; save(s);
  // Create Aeronautics：放出来之后玩家要自己上胶、组装（AI 做不了），写进蓝图说明
  let finalSummary = summary;
  try {
    const mech = existsSync(lastBuild) ? JSON.parse(readFileSync(lastBuild, "utf8")).analysis?.mech : undefined;
    if (mech?.physics === "aeronautics") finalSummary += `【组装】放好后给整艘船上胶（面或棱相接的部分都要粘上），再用物理组装器组装。核算：质量 ${mech.mass?.kpg} kpg，${mech.lift?.canFly ? "能离地" : "升力不足"}${mech.altitude?.equilibriumY ? `，平衡高度约 y${mech.altitude.equilibriumY}` : ""}。`;
  } catch { /* 可选 */ }
  writeFileSync(join(dir, "result.json"), JSON.stringify({ id: s.id, summary: finalSummary, self_score, iterations: s.iteration, failures: s.failures, history: s.history, blocks: model.count }, null, 1));
  content.unshift(text({ finished: true, final_image: join(dir, "final.jpg"), viewer: join(dir, "viewer.html"), blueprints: blueprints && { dir, ...blueprints }, iterations_used: s.iteration, history: s.history }));
  return { content };
});

await server.connect(new StdioServerTransport());
