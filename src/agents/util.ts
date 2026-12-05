// 各 harness 共用的小工具
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";

export const parseJson = (s: string): any => { try { return JSON.parse(s); } catch { return null; } };

/** 实际要 spawn 的东西：file + args；verbatim = Windows 上参数已自行转义（windowsVerbatimArguments） */
export interface Launch { file: string; args: string[]; verbatim: boolean; viaCmd: boolean }

type Env = NodeJS.ProcessEnv;
const envGet = (env: Env, k: string) => env[k] ?? env[Object.keys(env).find(x => x.toUpperCase() === k) ?? ""];

/** Windows：把 "claude" 这类裸命令按 PATH + PATHEXT 解析成真实文件（claude.exe / claude.cmd…）；找不到就原样返回 */
export function resolveWinBin(bin: string, env: Env = process.env, exists: (p: string) => boolean = existsSync): string {
  const exts = (envGet(env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const hasExt = /\.[a-z0-9]+$/i.test(win32.basename(bin));
  const cands = (p: string) => (hasExt ? [p] : exts.map(e => p + e.toLowerCase()));
  if (/[\\/]/.test(bin)) return cands(bin).find(exists) ?? bin;
  for (const dir of (envGet(env, "PATH") ?? "").split(";").filter(Boolean))
    for (const c of cands(win32.join(dir, bin))) if (exists(c)) return c;
  return bin;
}

// cmd.exe 的元字符（同 cross-spawn）：全部用 ^ 转义，参数先按 CommandLineToArgvW 规则加引号
const META = /([()\][%!^"`<>&|;, *?])/g;
function escArg(a: string): string {
  let s = a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1");
  s = `"${s}"`.replace(META, "^$1");
  // .cmd/.bat 里的 %* 会把参数再解析一遍（npm 的 cmd shim 都是这样）：再转义一层
  return s.replace(META, "^$1");
}

/**
 * 怎样启动一个 harness 可执行文件。永远不用 shell:true（那样参数不加引号：带空格的路径会被截断，需求里的 & | > 会被当命令执行）。
 * Windows 上 .exe 直接启动；.cmd/.bat 经 `cmd.exe /d /s /c "…"`，每个参数完整转义。cmd 命令行里放不了换行，
 * 所以多行文本（提示）不能作参数走 cmd：用 viaCmd 判断，改走 stdin 或文件。
 */
export function launch(bin: string, args: string[], env: Env = process.env, platform: NodeJS.Platform = process.platform, exists?: (p: string) => boolean): Launch {
  if (platform !== "win32") return { file: bin, args, verbatim: false, viaCmd: false };
  const file = resolveWinBin(bin, env, exists);
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args, verbatim: false, viaCmd: false };
  const line = [file.replace(META, "^$1"), ...args.map(escArg)].join(" ");
  return { file: envGet(env, "COMSPEC") ?? "cmd.exe", args: ["/d", "/s", "/c", `"${line}"`], verbatim: true, viaCmd: true };
}

export function baseEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...(extra ?? {}) };
}

/** 工具名（任何 harness 的前缀写法：mcp__plugin_x_x__voxel_build、voxelcraft_voxelcraft_voxel_build…）→ voxel_* 短名 */
export function voxelTool(name: string): string | null {
  const m = /(voxel_[a-z]+)$/.exec(name);
  return m ? m[1] : null;
}

/** execFile 经 launch()：auth 检查等短命令用 */
export function execLaunch(bin: string, args: string[], timeout: number, cb: (e: Error | null, out: string) => void): void {
  const l = launch(bin, args);
  execFile(l.file, l.args, { timeout, windowsVerbatimArguments: l.verbatim, windowsHide: true }, (e, out) => cb(e, String(out ?? "")));
}
