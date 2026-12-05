// 子进程入口：执行 Claude 写的建筑脚本，输出 model.json + build.json。
// 用法: node dist/child.js <script.js> <outDir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { isKnownBlock, moddedPropDomain, suggestBlocks, texturesAvailable } from "../core/textures.js";
import { activateGameCatalog } from "../core/game-load.js";
import { gameBlock, gameCatalog } from "../core/game.js";
import { parseState } from "../core/state.js";
import { propDomain } from "../render/models.js";
import { Dsl } from "../dsl/index.js";
import { BuildLimitError, scriptLine } from "../dsl/builder.js";
import { analyze } from "../analyze/checks.js";
import { roomIssues } from "../analyze/rooms.js";
import { analyzeCraft } from "../mech/analyze.js";
import { districtStats, focalsFor, weakestDistrict } from "../analyze/focals.js";
import { siteGrid, siteMetrics } from "../analyze/site.js";
import { loadSite } from "../site/site.js";
import { diffExport } from "../blueprint/export.js";
import { VoxelWorld } from "../core/world.js";

const [scriptPath, outDir] = process.argv.slice(2);
const src = readFileSync(scriptPath, "utf8")
  .replace(/^\s*export\s+default\s+[^;\n]*;?/m, "")
  .replace(/^\s*import\s.*$/gm, "");

// 场地：先预载真实地形（标为地形方块），脚本在其上建造
const siteData = process.env.VC_SITE ? loadSite(process.env.VC_SITE) : null;
// 游戏目录（扫描时 mod 导出）：允许用这局游戏里的模组方块，机械分析用游戏自己的物理数据
activateGameCatalog(siteData?.source.catalog);
const b = new Dsl({
  isKnown: isKnownBlock, suggest: n => suggestBlocks(n),
  domain: n => moddedPropDomain(n) ?? (texturesAvailable() && !n.includes(":") ? propDomain(n) : null),
});
if (siteData) b.loadSite(siteData);
const t0 = Date.now();
let fatal: { message: string; line?: number } | null = null;
const context = vm.createContext({
  build: () => b, b,
  // 常用工具也作为全局函数，省去 b. 前缀（脚本里常被直接调用）
  range: b.range.bind(b), mix: b.mix.bind(b), noise: b.noise.bind(b), rand: b.rand.bind(b), log: b.log.bind(b), groundY: b.groundY.bind(b),
  siteY: (x: number, z: number) => b.siteY(x, z), slopeAt: (x: number, z: number, r?: number) => b.slopeAt(x, z, r),
  scanSite: (o: any) => b.scanSite(o),
  prefab: (n: string, fn: any) => b.prefab(n, fn), layout: (o: any) => b.layout(o), variants: (l: any, o: any) => b.variants(l, o), focal: (n: string, box: any) => b.focal(n, box),
  fbm: b.fbm.bind(b), smoothstep: b.smoothstep.bind(b), lerp: b.lerp.bind(b), clamp: b.clamp.bind(b),
  console: { log: (...a: unknown[]) => b.log(...a), warn: (...a: unknown[]) => b.log(...a), error: (...a: unknown[]) => b.log(...a) },
});
try {
  new vm.Script(src, { filename: "script.js" }).runInContext(context, { timeout: Number(process.env.VC_SCRIPT_TIMEOUT ?? 20000) });
} catch (e: any) {
  const isLimit = e instanceof BuildLimitError || e?.constructor?.name === "BuildLimitError";
  fatal = { message: isLimit ? e.message : `${e?.name ?? "Error"}: ${e?.message ?? e}`, line: scriptLine(e?.stack) };
  if (/Script execution timed out/.test(String(e?.message))) fatal.message = "脚本执行超时（上限 20s），检查是否有死循环或过大的循环";
}
b.world.finalize();
const execMs = Date.now() - t0;
const model = b.world.toModel();
if (siteData?.model.colors) model.colors = siteData.model.colors;
// 模组方块按游戏里的地图色渲染（没有它们的贴图）
if (gameCatalog()) for (const st of model.palette) {
  const n = parseState(st).name;
  const c = n.includes(":") && !n.startsWith("minecraft:") ? gameBlock(n)?.c : undefined;
  if (c) (model.colors ??= {})[n] = c;
}
if (b.meta.entities.length) model.entities = b.meta.entities;
writeFileSync(join(outDir, "model.json"), JSON.stringify(model));
// 蓝图导出用的 diff（相对场地扫描），世界原点 = 场地局部 (0,0) 的世界坐标
const siteBox = siteData?.source.y ? { min: [0, siteData.source.y[0], 0] as [number, number, number], max: [siteData.size[0] - 1, siteData.source.y[1], siteData.size[1] - 1] as [number, number, number] } : undefined;
const exp = diffExport(b.world, siteData ? VoxelWorld.fromModel(siteData.model) : null, siteData ? [siteData.source.world[0], 0, siteData.source.world[1]] : [0, 0, 0], b.meta.entities, siteBox);
writeFileSync(join(outDir, "export.json"), JSON.stringify(exp));
const analysis = analyze(b), site = siteMetrics(b);
// 构建后的整体性问题（与脚本行号无关）
if (site && (site.earthworkPerFootprint > 3 || site.maxCut > 12)) b.issues.push({ type: "excessive_earthwork", message: `挖填过大：cut ${site.cut} / fill ${site.fill}，最大挖深 ${site.maxCut}，每占地 ${site.earthworkPerFootprint}（>3 即大挖大填）。坡地上让建筑顺坡落脚（分台、阶梯式基座、柱网/stilts、挡土墙），不要把山削平` });
if (analysis.interior) b.issues.push(...roomIssues(analysis.interior));
// 机械分析（可插拔）：脚本里 b.craft() 声明了整机才跑；VC_MECH=0 关闭
let mech: Record<string, any> | undefined;
if (b.meta.craft && process.env.VC_MECH !== "0") {
  const r = analyzeCraft({ world: b.world, craft: b.meta.craft, parts: b.meta.parts, cells: b.meta.craftCells, terrain: b.meta.terrain, rooms: b.meta.rooms });
  mech = r.report; b.issues.push(...r.issues);
}
const focals = focalsFor(b, analysis.building), prefabs = (b.meta as any).prefabs as Record<string, number> | undefined;
// 分区细节：脚本用 focal 标了两个以上分区时才比（自动挑的“最密处/最高处”不是分区）
const districts = b.meta.focals.length >= 2 ? districtStats(b, focals) : undefined;
const weak = districts && weakestDistrict(districts);
if (weak?.plain) b.issues.push({ type: "district_plain", message: `分区「${weak.name}」比其他区朴素：细节形状（楼梯/台阶/栏杆/窗格/灯/门/活板门）占 ${Math.round(weak.detail * 100)}%、${weak.kinds} 种方块（其他区见 districts）。第二轮把修改集中在这个区：檐口与窗框、栏杆、灯、招牌、台阶、地面铺装与陈设` });
const report = { fatal, issues: b.issues, logs: b.logs, notes: b.meta.notes, execMs, ...(focals.length ? { focals } : {}), ...(prefabs ? { prefabs } : {}), ...(districts ? { districts, weakest: weak?.name } : {}), analysis: { ...analysis, ...(site ? { site, siteGrid: siteGrid(b) } : {}), ...(mech ? { mech } : {}) } };
writeFileSync(join(outDir, "build.json"), JSON.stringify(report, null, 1));
process.exit(0);
