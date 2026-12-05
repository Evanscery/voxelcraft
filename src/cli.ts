// 开发用命令行：
//   node dist/cli.js build <script.js> <outDir>          执行脚本 → model.json + build.json
//   node dist/cli.js render <model.json> <out.jpg> [sheet|beauty|single] [view]
//   node dist/cli.js scan <worldDir|blueprint> <out.scan.json.gz> [rect] [name]   游戏扫描 → scan@1
//   node dist/cli.js export <runDir|export.json> <outDir> [base]  导出蓝图（litematic/schem/nbt/blueprint）
//   node dist/cli.js textures                            下载原版贴图
//   node dist/cli.js agent <builder|judge|critic> …      用所选 harness 起一个无头会话（bench 用，见 src/agents/run-cli.ts）
//   node dist/cli.js catalog <catalog.json>              游戏目录诊断：模组、物理数据、Aeronautics 角色识别
//   node dist/cli.js serve / doctor                      mod 桥接 / 桥接自检（harness：--agent 或 VOXELCRAFT_AGENT）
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
} else if (cmd === "scan") {
  // 游戏扫描 → voxelcraft-scan@1
  //   node dist/cli.js scan <worldDir> <out.scan.json.gz> <x0,z0,x1,z1> [name]     读存档 .mca（无需 mod）
  //   node dist/cli.js scan <file.litematic|.schem|.nbt|.blueprint> <out.scan.json.gz> [name]   读游戏内保存的蓝图
  const { existsSync } = await import("node:fs");
  const { scanToBuffer } = await import("./scan/format.js");
  const { formatForFile } = await import("./blueprint/registry.js");
  const { deriveSite, siteSummary } = await import("./site/site.js");
  const fmt = formatForFile(a);
  let vol;
  if (fmt?.read) vol = fmt.read(readFileSync(a), { name: kind === "sheet" ? undefined : kind });
  else {
    const { scanAnvil } = await import("./scan/anvil.js");
    const [x0, z0, x1, z1] = kind.split(",").map(Number);
    const regionDir = existsSync(`${a}/region`) ? `${a}/region` : `${a}/world/region`;
    let gen: any = {};
    try { gen = JSON.parse(readFileSync(`${a}/site-gen.json`, "utf8")); } catch { /* 无生成记录 */ }
    vol = scanAnvil(regionDir, [[x0, z0], [x1, z1]], { name: view ?? "site", version: gen.version ?? "1.21.1", seed: gen.seed, biome: gen.biome });
  }
  writeFileSync(b, scanToBuffer(vol, b.endsWith(".gz")));
  console.log(JSON.stringify(siteSummary(deriveSite(vol)), null, 1));
  console.log(`✓ ${b} size=${vol.meta.size.join("×")} palette=${vol.palette.length}`);
} else if (cmd === "export") {
  // node dist/cli.js export <runDir|export.json> <outDir> [base]   → base.litematic/.schem/.nbt/.blueprint + base-materials.json
  const { existsSync, statSync } = await import("node:fs");
  const { writeAll } = await import("./blueprint/export.js");
  const src = existsSync(a) && statSync(a).isDirectory() ? [`${a}/final-export.json`, `${a}/export.json`].find(f => existsSync(f))! : a;
  mkdirSync(b, { recursive: true });
  const r = writeAll(JSON.parse(readFileSync(src, "utf8")), b, kind === "sheet" ? "final" : kind);
  console.log(JSON.stringify(r, null, 1));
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
} else if (cmd === "serve") {
  // 游戏 mod 拉起的本机桥接：node dist/cli.js serve [--port N] [--root dir] [--token T]（token 也可用 VOXELCRAFT_TOKEN）
  //   stdout 打一行 "READY port=<N>"；stdin 关闭（mod 进程退出）时自动退出
  const { serve } = await import("./bridge/serve.js");
  const { hasVanillaTextures } = await import("./textures/fetch-vanilla.js");
  const { dirname, join, resolve } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const args = process.argv.slice(3), flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const token = flag("token") ?? process.env.VOXELCRAFT_TOKEN;
  if (!token) { console.error("需要 --token 或 VOXELCRAFT_TOKEN"); process.exit(2); }
  const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const root = resolve(flag("root") ?? join(process.cwd(), "voxelcraft-jobs"));
  const { queue, port } = await serve({ token, port: Number(flag("port") ?? 0), root, pluginDir,
    agent: flag("agent") || process.env.VOXELCRAFT_AGENT, bin: flag("bin") || undefined, model: flag("model") || process.env.VOXELCRAFT_MODEL || undefined, effort: flag("effort") || process.env.VOXELCRAFT_EFFORT || undefined,
    maxTurns: Number(flag("max-turns") ?? 60), timeoutMin: Number(flag("timeout-min") ?? 45) },
    () => ({ textures: hasVanillaTextures() }));
  console.log(`READY port=${port}`);
  // 贴图第一次用时才下载（约 30 MB）；预先在后台拉好，第一个任务就不用等
  if (!hasVanillaTextures()) fetchVanillaTextures().catch(e => console.error(`贴图下载失败：${e.message}`));
  const quit = () => { queue.shutdown(); process.exit(0); };
  process.stdin.on("end", quit); process.stdin.on("close", quit); process.stdin.resume();
  process.on("SIGTERM", quit); process.on("SIGINT", quit);
} else if (cmd === "doctor") {
  // 桥接自检：node、所选 harness 的登录（不调用模型）、贴图、无头浏览器
  const { hasVanillaTextures } = await import("./textures/fetch-vanilla.js");
  const { getRuntime, binOf } = await import("./agents/index.js");
  const checks: [string, boolean, string][] = [];
  checks.push(["node ≥ 20", Number(process.versions.node.split(".")[0]) >= 20, process.versions.node]);
  const args = process.argv.slice(3), agentFlag = args.includes("--agent") ? args[args.indexOf("--agent") + 1] : undefined;
  try {
    const rt = getRuntime(agentFlag), au = await rt.auth(binOf(rt));
    checks.push([`${rt.label}（${rt.id}）已登录`, au.loggedIn, au.detail]);
  } catch (e: any) { checks.push(["agent harness", false, e.message]); }
  if (process.env.ANTHROPIC_API_KEY) checks.push(["未设 ANTHROPIC_API_KEY", true, "环境里有 API key；桥接会在子进程里去掉它，强制走订阅"]);
  checks.push(["原版贴图", hasVanillaTextures(), hasVanillaTextures() ? "已缓存" : "首次渲染时自动下载"]);
  try { const { probeBrowser } = await import("./render/headless.js"); checks.push(["无头浏览器", true, await probeBrowser()]); }
  catch (e: any) { checks.push(["无头浏览器", false, `${e.message.split("\n")[0]}（npx playwright-core install chromium-headless-shell）`]); }
  for (const [n, ok, d] of checks) console.log(`${ok ? "✓" : "✗"} ${n}  ${d}`);
  process.exit(checks.every(c => c[1] || c[0] === "原版贴图") ? 0 : 1);
} else if (cmd === "catalog") {
  // 游戏目录诊断：mod 导出的 catalog.json 里有什么，Aeronautics 角色认出了哪些方块、漏了哪些
  const { activateGameCatalog } = await import("./core/game-load.js");
  const { gameCatalog, moddedBlocks } = await import("./core/game.js");
  const { aeroAvailable, aeroCatalog, aeroRole } = await import("./mech/aero.js");
  if (!a || !activateGameCatalog(a)) { console.error("usage: cli.js catalog <gameDir>/voxelcraft/catalog.json"); process.exit(2); }
  const c = gameCatalog()!, ids = Object.keys(c.blocks);
  const massed = ids.filter(i => c.blocks[i].m !== undefined), floats = ids.filter(i => c.blocks[i].f);
  const nsCount: Record<string, number> = {};
  for (const id of moddedBlocks()) { const ns = id.slice(0, id.indexOf(":")); nsCount[ns] = (nsCount[ns] ?? 0) + 1; }
  const out = {
    format: c.format, mc: c.mc, blocks: ids.length, modded: moddedBlocks().length, moddedByNamespace: nsCount,
    mods: c.mods.map(m => `${m.id}@${m.version ?? "?"}`), physics: c.physics,
    massRules: { blocksWithMass: massed.length, sample: massed.slice(0, 12).map(i => `${i}=${c.blocks[i].m}`) },
    floating: floats.map(i => `${i} lift=${c.blocks[i].f!.lift}${c.blocks[i].f!.noSelfLift ? " noSelfLift" : ""}`),
    aeronautics: aeroAvailable(), roles: aeroCatalog(),
    // 这些命名空间里没被识别成任何角色的方块：对照它们判断角色正则是否漏了（多数只是装饰块，属正常）
    unclassified: moddedBlocks().filter(i => /^(aeronautics|simulated|sable):/.test(i) && !aeroRole(i)),
  };
  console.log(JSON.stringify(out, null, 1));
} else if (cmd === "agent") {
  const { agentCli } = await import("./agents/run-cli.js");
  try { process.exit(await agentCli(process.argv.slice(3))); } catch (e: any) { console.error(e.message); process.exit(2); }
} else {
  console.log("usage: cli.js build|render|scan|export|textures|catalog|agent|serve|doctor ...");
}
