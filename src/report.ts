// 生成自包含的基准报告 HTML：各版本得分、成品图、最新一轮的迭代过程、可交互 3D 查看器。
//   node dist/report.js [out.html]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pageBundle, payloadFor } from "./render/headless.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const runsDir = join(root, "bench", "runs");
const out = process.argv[2] ?? join(root, "bench", "report.html");

/** 各版本的主要改动（报告的版本历史表用） */
const NOTES: Record<string, string> = {
  "v0.1": "首版：DSL 核心 + 屋顶算法 + 地形/树 + 沙箱 + 自动检查 + three.js 四视图 + MCP 迭代循环",
  "v0.2": "屋顶凹曲面/檐口封边/山墙退进/鬼瓦；斗栱 corbels；坡度自适应地形材质；自然树形与 forest；柱长统计；按几何取景；质量清单",
  "v0.3": "地形薄壳（方块数 -75%）；iron_chain 改名；脚本全局工具函数；树冠宽扁化；fbm/smoothstep；需求可见性核对与配色指南；双评委",
  "v0.4": "按建筑本体取景；Better Grass 草坡渲染；柔化 AO 与阴影、提高太阳高度；场地构图指引",
  "v0.5": "修复：树被种到屋顶上/穿过建筑（只在地形上种树 + 净空检查）；屋顶 y 改为墙线高度（屋顶压在墙上、出檐自然下垂）；地形岩石/土斑按噪声成簇",
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const img = (p: string, cls = "") => (existsSync(p) ? `<img class="${cls}" loading="lazy" src="data:image/jpeg;base64,${readFileSync(p).toString("base64")}">` : "");
const readJson = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);

interface Run { dir: string; tag: string; summary: any; run: string | null }
const runs: Run[] = readdirSync(runsDir).sort().map(d => {
  const dir = join(runsDir, d), summary = readJson(join(dir, "summary.json"));
  const run = readdirSync(dir).find(x => x.startsWith("kiyomizu-")) ?? null;
  return { dir, tag: summary?.tag ?? d, summary, run: run ? join(dir, run) : null };
}).filter(r => r.summary?.judge && r.run);
if (!runs.length) throw new Error("bench/runs 下没有带评分的运行");
const latest = runs[runs.length - 1];

const KEYS: [string, string][] = [["roof", "屋顶形态"], ["kakezukuri", "懸造结构"], ["proportion", "比例构图"], ["terrain", "地形融合"], ["detail", "细节材质"]];
const pass = (j: any) => j.total >= 40 && KEYS.every(([k]) => j[k] >= 7);
const bar = (v: number) => `<div class="bar"><span style="width:${v * 10}%"></span><b>${v}</b></div>`;

