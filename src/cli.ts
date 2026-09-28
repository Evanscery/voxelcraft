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
  const r = await runScript(a, b, { site: process.env.SITE });
  console.log(JSON.stringify(r.ok ? { fatal: r.report.fatal, issues: r.report.issues, analysis: r.report.analysis } : r, null, 1));
} else if (cmd === "render") {
  const t = Date.now();
  const yaw = process.env.YAW ? Number(process.env.YAW) : undefined, pitch = process.env.PITCH ? Number(process.env.PITCH) : undefined;
  const focus = process.env.FOCUS ? (([x0, y0, z0, x1, y1, z1]) => ({ min: [x0, y0, z0], max: [x1, y1, z1], margin: 0 }))(process.env.FOCUS.split(",").map(Number)) : focusFor(a);
  const clip = process.env.CLIP ? (([x0, y0, z0, x1, y1, z1]) => ({ min: [x0, y0, z0], max: [x1, y1, z1] }))(process.env.CLIP.split(",").map(Number)) : undefined;
  const img = await render(JSON.parse(readFileSync(a, "utf8")), { kind: kind as any, views: view ? [view as any] : undefined, title: a, focus, yaw, pitch, clip });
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
} else if (cmd === "site") {
  // node dist/cli.js site <worldDir> <x0,z0,x1,z1> <out.site.json.gz> [name]
  const { extractSite, saveSite, siteSummary } = await import("./site/site.js");
  const [x0, z0, x1, z1] = b.split(",").map(Number);
  const out = kind, name = view ?? "site";
  let gen: any = {};
  try { gen = JSON.parse(readFileSync(`${a}/site-gen.json`, "utf8")); } catch { /* 无生成记录 */ }
  const site = extractSite(`${a}/world/region`, [[x0, z0], [x1, z1]], { name, version: gen.version ?? "1.21.1", seed: gen.seed, biome: gen.biome });
  saveSite(site, out);
  console.log(JSON.stringify(siteSummary(site), null, 1));
  console.log(`✓ ${out} blocks=${site.model.count}`);
} else if (cmd === "brief") {
  // node dist/cli.js brief <site.json.gz> <out.jpg>
  const { loadSite, siteSummary } = await import("./site/site.js");
  const { renderBrief } = await import("./render/headless.js");
  const site = loadSite(a), sum = siteSummary(site);
  writeFileSync(b, await renderBrief({ size: site.size, ground: site.ground, water: site.water, trees: site.trees, flat: sum.flatCandidates, title: site.name }));
  console.log(`✓ ${b}`);
  await closeBrowser();
} else if (cmd === "textures") {
  console.log(await fetchVanillaTextures());
} else {
  console.log("usage: cli.js build|render|textures ...");
}
