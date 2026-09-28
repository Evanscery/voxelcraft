// 开发用命令行：
//   node dist/cli.js build <script.js> <outDir>          执行脚本 → model.json + build.json
//   node dist/cli.js render <model.json> <out.jpg> [sheet|beauty|single] [view]
//   node dist/cli.js textures                            下载原版贴图
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { runScript } from "./runner/sandbox.js";
import { closeBrowser, focusFor, render } from "./render/headless.js";
import { fetchVanillaTextures } from "./textures/fetch-vanilla.js";

const [cmd, a, b, kind = "sheet", view] = process.argv.slice(2);
if (cmd === "build") {
  mkdirSync(b, { recursive: true });
  const r = await runScript(a, b);
  console.log(JSON.stringify(r.ok ? { fatal: r.report.fatal, issues: r.report.issues, analysis: r.report.analysis } : r, null, 1));
} else if (cmd === "render") {
  const t = Date.now();
  const yaw = process.env.YAW ? Number(process.env.YAW) : undefined, pitch = process.env.PITCH ? Number(process.env.PITCH) : undefined;
  const focus = process.env.FOCUS ? (([x0, y0, z0, x1, y1, z1]) => ({ min: [x0, y0, z0], max: [x1, y1, z1], margin: 0 }))(process.env.FOCUS.split(",").map(Number)) : focusFor(a);
  const img = await render(JSON.parse(readFileSync(a, "utf8")), { kind: kind as any, views: view ? [view as any] : undefined, title: a, focus, yaw, pitch });
  writeFileSync(b, img);
  console.log(`✓ ${b} ${(img.length / 1024).toFixed(0)}KB ${Date.now() - t}ms`);
  await closeBrowser();
} else if (cmd === "materials") {
  // 重建材质目录缓存，并生成给 AI 读的 skills/voxel-build/materials.md
  const { buildCatalog, catalogMarkdown, catalogPath } = await import("./core/catalog.js");
  const c = buildCatalog();
  writeFileSync(catalogPath(), JSON.stringify(c));
  writeFileSync(a ?? "skills/voxel-build/materials.md", catalogMarkdown(c) + "\n");
  console.log(`✓ ${c.entries.length} blocks → ${a ?? "skills/voxel-build/materials.md"}`);
} else if (cmd === "textures") {
  console.log(await fetchVanillaTextures());
} else {
  console.log("usage: cli.js build|render|textures ...");
}
