// 蓝图格式注册表：导入（游戏扫描 → Volume）与导出（建筑 → 蓝图文件）共用。加新格式 = 新增一个实现并在 FORMATS 里登记。
// 第一批：Litematica(.litematic)、WorldEdit/FAWE/Axiom(.schem)、Create/原版结构方块(.nbt)、Structurize/MineColonies(.blueprint)。
// 预留：Axiom .bp、Building Gadgets 2 模板。
import type { Volume } from "../scan/format.js";
import { litematic } from "./litematic.js";
import { schem } from "./schem.js";
import { structure } from "./structure.js";
import { structurize } from "./structurize.js";

export interface ReadOpts { name?: string }
export interface WriteOpts { name?: string; author?: string; description?: string }

export interface BlueprintFormat {
  id: string;
  ext: string;
  /** 使用该格式的 mod / 工具 */
  mods: string[];
  read?(buf: Buffer, opts?: ReadOpts): Volume;
  write(v: Volume, opts?: WriteOpts): Buffer;
  /** 导出后的提示（如 Create 上传大小上限） */
  check?(buf: Buffer): string | null;
}

export const FORMATS: BlueprintFormat[] = [litematic, schem, structure, structurize];

export function formatForFile(file: string): BlueprintFormat | undefined {
  const f = file.toLowerCase();
  return FORMATS.find(x => f.endsWith(x.ext));
}
export function formatById(id: string): BlueprintFormat {
  const f = FORMATS.find(x => x.id === id || x.ext === id || x.ext === `.${id}`);
  if (!f) throw new Error(`未知蓝图格式 ${id}，可选: ${FORMATS.map(x => x.id).join(" / ")}`);
  return f;
}
