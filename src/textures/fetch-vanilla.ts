// 下载 Mojang 官方客户端 jar，提取方块贴图、blockstates、方块模型与 colormap 到本机缓存。
// 仅供本地渲染，不入库、不分发。
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import yauzl from "yauzl";
import { homedir } from "node:os";
import { join } from "node:path";

export const MC_VERSION = "1.21.1";
const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

export function assetsRoot(version = MC_VERSION): string {
  return join(process.env.VOXELCRAFT_CACHE ?? join(homedir(), ".cache", "voxelcraft"), `vanilla-${version}`);
}
export const textureDir = (version = MC_VERSION) => join(assetsRoot(version), "block");
export const blockstatesDir = (version = MC_VERSION) => join(assetsRoot(version), "blockstates");
export const modelsDir = (version = MC_VERSION) => join(assetsRoot(version), "models");
export const colormapDir = (version = MC_VERSION) => join(assetsRoot(version), "colormap");

/** 原版所有方块名（来自 jar 内 assets/minecraft/blockstates/*.json 的文件名） */
export function blockNamesFile(version = MC_VERSION): string {
  return join(assetsRoot(version), "blocks.txt");
}

export function hasVanillaTextures(version = MC_VERSION): boolean {
  const dir = textureDir(version);
  return existsSync(dir) && existsSync(blockNamesFile(version)) && existsSync(modelsDir(version)) && readdirSync(dir).length > 100;
}

async function json(url: string): Promise<any> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/** 下载指定版本的 client 或 server jar，返回本地路径 */
export async function downloadJar(kind: "client" | "server", dest: string, version = MC_VERSION): Promise<string> {
  const manifest = await json(MANIFEST);
  const entry = manifest.versions.find((v: any) => v.id === version);
  if (!entry) throw new Error(`version ${version} not in manifest`);
  const meta = await json(entry.url);
  const r = await fetch(meta.downloads[kind].url);
  if (!r.ok) throw new Error(`${kind} jar download: HTTP ${r.status}`);
  writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  return dest;
}

export async function fetchVanillaTextures(version = MC_VERSION): Promise<string> {
  const dir = textureDir(version);
  if (hasVanillaTextures(version)) return dir;
  const root = assetsRoot(version);
  mkdirSync(root, { recursive: true });
  // 本机已有客户端 jar 时（mod 拉起桥接会传 VOXELCRAFT_CLIENT_JAR）直接用，否则从 Mojang 下载
  const local = process.env.VOXELCRAFT_CLIENT_JAR;
  const jar = local && existsSync(local) ? local : await downloadJar("client", join(root, "client.jar"), version);
  await extractFlat(jar, [
    ["assets/minecraft/textures/block/", dir],
    ["assets/minecraft/blockstates/", blockstatesDir(version)],
    ["assets/minecraft/models/block/", modelsDir(version)],
    ["assets/minecraft/textures/colormap/", colormapDir(version)],
  ]);
  const names = readdirSync(blockstatesDir(version)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
  writeFileSync(blockNamesFile(version), names.join("\n") + "\n");
  if (jar !== local) rmSync(jar, { force: true });
  return dir;
}

/** 解压 jar 中若干目录（只取该目录下一层文件，去掉目录前缀）；纯 JS，Windows 上也能用 */
function extractFlat(jar: string, dirs: [string, string][]): Promise<void> {
  for (const [, to] of dirs) mkdirSync(to, { recursive: true });
  return new Promise((res, rej) => yauzl.open(jar, { lazyEntries: true }, (err, zip) => {
    if (err || !zip) return rej(err);
    zip.on("entry", (e: yauzl.Entry) => {
      const hit = dirs.find(([pre]) => e.fileName.startsWith(pre) && !e.fileName.slice(pre.length).includes("/") && e.fileName.length > pre.length);
      if (!hit) return zip.readEntry();
      zip.openReadStream(e, (er, st) => {
        if (er || !st) return rej(er);
        const parts: Buffer[] = [];
        st.on("data", (d: Buffer) => parts.push(d));
        st.on("end", () => { writeFileSync(join(hit[1], e.fileName.slice(hit[0].length)), Buffer.concat(parts)); zip.readEntry(); });
      });
    });
    zip.on("end", () => res()); zip.on("error", rej);
    zip.readEntry();
  }));
}
