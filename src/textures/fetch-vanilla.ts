// 下载 Mojang 官方客户端 jar，提取方块贴图、blockstates、方块模型与 colormap 到本机缓存。
// 仅供本地渲染，不入库、不分发。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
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
  const jar = await downloadJar("client", join(root, "client.jar"), version);
  const unzip = (pattern: string, to: string) => execFileSync("unzip", ["-q", "-o", "-j", jar, pattern, "-d", to]);
  unzip("assets/minecraft/textures/block/*", dir);
  unzip("assets/minecraft/blockstates/*", blockstatesDir(version));
  unzip("assets/minecraft/models/block/*", modelsDir(version));
  unzip("assets/minecraft/textures/colormap/*", colormapDir(version));
  const names = readdirSync(blockstatesDir(version)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
  writeFileSync(blockNamesFile(version), names.join("\n") + "\n");
  execFileSync("rm", ["-f", jar]);
  return dir;
}
