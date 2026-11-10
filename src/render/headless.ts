// 驱动无头 Chromium（SwiftShader 软件 WebGL）渲染模型。浏览器常驻复用，空闲 5 分钟后关闭。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright-core";
import { VoxelWorld, type ModelData } from "../core/world.js";
import { buildAtlas } from "./atlas.js";
import { ENTITY_NS } from "./shapes.js";
import type { Job } from "./page/main.js";

const here = dirname(fileURLToPath(import.meta.url));
const SYSLIBS = process.env.VOXELCRAFT_SYSLIBS ?? join(homedir(), ".local/share/voxelcraft/syslibs");
/** 额外字体目录（中文标签用 CJK 字体）：VOXELCRAFT_FONTS，缺省为仓库的 .tools/fonts；没有就不管，页面会回退成英文标签 */
const FONTS = process.env.VOXELCRAFT_FONTS ?? [join(here, "../.tools/fonts"), join(here, "../../.tools/fonts")].find(d => existsSync(d));

/** 给 Chromium 一份 fontconfig：系统配置 + 额外字体目录（不往用户目录装任何东西） */
function fontConfig(dir: string) {
  const conf = join(dir, "fonts.conf");
  if (!existsSync(conf)) writeFileSync(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>\n  <dir>${dir}</dir>\n  <cachedir>${join(dir, "cache")}</cachedir>\n</fontconfig>\n`);
  return conf;
}

let browser: Browser | null = null;
let idle: NodeJS.Timeout | null = null;

async function getBrowser(): Promise<Browser> {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => { browser?.close().catch(() => {}); browser = null; }, 5 * 60_000);
  idle.unref();
  if (browser?.isConnected()) return browser;
  const lib = join(SYSLIBS, "lib");
  const env = { ...process.env } as Record<string, string>;
  if (existsSync(lib)) env.LD_LIBRARY_PATH = [lib, env.LD_LIBRARY_PATH].filter(Boolean).join(":");
  if (FONTS && existsSync(FONTS) && !env.FONTCONFIG_FILE) env.FONTCONFIG_FILE = fontConfig(FONTS);
  browser = await chromium.launch({
    headless: true, env,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
  });
  return browser;
}

/** doctor：真正启动一次无头浏览器（headless shell 与完整 chromium 路径不同，只查路径会误报） */
export async function probeBrowser(): Promise<string> {
  const b = await getBrowser();
  const v = b.version();
  await closeBrowser();
  return v;
}

export async function closeBrowser() { await browser?.close().catch(() => {}); browser = null; }

/** 把模型 + 图集打包成页面需要的 payload（viewer 也复用） */
export function payloadFor(model: ModelData) {
  model = withEntities(model);
  const a = buildAtlas(model.palette, model.colors);
  return { xyz: model.xyz, pal: model.pal, specs: a.specs, tiles: a.tiles, atlas: a.atlas, atlasSize: a.atlasSize, bounds: model.bounds };
}

/** 从模型旁边的 build.json 读取建筑本体包围盒，作为透视取景的主体 */
export function focusFor(modelPath: string): { min: number[]; max: number[] } | undefined {
  try {
    const dir = dirname(modelPath);
    const candidates = [join(dir, "build.json")];
    for (const c of candidates) if (existsSync(c)) { const b = JSON.parse(readFileSync(c, "utf8")).analysis?.building; if (b) return { min: b.min, max: b.max }; }
  } catch { /* 没有分析数据就按整体取景 */ }
  return undefined;
}

export function pageBundle(): string { return readFileSync(join(here, "page.js"), "utf8"); }

export async function render(model: ModelData, job: Job, timeoutMs = 90_000): Promise<Buffer> {
  const b = await getBrowser();
  const W = job.kind === "beauty" ? job.width ?? 1600 : 1400;
  const page = await b.newPage({ viewport: { width: W, height: 900 } });
  const errors: string[] = [];
  let timer: NodeJS.Timeout | undefined;
  page.on("pageerror", e => errors.push(String(e)));
  try {
    await page.setContent("<!doctype html><html><body style='margin:0'></body></html>");
    await page.addScriptTag({ content: pageBundle() });
    const payload = payloadFor(model);
    const dataUrl = await Promise.race([
      page.evaluate(([p, j]) => (window as any).VC.run(p, j), [payload, job] as const),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`渲染超时 ${timeoutMs / 1000}s`)), timeoutMs); }),
    ]);
    if (errors.length) throw new Error(errors.join("\n"));
    return Buffer.from((dataUrl as string).split(",")[1], "base64");
  } finally {
    clearTimeout(timer); // 否则未触发的超时定时器会让 CLI 进程多挂 90 秒
    await page.close().catch(() => {});
  }
}

/** 场地简报图（2D 高程图），见 page/brief.ts */
export async function renderBrief(data: import("./page/brief.js").BriefData): Promise<Buffer> {
  const b = await getBrowser();
  const page = await b.newPage({ viewport: { width: 1200, height: 900 } });
  try {
    await page.setContent("<!doctype html><html><body style='margin:0'></body></html>");
    await page.addScriptTag({ content: pageBundle() });
    const url = await page.evaluate(d => (window as any).VC.brief(d), data);
    return Buffer.from((url as string).split(",")[1], "base64");
  } finally { await page.close().catch(() => {}); }
}

/** 实体（船等）不在方块网格里：渲染前临时放进它所在的空格（几何见 shapes.ts mobShape） */
export function withEntities(model: ModelData): ModelData {
  if (!model.entities?.length) return model;
  const w = VoxelWorld.fromModel(model);
  for (const e of model.entities) {
    const x = Math.floor(e.pos[0]), z = Math.floor(e.pos[2]), y = Math.round(e.pos[1]);
    if (w.get(x, y, z)) continue;
    const id = e.id.replace(/^minecraft:/, "").replace(/:/g, "_");
    // 画的变体（决定尺寸）随实体名带进渲染
    const variant = (e.nbt as any)?.value?.variant?.value as string | undefined;
    w.set(x, y, z, `${ENTITY_NS}${id}[dy=${Math.round((e.pos[1] - y) * 16)},rotation=${Math.round(((e.yaw ?? 0) % 360) / 22.5) & 15}${variant ? `,v=${variant.replace(/^minecraft:/, "")}` : ""}]`);
  }
  const out = w.toModel();
  return { ...out, colors: model.colors };
}
