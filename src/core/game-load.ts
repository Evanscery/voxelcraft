// 读 mod 导出的游戏目录（voxelcraft-catalog@1）并设为当前目录。来源：扫描文件 meta.catalog，或环境变量 VOXELCRAFT_CATALOG。
import { existsSync, readFileSync } from "node:fs";
import { useGameCatalog, type GameCatalog } from "./game.js";

export function loadGameCatalog(file: string): GameCatalog {
  const j = JSON.parse(readFileSync(file, "utf8"));
  if (j.format !== "voxelcraft-catalog@1" || typeof j.blocks !== "object") throw new Error(`${file} 不是 voxelcraft-catalog@1`);
  return { mods: [], ...j };
}

/** 找到就加载并启用，返回路径；找不到返回 null（只能用原版方块） */
export function activateGameCatalog(...candidates: (string | undefined | null)[]): string | null {
  for (const f of [...candidates, process.env.VOXELCRAFT_CATALOG]) {
    if (f && existsSync(f)) { useGameCatalog(loadGameCatalog(f)); return f; }
  }
  return null;
}
