// 汇总一次基准运行：评委的定性评价（优点 / 问题）为主，分数（中位数）仅作参考 + 自动指标 + 地形融合指标 + 会话开销 → summary.json，并追加到 bench/HISTORY.md
//   node scripts/bench-report.mjs <运行目录> <标签> [任务 id]（缺省为旧版平地清水寺）
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

const [out, tag, taskId = "t3-kiyomizu-flat"] = process.argv.slice(2);
const root = join(out, "..", "..", "..");
const read = p => (existsSync(p) ? readFileSync(p, "utf8") : null);
const task = JSON.parse(read(join(root, "bench", "tasks", taskId, "task.json")));
const run = readdirSync(out).filter(d => d.startsWith(`${task.name}-`)).map(d => join(out, d))[0];

// 各评委的 JSON；每项取中位数（3 位评委时抗离群），strengths/weaknesses 取总分居中的那位
const judges = [];
for (const f of ["judge.json", ...Array.from({ length: 9 }, (_, i) => `judge-${i + 1}.json`)]) {
  try {
    const j = JSON.parse(read(join(out, f)));
    const blocks = [...String(j.result).matchAll(/```json\s*([\s\S]*?)```/g)];
    judges.push(JSON.parse(blocks[blocks.length - 1][1]));
  } catch { /* 该评委没有有效评分 */ }
}
const KEYS = [...Object.keys(task.keys), "total"];
const median = xs => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
let judge = null;
if (judges.length) {
  const byTotal = [...judges].sort((a, b) => a.total - b.total), mid = byTotal[Math.floor((byTotal.length - 1) / 2)];
  // 定性评价合并所有评委（去重），居中那位排在前面
  const uniq = xs => [...new Set(xs.filter(Boolean))];
  const strengths = uniq([...(mid.strengths ?? []), ...judges.flatMap(j => j.strengths ?? [])]);
  const weaknesses = uniq([...(mid.weaknesses ?? []), ...judges.flatMap(j => j.weaknesses ?? [])]);
  judge = { ...mid, strengths, weaknesses, one_lines: judges.map(j => j.one_line).filter(Boolean), ...Object.fromEntries(KEYS.map(k => [k, +median(judges.map(j => +j[k] || 0)).toFixed(1)])), n: judges.length, each: judges.map(j => j.total) };
}

let session = {};
for (const line of (read(join(out, "transcript.jsonl")) ?? "").split("\n")) {
  if (!line.includes('"type":"result"')) continue;
  try { const r = JSON.parse(line); session = { turns: r.num_turns, cost_usd: r.total_cost_usd, minutes: +(r.duration_ms / 60000).toFixed(1), stop: r.subtype }; } catch {}
}
// builder 调用各工具的次数（看是否用了 critique / materials 等）
const tools = {};
for (const line of (read(join(out, "transcript.jsonl")) ?? "").split("\n")) {
  for (const m of line.matchAll(/"name":"mcp__[^"]*?__(voxel_\w+)"/g)) tools[m[1]] = (tools[m[1]] ?? 0) + 1;
}

let result = null, auto = null, site = null;
if (run) {
  result = JSON.parse(read(join(run, "result.json")) ?? "null");
  const iters = readdirSync(run).filter(d => /^iter-\d+$/.test(d) && existsSync(join(run, d, "sheet.jpg")))
    .sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  const last = iters.length ? JSON.parse(read(join(run, iters[iters.length - 1], "build.json")) ?? "null") : null;
  if (last) {
    const a = last.analysis;
    auto = { blocks: a.blockCount, building: a.building?.size, floating: a.floating.blocks, pillars: a.pillars.count, ungrounded: a.pillars.ungrounded, issues: last.issues.length, symmetry_x: a.symmetry.x, fluids: a.fluids ? { built: a.fluids.built, leaks: a.fluids.leaks, breaches: a.fluids.breaches } : undefined };
    if (a.site) { site = { ...a.site }; delete site.ops; }
  }
}
const summary = { task: taskId, title: task.title, tag, dir: relative(root, out), judge, auto, site, tools, session, iterations: result?.iterations, failures: result?.failures, self_score: result?.self_score, builder_summary: result?.summary };
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));

const hist = join(root, "bench", "HISTORY.md");
if (!existsSync(hist)) writeFileSync(hist, "# 基准历史\n");
const s = judge ? `${judge.total}/50${judge.n > 1 ? `（${judge.n} 位评委：${judge.each.join(" / ")}，取中位数）` : ""}（${Object.entries(task.keys).map(([k, label]) => `${label} ${judge[k]}`).join(" · ")}）` : "无评分";
const rel = p => relative(join(root, "bench"), p);
const siteLine = site ? `\n- **地形融合指标**：挖 ${site.cut} / 填 ${site.fill}（每占地 ${site.earthworkPerFootprint}），改动 ${site.changedPct}% 场地，树 ${site.trees.original} 丛中整棵清除 ${site.trees.removedWhole}、半截 ${site.trees.partial}` : "";
if (!readFileSync(hist, "utf8").includes(`## ${basename(out)}\n`)) appendFileSync(hist, `
## ${basename(out)}

- **任务**：${task.title}
- **评委总评**：${judge?.one_lines?.join(" / ") || "-"}
- **优点**：${(judge?.strengths ?? []).slice(0, 4).join("；") || "-"}
- **主要问题**：${(judge?.weaknesses ?? []).slice(0, 5).join("；") || "-"}
- **参考分**：${s}
- **自动指标**：${auto ? `方块 ${auto.blocks}，建筑 ${auto.building?.join("×")}，悬空 ${auto.floating}，柱 ${auto.pillars}（未落地 ${auto.ungrounded}），issues ${auto.issues}${auto.fluids ? `，液体 ${auto.fluids.built} 格（漏点 ${auto.fluids.leaks}、挖穿岸 ${auto.fluids.breaches}）` : ""}` : "-"}${siteLine}
- **过程**：迭代 ${result?.iterations ?? "-"}，脚本失败 ${result?.failures ?? "-"}，自评 ${result?.self_score ?? "-"}，${session.turns ?? "?"} 轮 / ${session.minutes ?? "?"} 分钟 / $${session.cost_usd?.toFixed?.(2) ?? "?"}；工具 ${Object.entries(tools).map(([k, v]) => `${k.replace("voxel_", "")}×${v}`).join(" ") || "-"}
- **builder 自述**：${result?.summary ?? "-"}
${run && existsSync(join(run, "final.jpg")) ? `\n![final](${rel(join(run, "final.jpg"))})\n` : ""}`);
// 只打印一行（完整数据在 summary.json），避免把大段 JSON 回传给调用方
console.log(`SCORE ${taskId} ${tag} total=${judge?.total ?? "-"} ${Object.keys(task.keys).map(k => `${k}=${judge?.[k] ?? "-"}`).join(" ")} judges=${judge?.each?.join("/") ?? "-"} iter=${result?.iterations ?? "-"} cost=$${session.cost_usd?.toFixed?.(2) ?? "?"} min=${session.minutes ?? "?"} dir=${relative(root, out)}`);
