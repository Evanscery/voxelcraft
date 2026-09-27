// 汇总一次基准运行：评委分数 + 自动指标 + 会话开销 → summary.json，并追加到 bench/HISTORY.md
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

const [out, tag] = process.argv.slice(2);
const root = join(out, "..", "..", "..");
const read = p => (existsSync(p) ? readFileSync(p, "utf8") : null);
const run = readdirSync(out).filter(d => d.startsWith("kiyomizu-")).map(d => join(out, d))[0];

let judge = null;
try {
  const j = JSON.parse(read(join(out, "judge.json")));
  const blocks = [...String(j.result).matchAll(/```json\s*([\s\S]*?)```/g)];
  judge = JSON.parse(blocks[blocks.length - 1][1]);
} catch { /* 没有评分 */ }

let session = {};
for (const line of (read(join(out, "transcript.jsonl")) ?? "").split("\n")) {
  if (!line.includes('"type":"result"')) continue;
  try { const r = JSON.parse(line); session = { turns: r.num_turns, cost_usd: r.total_cost_usd, minutes: +(r.duration_ms / 60000).toFixed(1), stop: r.subtype }; } catch {}
}

let result = null, auto = null;
if (run) {
  result = JSON.parse(read(join(run, "result.json")) ?? "null");
  // 只看成功的迭代（有 sheet.jpg 的目录），按迭代号排序
  const iters = readdirSync(run).filter(d => /^iter-\d+/.test(d) && existsSync(join(run, d, "sheet.jpg")))
    .sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  const last = iters.length ? JSON.parse(read(join(run, iters[iters.length - 1], "build.json")) ?? "null") : null;
  if (last) {
    const a = last.analysis;
    auto = { blocks: a.blockCount, building: a.building?.size, floating: a.floating.blocks, pillars: a.pillars.count, ungrounded: a.pillars.ungrounded, issues: last.issues.length, symmetry_x: a.symmetry.x };
  }
}
const summary = { tag, dir: relative(root, out), judge, auto, session, iterations: result?.iterations, failures: result?.failures, self_score: result?.self_score, builder_summary: result?.summary };
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));

const hist = join(root, "bench", "HISTORY.md");
if (!existsSync(hist)) writeFileSync(hist, "# 清水寺基准历史\n\n固定提示词：`bench/kiyomizu.prompt.md`；评分标准：`bench/rubric.md`（5 项 × 10 分）。\n");
const s = judge ? `${judge.total}/50（屋顶 ${judge.roof} · 懸造 ${judge.kakezukuri} · 比例 ${judge.proportion} · 地形 ${judge.terrain} · 细节 ${judge.detail}）` : "无评分";
const rel = p => relative(join(root, "bench"), p);
appendFileSync(hist, `
## ${basename(out)}

- **评分**：${s}
- **评委一句话**：${judge?.one_line ?? "-"}
- **主要问题**：${(judge?.weaknesses ?? []).slice(0, 4).join("；") || "-"}
- **自动指标**：${auto ? `方块 ${auto.blocks}，建筑 ${auto.building?.join("×")}，悬空 ${auto.floating}，柱 ${auto.pillars}（未落地 ${auto.ungrounded}），issues ${auto.issues}` : "-"}
- **过程**：迭代 ${result?.iterations ?? "-"}，脚本失败 ${result?.failures ?? "-"}，自评 ${result?.self_score ?? "-"}，${session.turns ?? "?"} 轮 / ${session.minutes ?? "?"} 分钟 / $${session.cost_usd?.toFixed?.(2) ?? "?"}
- **builder 自述**：${result?.summary ?? "-"}
${run && existsSync(join(run, "final.jpg")) ? `\n![final](${rel(join(run, "final.jpg"))})\n` : ""}`);
console.log(JSON.stringify(summary, null, 1));
