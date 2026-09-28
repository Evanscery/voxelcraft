// 生成自包含的基准报告 HTML：按任务分节（成品图、场地鸟瞰、挖填热力图、融合指标、三位评委、迭代过程、3D 查看器），
// 以及各任务的版本得分曲线。  node dist/report.js [out.html]
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { pageBundle, payloadFor } from "./render/headless.js";
import { runScript } from "./runner/sandbox.js";
import { loadSite, type SiteData } from "./site/site.js";
import { VoxelWorld, type ModelData } from "./core/world.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const runsDir = join(root, "bench", "runs");
const out = process.argv[2] ?? join(root, "bench", "report.html");

/** 各版本的主要改动（版本历史表用） */
const NOTES: Record<string, string> = {
  "v0.1": "首版：DSL 核心 + 屋顶算法 + 地形/树 + 沙箱 + 自动检查 + three.js 四视图 + MCP 迭代循环",
  "v0.2": "屋顶凹曲面/檐口封边/山墙退进/鬼瓦；斗栱 corbels；坡度自适应地形材质；自然树形与 forest；柱长统计；按几何取景；质量清单",
  "v0.3": "地形薄壳（方块数 -75%）；脚本全局工具函数；树冠宽扁化；fbm/smoothstep；需求可见性核对与配色指南；双评委",
  "v0.4": "按建筑本体取景；Better Grass 草坡渲染；柔化 AO 与阴影、提高太阳高度；场地构图指引",
  "v0.5": "树只种在地形上 + 净空检查；屋顶 y 改为墙线高度；地形岩石/土斑按噪声成簇",
  "v0.6": "1.21.1 全量方块 + 原版模型渲染器 + 材质检索/色板；举折屋顶（六屋段三区）+ 椽子/破风/翼角；拱桥/崖壁/栏杆/础石/斗栱/地板纹样/地被；真实山地场地管线（服务端生成世界 → Anvil 读取 → 场地预载 + 平整/挖填/清树/挡土墙 + 融合指标）；独立评论员 voxel_critique；基准 v2（三任务、三评委中位数）",
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const imgData = (buf: Buffer, mime = "image/jpeg", cls = "") => `<img class="${cls}" loading="lazy" src="data:${mime};base64,${buf.toString("base64")}">`;
const img = (p: string, cls = "") => (existsSync(p) ? imgData(readFileSync(p), "image/jpeg", cls) : "");
const readJson = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);

interface Task { id: string; name: string; title: string; site?: string; keys: Record<string, string> }
const tasks: Task[] = readdirSync(join(root, "bench", "tasks")).sort().map(id => ({ id, ...readJson(join(root, "bench", "tasks", id, "task.json")) }));
const taskById = new Map(tasks.map(t => [t.id, t]));

interface Run { dir: string; tag: string; task: Task; summary: any; run: string }
const runs: Run[] = readdirSync(runsDir).sort().flatMap(d => {
  const dir = join(runsDir, d), summary = readJson(join(dir, "summary.json"));
  if (!summary?.judge) return [];
  const task = taskById.get(summary.task ?? "t3-kiyomizu-flat")!;
  const run = readdirSync(dir).find(x => x.startsWith(`${task.name}-`) && existsSync(join(dir, x, "final.jpg")));
  return run ? [{ dir, tag: summary.tag ?? d, task, summary, run: join(dir, run) }] : [];
});
if (!runs.length) throw new Error("bench/runs 下没有带评分的运行");

const latestOf = (t: Task) => runs.filter(r => r.task.id === t.id).at(-1);
const T1 = latestOf(taskById.get("t1-kiyomizu-site")!), T2 = latestOf(taskById.get("t2-pagoda-site")!);
const verdict = (() => {
  if (!T1) return null;
  const j1 = T1.summary.judge, ok1 = j1.total >= 38 && j1.integration >= 7;
  const ok2 = T2 ? T2.summary.judge.total >= j1.total - 4 : false;
  return { ok: ok1 && ok2, ok1, ok2, t1: j1.total, t2: T2?.summary.judge.total };
})();

