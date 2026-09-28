// 子进程入口：执行 Claude 写的建筑脚本，输出 model.json + build.json。
// 用法: node dist/child.js <script.js> <outDir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { isKnownBlock, suggestBlocks, texturesAvailable } from "../core/textures.js";
import { propDomain } from "../render/models.js";
import { Dsl } from "../dsl/index.js";
import { BuildLimitError, scriptLine } from "../dsl/builder.js";
import { analyze } from "../analyze/checks.js";
import { siteGrid, siteMetrics } from "../analyze/site.js";
import { loadSite } from "../site/site.js";

const [scriptPath, outDir] = process.argv.slice(2);
const src = readFileSync(scriptPath, "utf8")
  .replace(/^\s*export\s+default\s+[^;\n]*;?/m, "")
  .replace(/^\s*import\s.*$/gm, "");

const b = new Dsl({ isKnown: isKnownBlock, suggest: n => suggestBlocks(n), domain: n => (texturesAvailable() ? propDomain(n) : null) });
// 场地：先预载真实地形（标为地形方块），脚本在其上建造
if (process.env.VC_SITE) b.loadSite(loadSite(process.env.VC_SITE));
const t0 = Date.now();
let fatal: { message: string; line?: number } | null = null;
const context = vm.createContext({
  build: () => b, b,
  // 常用工具也作为全局函数，省去 b. 前缀（脚本里常被直接调用）
  range: b.range.bind(b), mix: b.mix.bind(b), noise: b.noise.bind(b), rand: b.rand.bind(b), log: b.log.bind(b), groundY: b.groundY.bind(b),
  siteY: (x: number, z: number) => b.siteY(x, z), slopeAt: (x: number, z: number, r?: number) => b.slopeAt(x, z, r),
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
writeFileSync(join(outDir, "model.json"), JSON.stringify(model));
const analysis = analyze(b), site = siteMetrics(b);
const report = { fatal, issues: b.issues, logs: b.logs, notes: b.meta.notes, execMs, analysis: site ? { ...analysis, site, siteGrid: siteGrid(b) } : analysis };
writeFileSync(join(outDir, "build.json"), JSON.stringify(report, null, 1));
process.exit(0);
