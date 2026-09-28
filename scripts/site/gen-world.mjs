#!/usr/bin/env node
// 用原版 1.21.1 服务端按固定种子生成一块山地：找到目标群系 → forceload 区块 → 存档停服。
// 用法: node scripts/site/gen-world.mjs --seed 20260928 --biome cherry_grove --size 192 --out ~/.cache/voxelcraft/worlds/mountain-1
// 依赖：~/.local/share/voxelcraft/jre（Temurin 21 JRE，免 sudo）；服务端 jar 自动下载到 ~/.cache/voxelcraft/server-1.21.1/
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const VERSION = "1.21.1";
const seed = args.seed ?? "20260928", biome = args.biome ?? "cherry_grove", size = Number(args.size ?? 192);
const out = resolve((args.out ?? join(homedir(), ".cache/voxelcraft/worlds/mountain-1")).replace(/^~/, homedir()));
const java = join(homedir(), ".local/share/voxelcraft/jre/bin/java");
const jarDir = join(homedir(), `.cache/voxelcraft/server-${VERSION}`), jar = join(jarDir, "server.jar");

async function ensureJar() {
  if (existsSync(jar)) return;
  mkdirSync(jarDir, { recursive: true });
  const m = await (await fetch("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")).json();
  const meta = await (await fetch(m.versions.find(v => v.id === VERSION).url)).json();
  const r = await fetch(meta.downloads.server.url);
  writeFileSync(jar, Buffer.from(await r.arrayBuffer()));
  console.log("✓ server.jar", VERSION);
}

await ensureJar();
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "eula.txt"), "eula=true\n");
writeFileSync(join(out, "server.properties"), [
  `level-seed=${seed}`, "level-name=world", "online-mode=false", "spawn-protection=0", "view-distance=4", "simulation-distance=4",
  "server-port=25599", "enable-rcon=false", "sync-chunk-writes=false", "spawn-monsters=false", "spawn-animals=false", "generate-structures=true",
].join("\n") + "\n");

const proc = spawn(java, ["-Xms512M", "-Xmx1600M", "-jar", jar, "nogui"], { cwd: out, stdio: ["pipe", "pipe", "pipe"] });
let buf = "";
const waiters = [];
proc.stdout.on("data", d => {
  const s = d.toString(); buf += s; process.stdout.write(s.replace(/^/gm, "  │ "));
  for (const w of [...waiters]) { const m = buf.match(w.re); if (m) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } }
});
proc.stderr.on("data", d => process.stderr.write(d));
const waitFor = (re, ms = 600_000) => new Promise((res, rej) => {
  const m = buf.match(re); if (m) return res(m);
  waiters.push({ re, res }); setTimeout(() => rej(new Error(`timeout waiting for ${re}`)), ms).unref();
});
const cmd = c => { console.log(`> ${c}`); proc.stdin.write(c + "\n"); };

await waitFor(/Done \([\d.]+s\)!/);
buf = "";
cmd(`locate biome minecraft:${biome}`);
const m = await waitFor(/nearest minecraft:\S+ is at \[(-?\d+), [^,]+, (-?\d+)\]|Could not find/);
if (!m[1]) { cmd("stop"); throw new Error(`找不到群系 ${biome}`); }
const cx = Math.round(Number(m[1]) / 16) * 16, cz = Math.round(Number(m[2]) / 16) * 16, h = size / 2;
// 分块 forceload（每条命令最多 256 个区块）
const x0 = cx - h, z0 = cz - h, x1 = cx + h - 1, z1 = cz + h - 1;
for (let x = x0; x <= x1; x += 128) for (let z = z0; z <= z1; z += 128)
  cmd(`forceload add ${x} ${z} ${Math.min(x1, x + 127)} ${Math.min(z1, z + 127)}`);
// 区块生成是异步的：等一段时间再存档（2 核机器约 1 分钟 / 100 区块）
const chunks = (size / 16) ** 2, waitS = Math.max(60, Math.round(chunks * 0.9));
console.log(`… 等待 ${chunks} 个区块生成 ${waitS}s`);
await new Promise(r => setTimeout(r, waitS * 1000));
cmd("save-all flush");
await waitFor(/Saved the game/);
cmd("stop");
await new Promise(r => proc.on("exit", r));
writeFileSync(join(out, "site-gen.json"), JSON.stringify({ version: VERSION, seed, biome, center: [cx, cz], rect: [[x0, z0], [x1, z1]] }, null, 1));
console.log(`✓ world at ${out}  center=[${cx},${cz}] rect=[[${x0},${z0}],[${x1},${z1}]]`);