const J = latest.summary.judge;
const iters = readdirSync(latest.run!).filter(d => /^iter-\d+$/.test(d)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
const model = readJson(join(latest.run!, "final-model.json"));
const payload = model ? JSON.stringify(payloadFor(model)).replace(/</g, "\\u003c") : "null";

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VoxelCraft · 清水寺舞台质量测试报告</title>
<style>
:root{--fg:#1d2733;--mut:#5b6b7b;--line:#dfe5ea;--acc:#b23a2a;--ok:#2f7d4f}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 -apple-system,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:var(--fg);background:#f6f8fa}
main{max-width:1180px;margin:0 auto;padding:28px 20px 60px}h1{font-size:26px;margin:0 0 4px}h2{font-size:20px;margin:36px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.sub{color:var(--mut)}.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin:12px 0}
.hero img{width:100%;border-radius:8px;display:block}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two img{width:100%;border-radius:8px}
.score{display:flex;gap:24px;align-items:center;flex-wrap:wrap}.big{font-size:44px;font-weight:700}.tag{display:inline-block;padding:2px 10px;border-radius:99px;font-size:13px;color:#fff}
.bar{position:relative;background:#eef1f4;border-radius:4px;height:20px;width:220px}.bar span{position:absolute;inset:0 auto 0 0;background:#c9a36a;border-radius:4px}.bar b{position:absolute;right:6px;top:0;font-size:12px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:top}th{color:var(--mut);font-weight:600;font-size:13px}
.thumb{width:260px;border-radius:6px}ul{margin:6px 0;padding-left:20px}#viewer{height:620px;border-radius:10px;overflow:hidden;position:relative;background:#cfe0ef}
#viewer .hud{position:absolute;left:10px;top:8px;background:#fffd;padding:4px 10px;border-radius:6px;font-size:13px;z-index:2}
details summary{cursor:pointer;color:var(--mut)}.iters{display:grid;grid-template-columns:1fr 1fr;gap:10px}.iters figure{margin:0}.iters img{width:100%;border-radius:6px}.iters figcaption{font-size:13px;color:var(--mut)}
@media(max-width:800px){.two,.iters{grid-template-columns:1fr}.thumb{width:100%}}
</style></head><body><main>
<h1>VoxelCraft · 清水寺舞台质量测试报告</h1>
<div class="sub">Claude Code 插件：AI 编写体素 DSL 脚本 → three.js 渲染多视图 → 看图迭代修正。生成时间 ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · 最新版本 <b>${esc(latest.tag)}</b></div>

<h2>最新结果（${esc(latest.tag)}）</h2>
<div class="card score">
  <div><div class="big">${J.total}<span style="font-size:20px;color:var(--mut)"> / 50</span></div>
  <span class="tag" style="background:${pass(J) ? "var(--ok)" : "var(--acc)"}">${pass(J) ? "达标" : "未达标"}（标准：≥40 且单项 ≥7）</span>
  <div class="sub" style="margin-top:6px">${J.n ?? 1} 位独立评委${J.each ? `：${J.each.join(" / ")}` : ""}</div></div>
  <div>${KEYS.map(([k, n]) => `<div style="display:flex;gap:10px;align-items:center;margin:3px 0"><span style="width:72px">${n}</span>${bar(J[k])}</div>`).join("")}</div>
</div>
<div class="hero card">${img(join(latest.run!, "final.jpg"))}</div>
<div class="two">${img(join(latest.run!, "final-nw.jpg"))}${img(join(latest.run!, iters[iters.length - 1] ?? "", "sheet.jpg"))}</div>
<div class="card"><b>评委总评：</b>${esc(J.one_line)}
<div class="two" style="margin-top:8px"><div><b>优点</b><ul>${(J.strengths ?? []).map((x: string) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<div><b>不足</b><ul>${(J.weaknesses ?? []).map((x: string) => `<li>${esc(x)}</li>`).join("")}</ul></div></div></div>
<div class="card"><b>Builder 自述</b>（自评 ${esc(latest.summary.self_score)}/10，${esc(latest.summary.iterations)} 轮迭代，${esc(latest.summary.session?.minutes)} 分钟，$${esc(latest.summary.session?.cost_usd?.toFixed?.(2))}）<br>${esc(latest.summary.builder_summary)}</div>

<h2>3D 查看器（可交互）</h2>
<div class="sub">拖拽旋转 · 滚轮缩放 · 右键平移 · 滑块做水平剖切，可以看柱网内部。${model ? `共 ${model.count.toLocaleString()} 个方块。` : ""}</div>
<div id="viewer" class="card" style="padding:0"><div class="hud">剖切 y <input class="cut" type="range" step="1"></div></div>

<h2>迭代过程（${esc(latest.tag)}，每轮 AI 看到的四视图）</h2>
<details open><summary>展开 / 收起 ${iters.length} 轮</summary><div class="iters">
${iters.map(d => { const b = readJson(join(latest.run!, d, "build.json")); const a = b?.analysis; return `<figure>${img(join(latest.run!, d, "sheet.jpg"))}<figcaption>${d}：${a ? `${a.blockCount.toLocaleString()} 方块 · 悬空 ${a.floating.blocks} · 未落地柱 ${a.pillars.ungrounded} · issues ${b.issues.length}` : ""}</figcaption></figure>`; }).join("")}
</div></details>

<h2>版本历史</h2>
<div class="card"><table><tr><th>版本</th><th>总分</th>${KEYS.map(([, n]) => `<th>${n}</th>`).join("")}<th>成品图</th><th>主要改进</th></tr>
${runs.map(r => { const j = r.summary.judge; return `<tr><td><b>${esc(r.tag)}</b></td><td><b>${j.total}</b></td>${KEYS.map(([k]) => `<td>${j[k]}</td>`).join("")}<td>${img(join(r.run!, "final.jpg"), "thumb")}</td><td>${esc(NOTES[r.tag] ?? "")}</td></tr>`; }).join("")}
</table></div>

<h2>方法</h2>
<div class="card"><ul>
<li><b>固定提示词</b>（bench/kiyomizu.prompt.md）：在陡坡上复刻清水寺本堂与舞台，要求入母屋屋顶、懸造柱网与贯、朱漆点缀、1 格 ≈ 0.5 m。</li>
<li><b>Builder</b>：全新的 <code>claude -p</code> 会话，只加载插件，与开发上下文隔离；最多 6 轮成功构建，由服务端强制执行预算、失败上限、停滞检测和墙钟限制。</li>
<li><b>评委</b>：两位全新会话只看成品图和最后一轮四视图，按 5 项 × 10 分打分（6 分 = 可辨认但业余，8 分 = 熟练建筑师），取平均。</li>
<li><b>渲染</b>：无头 Chromium + SwiftShader，three.js；原版 1.21.11 方块贴图（本地提取），顶点 AO + 阴影。</li>
</ul></div>
</main>
<script>${pageBundle()}</script>
<script>const P=${payload}; if(P) VC.viewer(P, document.getElementById("viewer"));</script>
</body></html>`;

writeFileSync(out, html);
console.log(`✓ ${out} ${(html.length / 1024 / 1024).toFixed(1)} MB`);
