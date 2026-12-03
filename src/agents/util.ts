// 各 harness 共用的小工具
export const parseJson = (s: string): any => { try { return JSON.parse(s); } catch { return null; } };

/** Windows 上 .cmd / .bat（npm 装的 CLI）要经 shell 才能启动；scripted=true 表示该 harness 在 Windows 上通常是 .cmd */
export function needsShell(bin: string, scripted = false): boolean {
  if (process.platform !== "win32") return false;
  if (/\.(cmd|bat)$/i.test(bin)) return true;
  if (/\.exe$/i.test(bin)) return false;
  return scripted;
}

export function baseEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...(extra ?? {}) };
}

/** 工具名（任何 harness 的前缀写法：mcp__plugin_x_x__voxel_build、voxelcraft_voxelcraft_voxel_build…）→ voxel_* 短名 */
export function voxelTool(name: string): string | null {
  const m = /(voxel_[a-z]+)$/.exec(name);
  return m ? m[1] : null;
}