const bar = (v: number) => `<div class="bar"><span style="width:${v * 10}%"></span><b>${v}</b></div>`;

// ---------------------------------------------------------------- 挖填热力图
const siteCache = new Map<string, SiteData>();
const siteOf = (name: string) => {
  if (!siteCache.has(name)) siteCache.set(name, loadSite(join(root, "bench", "sites", `${name}.site.json.gz`)));
  return siteCache.get(name)!;
};
async function gridFor(r: Run): Promise<{ W: number; D: number; delta: Int8Array; foot: Uint8Array } | null> {
  if (!r.task.site) return null;
  const iters = readdirSync(r.run).filter(d => /^iter-\d+$/.test(d)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  const last = iters.at(-1);
  if (!last) return null;
  let g = readJson(join(r.run, last, "build.json"))?.analysis?.siteGrid;
  if (!g) {
    // 旧运行没有存网格：用最后一轮脚本重新执行一次得到
    const tmp = mkdtempSync(join(tmpdir(), "vc-report-"));
    const res = await runScript(join(r.run, last, "script.js"), tmp, { site: join(root, "bench", "sites", `${r.task.site}.site.json.gz`) });
    g = res.ok ? res.report.analysis.siteGrid : null;
  }
  if (!g) return null;
  return { W: g.W, D: g.D, delta: new Int8Array(Buffer.from(g.delta, "base64").buffer.slice(0)), foot: new Uint8Array(Buffer.from(g.foot, "base64")) };
}
function heatmap(site: SiteData, g: { W: number; D: number; delta: Int8Array; foot: Uint8Array }): Buffer {
  const S = 4, { W, D } = g, png = new PNG({ width: W * S, height: D * S });
  const G = (x: number, z: number) => site.ground[Math.max(0, Math.min(D - 1, z)) * W + Math.max(0, Math.min(W - 1, x))];
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const i = z * W + x, d = g.delta[i];
    const shade = Math.max(0.55, Math.min(1.25, 1 + ((G(x - 1, z) - G(x + 1, z)) + (G(x, z - 1) - G(x, z + 1))) * 0.07));
    let c = site.water[i] > -999 ? [150, 175, 210] : [200 * shade, 200 * shade, 195 * shade];
    if (d < 0) { const k = Math.min(1, -d / 6); c = [c[0] * (1 - k) + 215 * k, c[1] * (1 - k) + 45 * k, c[2] * (1 - k) + 40 * k]; }
    if (d > 0) { const k = Math.min(1, d / 6); c = [c[0] * (1 - k) + 40 * k, c[1] * (1 - k) + 90 * k, c[2] * (1 - k) + 215 * k]; }
    const edge = g.foot[i] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !g.foot[(z + b) * W + x + a]);
    if (g.foot[i]) c = c.map(v => v * 0.75 + 60 * 0.25);
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const o = ((z * S + py) * W * S + x * S + px) * 4, border = edge && (px === 0 || py === 0 || px === S - 1 || py === S - 1);
      const cc = border ? [30, 30, 30] : c;
      png.data[o] = cc[0]; png.data[o + 1] = cc[1]; png.data[o + 2] = cc[2]; png.data[o + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

// ---------------------------------------------------------------- 得分曲线（SVG）
function curve(t: Task): string {
  const rs = runs.filter(r => r.task.id === t.id);
  if (rs.length < 1) return "";
  const W = 520, H = 180, pad = 32, n = rs.length;
  const X = (i: number) => pad + (n === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (n - 1)), Y = (v: number) => H - pad - ((v - 20) / 30) * (H - 2 * pad);
  const pts = rs.map((r, i) => `${X(i)},${Y(r.summary.judge.total)}`).join(" ");
  const grid = [20, 30, 40, 50].map(v => `<line x1="${pad}" x2="${W - pad}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7eb"/><text x="4" y="${Y(v) + 4}" font-size="11" fill="#789">${v}</text>`).join("");
  const target = t.id === "t1-kiyomizu-site" ? `<line x1="${pad}" x2="${W - pad}" y1="${Y(38)}" y2="${Y(38)}" stroke="#2f7d4f" stroke-dasharray="5 4"/><text x="${W - pad - 40}" y="${Y(38) - 4}" font-size="11" fill="#2f7d4f">目标 38</text>` : "";
  const dots = rs.map((r, i) => `<circle cx="${X(i)}" cy="${Y(r.summary.judge.total)}" r="4" fill="#b23a2a"/><text x="${X(i)}" y="${H - 10}" font-size="11" text-anchor="middle" fill="#456">${esc(r.tag)}</text><text x="${X(i)}" y="${Y(r.summary.judge.total) - 8}" font-size="11" text-anchor="middle">${r.summary.judge.total}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px">${grid}${target}<polyline points="${pts}" fill="none" stroke="#b23a2a" stroke-width="2"/>${dots}</svg>`;
}

// ---------------------------------------------------------------- 3D 查看器数据（可切换：含场地 / 仅建筑）
const viewers: { id: string; full: string; building: string | null }[] = [];
function viewerData(r: Run): string {
  const model: ModelData | null = readJson(join(r.run, "final-model.json"));
  if (!model) return "";
  const id = `v${viewers.length}`;
  let building: string | null = null;
  if (r.task.site) {
    const orig = VoxelWorld.fromModel(siteOf(r.task.site).model), w = VoxelWorld.fromModel(model), bw = new VoxelWorld();
    for (const [k, pid] of w.blocks) { const o = orig.blocks.get(k); if (o === undefined || orig.palette[o] !== w.palette[pid]) { const st = w.palette[pid]; const z = (k % 4096) - 2048, y = (Math.floor(k / 4096) % 4096) - 2048, x = Math.floor(k / 4096 / 4096) - 2048; bw.set(x, y, z, st); } }
    building = JSON.stringify(payloadFor(bw.toModel())).replace(/</g, "\\u003c");
  }
  viewers.push({ id, full: JSON.stringify(payloadFor(model)).replace(/</g, "\\u003c"), building });
  return `<div class="sub">拖拽旋转 · 滚轮缩放 · 右键平移 · 滑块水平剖切。共 ${model.count.toLocaleString()} 个方块。${building ? ` <button onclick="show('${id}','full')">含场地</button> <button onclick="show('${id}','building')">只看改动（建筑 + 土方）</button>` : ""}</div>
<div id="${id}" class="viewer card" style="padding:0"><div class="hud">剖切 y <input class="cut" type="range" step="1"></div></div>`;
}

// ---------------------------------------------------------------- 任务分节
async function section(t: Task): Promise<string> {
  const rs = runs.filter(r => r.task.id === t.id);
  if (!rs.length) return "";
  const r = rs.at(-1)!, J = r.summary.judge, keys = Object.entries(t.keys);
  const iters = readdirSync(r.run).filter(d => /^iter-\d+$/.test(d)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  const judges = [1, 2, 3].map(k => { try { const j = readJson(join(r.dir, `judge-${k}.json`)); const bl = [...String(j.result).matchAll(/```json\s*([\s\S]*?)```/g)]; return JSON.parse(bl.at(-1)![1]); } catch { return null; } }).filter(Boolean);
  const site = r.summary.site;
  let heat = "";
  if (t.site) {
    const g = await gridFor(r);
    if (g) heat = `<div class="card"><b>挖填热力图</b>（红 = 挖方，蓝 = 填方，颜色越深改动越大，≥6 格饱和；深框 = 建筑占地；底图为原地形山体阴影，浅蓝为水体）<div style="margin-top:8px">${imgData(heatmap(siteOf(t.site), g), "image/png", "heat")}</div></div>`;
  }
  const crit = iters.map(d => existsSync(join(r.run, d, "critique.md")) ? `<details><summary>${d} 独立评论员意见</summary><pre>${esc(readFileSync(join(r.run, d, "critique.md"), "utf8"))}</pre></details>` : "").join("");
  return `
<h2 id="${t.id}">${esc(t.title)}</h2>
<div class="sub">最新：${esc(r.tag)} · 任务提示词见 bench/tasks/${t.id}/prompt.md</div>
<div class="card score">
  <div><div class="big">${J.total}<span style="font-size:20px;color:var(--mut)"> / 50</span></div>
  <div class="sub">${J.n ?? 1} 位独立评委${J.each ? `：${J.each.join(" / ")}（取中位数）` : ""}</div></div>
  <div>${keys.map(([k, n]) => `<div style="display:flex;gap:10px;align-items:center;margin:3px 0"><span style="width:72px">${esc(n)}</span>${bar(J[k])}</div>`).join("")}</div>
  <div style="flex:1;min-width:280px">${curve(t)}</div>
</div>
<div class="hero card">${img(join(r.run, "final.jpg"))}</div>
<div class="two">${img(join(r.run, "final-nw.jpg"))}${img(join(r.run, iters.at(-1) ?? "", "sheet.jpg"))}</div>
${existsSync(join(r.run, "final-site.jpg")) ? `<div class="card"><b>整块场地鸟瞰</b>${img(join(r.run, "final-site.jpg"))}</div>` : ""}
${existsSync(join(r.run, "site-brief.jpg")) ? `<details class="card"><summary>AI 在 voxel_start 时收到的场地简报图</summary>${img(join(r.run, "site-brief.jpg"))}</details>` : ""}
${site ? `<div class="card"><b>地形融合指标</b><table><tr><th>挖方</th><th>填方</th><th>最大挖深 / 填高</th><th>地面改动</th><th>建筑占地</th><th>(挖+填)/占地</th><th>原有树木</th><th>整棵清除</th><th>半截树</th></tr>
<tr><td>${site.cut}</td><td>${site.fill}</td><td>${site.maxCut} / ${site.maxFill}</td><td>${site.changedColumns} 列（${site.changedPct}%）</td><td>${site.footprint} 列</td><td>${site.earthworkPerFootprint}</td><td>${site.trees.original}</td><td>${site.trees.removedWhole}</td><td><b style="color:${site.trees.partial ? "var(--acc)" : "var(--ok)"}">${site.trees.partial}</b></td></tr></table></div>` : ""}
${heat}
<div class="card"><b>三位评委</b><table><tr><th>评委</th><th>总分</th>${keys.map(([, n]) => `<th>${esc(n)}</th>`).join("")}<th>一句话</th></tr>
${judges.map((j: any, i) => `<tr><td>${i + 1}</td><td><b>${j.total}</b></td>${keys.map(([k]) => `<td>${j[k]}</td>`).join("")}<td>${esc(j.one_line)}</td></tr>`).join("")}</table>
<div class="two" style="margin-top:8px"><div><b>优点</b>（中位评委）<ul>${(J.strengths ?? []).map((x: string) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<div><b>不足</b><ul>${(J.weaknesses ?? []).map((x: string) => `<li>${esc(x)}</li>`).join("")}</ul></div></div></div>
<div class="card"><b>Builder 自述</b>（自评 ${esc(r.summary.self_score)}/10，${esc(r.summary.iterations)} 轮迭代，${esc(r.summary.session?.minutes)} 分钟，$${esc(r.summary.session?.cost_usd?.toFixed?.(2))}；工具调用 ${esc(Object.entries(r.summary.tools ?? {}).map(([k, v]) => `${k}×${v}`).join(" "))}）<br>${esc(r.summary.builder_summary)}</div>
<h3>3D 查看器</h3>${viewerData(r)}
<h3>迭代过程（每轮 AI 看到的四视图）</h3>
<details><summary>展开 ${iters.length} 轮</summary><div class="iters">
${iters.map(d => { const b = readJson(join(r.run, d, "build.json")); const a = b?.analysis; return `<figure>${img(join(r.run, d, "sheet.jpg"))}<figcaption>${d}：${a ? `${a.blockCount.toLocaleString()} 方块 · 悬空 ${a.floating.blocks} · 未落地柱 ${a.pillars.ungrounded} · issues ${b.issues.length}${a.site ? ` · 挖 ${a.site.cut} 填 ${a.site.fill} 半截树 ${a.site.trees.partial}` : ""}` : ""}</figcaption></figure>`; }).join("")}
</div></details>${crit}
<details class="card"><summary>版本历史（${rs.length} 次运行）</summary><table><tr><th>版本</th><th>总分</th>${keys.map(([, n]) => `<th>${esc(n)}</th>`).join("")}<th>成品图</th></tr>
${rs.map(x => { const j = x.summary.judge; return `<tr><td><b>${esc(x.tag)}</b></td><td><b>${j.total}</b></td>${keys.map(([k]) => `<td>${j[k] ?? "-"}</td>`).join("")}<td>${img(join(x.run, "final.jpg"), "thumb")}</td></tr>`; }).join("")}
</table></details>`;
}

const order = ["t1-kiyomizu-site", "t2-pagoda-site", "t3-kiyomizu-flat"];
const sections: string[] = [];
for (const id of order) if (taskById.has(id)) sections.push(await section(taskById.get(id)!));

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VoxelCraft · MVP 验收报告</title>
<style>
:root{--fg:#1d2733;--mut:#5b6b7b;--line:#dfe5ea;--acc:#b23a2a;--ok:#2f7d4f}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 -apple-system,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:var(--fg);background:#f6f8fa}
main{max-width:1180px;margin:0 auto;padding:28px 20px 60px}h1{font-size:26px;margin:0 0 4px}h2{font-size:21px;margin:44px 0 12px;padding-bottom:6px;border-bottom:2px solid var(--line)}h3{font-size:16px;margin:22px 0 8px}
.sub{color:var(--mut)}.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin:12px 0}
.hero img,.card>img,.card img.heat{max-width:100%;border-radius:8px;display:block}.card img{max-width:100%}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two img{width:100%;border-radius:8px}
.score{display:flex;gap:24px;align-items:center;flex-wrap:wrap}.big{font-size:44px;font-weight:700}.tag{display:inline-block;padding:2px 10px;border-radius:99px;font-size:13px;color:#fff}
.bar{position:relative;background:#eef1f4;border-radius:4px;height:20px;width:200px}.bar span{position:absolute;inset:0 auto 0 0;background:#c9a36a;border-radius:4px}.bar b{position:absolute;right:6px;top:0;font-size:12px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:top}th{color:var(--mut);font-weight:600;font-size:13px}
.thumb{width:240px;border-radius:6px}ul{margin:6px 0;padding-left:20px}.viewer{height:600px;border-radius:10px;overflow:hidden;position:relative;background:#cfe0ef}
.viewer .hud{position:absolute;left:10px;top:8px;background:#fffd;padding:4px 10px;border-radius:6px;font-size:13px;z-index:2}
details summary{cursor:pointer;color:var(--mut)}.iters{display:grid;grid-template-columns:1fr 1fr;gap:10px}.iters figure{margin:0}.iters img{width:100%;border-radius:6px}.iters figcaption{font-size:13px;color:var(--mut)}
pre{white-space:pre-wrap;background:#f3f5f7;padding:10px;border-radius:6px;font-size:13px}button{font:inherit;padding:2px 10px;border-radius:6px;border:1px solid var(--line);background:#fff;cursor:pointer}
@media(max-width:800px){.two,.iters{grid-template-columns:1fr}.thumb{width:100%}}
</style></head><body><main>
<h1>VoxelCraft · MVP 验收报告</h1>
<div class="sub">Claude Code 插件：AI 编写体素 DSL 脚本 → three.js 渲染多视图 → 看图迭代修正；基准 v2 要求把建筑融入从 Minecraft 1.21.1 世界截取的真实山地。生成时间 ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC</div>

<h2>验收结论</h2>
<div class="card">
${verdict ? `<span class="tag" style="background:${verdict.ok ? "var(--ok)" : "var(--acc)"}">${verdict.ok ? "达标" : "未达标"}</span>
<ul>
<li>T1 清水寺 @ mountain-1：中位数 <b>${verdict.t1}</b>/50，地形融合 <b>${T1!.summary.judge.integration}</b>（标准：≥38 且地形融合 ≥7）→ ${verdict.ok1 ? "✅" : "❌"}</li>
<li>T2 三重塔与参道 @ mountain-1（泛化）：<b>${verdict.t2 ?? "-"}</b>/50（标准：≥ T1 − 4 = ${verdict.t1 - 4}）→ ${verdict.ok2 ? "✅" : "❌"}</li>
</ul>` : "尚无 T1 结果"}
<table><tr><th>任务</th><th>最新版本</th><th>总分（中位数）</th><th>各评委</th></tr>
${tasks.map(t => { const r = latestOf(t); return r ? `<tr><td><a href="#${t.id}">${esc(t.title)}</a></td><td>${esc(r.tag)}</td><td><b>${r.summary.judge.total}</b></td><td>${esc((r.summary.judge.each ?? []).join(" / "))}</td></tr>` : ""; }).join("")}</table>
</div>

${sections.join("\n")}

<h2>方法</h2>
<div class="card"><ul>
<li><b>场地</b>：用原版 Minecraft 1.21.1 服务端（便携 JRE，免 sudo）按固定种子生成世界，定位樱花林群系、强制加载区块后存档；自写 Anvil 读取器（区块 NBT、调色板位压缩），裁出 128×128 山地（北侧河谷、南侧樱花林山顶），保存为 <code>bench/sites/mountain-1.site.json.gz</code>。数据格式与未来 mod 扫描出的地形同构。</li>
<li><b>Builder</b>：全新的 <code>claude -p</code> 会话，只加载插件，与开发上下文隔离；<code>voxel_start({site})</code> 预载场地并返回场地摘要和高程图；最多 6 轮成功构建，由服务端强制执行预算、失败上限、停滞检测和墙钟限制；可调用独立评论员 <code>voxel_critique</code>，每轮一次。</li>
<li><b>评委</b>：三位全新会话，只看成品图（东南、西北、整块场地鸟瞰）和最后一轮四视图，另附地形融合自动指标，按任务评分表 5 项 × 10 分打分，取中位数（6 分 = 可辨认但业余，8 分 = 熟练建筑师）。</li>
<li><b>融合指标</b>：与原场地逐列比较地面高度，得出挖方、填方和改动面积；原木按连通性分割为单棵树，树叶用多源 BFS 归属到最近的树干，统计整棵清除和被切成半截的树。</li>
<li><b>渲染</b>：无头 Chromium + SwiftShader，three.js；原版 1.21.1 方块状态与模型（variants、multipart、旋转、uvlock、染色），方块实体近似，顶点 AO + 阴影 + Better Grass。</li>
</ul></div>
</main>
<script>${pageBundle()}</script>
<script>
const DATA = {${viewers.map(v => `${v.id}:{full:${v.full},building:${v.building ?? "null"}}`).join(",")}};
function show(id, which){ const el=document.getElementById(id); el.querySelectorAll("canvas").forEach(c=>c.remove()); VC.viewer(DATA[id][which]||DATA[id].full, el); }
for (const id in DATA) show(id, "full");
</script>
</body></html>`;

writeFileSync(out, html);
console.log(`✓ ${out} ${(html.length / 1024 / 1024).toFixed(1)} MB`);
