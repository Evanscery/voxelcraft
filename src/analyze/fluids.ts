// 液体检查：建造的水/岩浆（含 waterlogged 方块）进游戏后会不会外溢；挖开的格会不会让场地原有的水灌进来。
import { blockInfo } from "../core/blocks.js";
import { key, unkey } from "../core/world.js";
import type { Builder, V3 } from "../dsl/builder.js";
import { classify } from "../site/classify.js";

export interface FluidReport {
  /** 建造的液体格（含 waterlogged 方块） */
  built: number;
  /** 会外溢的出口格（水流出去的位置） */
  leaks: number;
  samples: V3[];
  /** 挖开后与场地原有液体相邻的格（场地水会灌进来） */
  breaches: number;
  breachSamples: V3[];
}

const SIDES: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

export function isFluidState(name: string, props: Record<string, string>): boolean {
  return classify(name) === "fluid" || props.waterlogged === "true";
}

/** 水流会冲掉/流进的格：空气，或花草、火把、地毯这类可替换方块 */
function open(b: Builder, x: number, y: number, z: number): boolean {
  const s = b.world.get(x, y, z);
  if (!s) return true;
  const sh = blockInfo(s.name).shape;
  return sh === "cross" || sh === "torch" || sh === "carpet" || classify(s.name) === "plant";
}

/** 从出口格往下落：先碰到液体（跌进水池/水面）则无害，碰到实体方块则会摊开 = 外溢 */
function spills(b: Builder, x: number, y: number, z: number, floor: number): boolean {
  for (let yy = y - 1; yy >= floor; yy--) {
    const s = b.world.get(x, yy, z);
    if (!s || open(b, x, yy, z)) continue;
    return !isFluidState(s.name, s.props);
  }
  return true; // 一直落到模型底部以下
}

export function fluidCheck(b: Builder): FluidReport | undefined {
  const w = b.world, bounds = w.bounds();
  if (!bounds) return undefined;
  const floor = bounds.min[1];
  let built = 0;
  const leaks = new Set<number>();
  for (const [k, id] of w.blocks) {
    if (b.meta.terrain.has(k)) continue;
    const st = w.stateOf(id);
    if (!isFluidState(st.name, st.props)) continue;
    built++;
    const [x, y, z] = unkey(k);
    for (const [dx, , dz] of SIDES) if (open(b, x + dx, y, z + dz) && spills(b, x + dx, y, z + dz, floor)) leaks.add(key(x + dx, y, z + dz));
    if (open(b, x, y - 1, z) && spills(b, x, y - 1, z, floor)) leaks.add(key(x, y - 1, z));
  }
  const breaches = new Set<number>();
  for (const k of b.meta.excavated) {
    if (w.blocks.has(k)) continue;
    const [x, y, z] = unkey(k);
    for (const [dx, dy, dz] of [...SIDES, [0, 1, 0] as V3]) {
      const nk = key(x + dx, y + dy, z + dz), s = w.get(x + dx, y + dy, z + dz);
      if (s && b.meta.terrain.has(nk) && isFluidState(s.name, s.props)) { breaches.add(k); break; }
    }
  }
  if (!built && !breaches.size) return undefined;
  return { built, leaks: leaks.size, samples: [...leaks].slice(0, 6).map(unkey), breaches: breaches.size, breachSamples: [...breaches].slice(0, 6).map(unkey) };
}
