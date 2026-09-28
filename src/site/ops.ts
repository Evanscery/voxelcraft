// 场地操作：平整（grade）、挖方（excavate）、填方（embank）、挡土墙、清除植被，以及原地形查询。
// 所有改动都记在 b.siteLog 里，供融合指标（analyze/site.ts）统计挖填量。
import { parseState } from "../core/state.js";
import type { Builder, Rect, V2 } from "../dsl/builder.js";
import { isNaturalGround, type SiteData } from "./site.js";

export interface SiteState { data: SiteData; W: number; D: number; ops: { op: string; cut: number; fill: number; trees?: number }[] }

type B = Builder & { site?: SiteState };

const nameOf = (s: string | null) => (s ? parseState(s).name : "air");
const isVeg = (n: string) => /(_log|_wood|_leaves|bee_nest|vine|cocoa|mangrove_roots)$/.test(n);
const isPlant = (n: string) => !isNaturalGround(n) && !isVeg(n) && n !== "water" && n !== "air";

/** 原始地面高度（场地外取最近的边缘） */
export function siteY(s: SiteState, x: number, z: number): number {
  const cx = Math.max(0, Math.min(s.W - 1, Math.round(x))), cz = Math.max(0, Math.min(s.D - 1, Math.round(z)));
  return s.data.ground[cz * s.W + cx];
}
/** 原地形坡度：半径 r 内的最大高差 / 水平距离（格/格） */
export function slopeAt(s: SiteState, x: number, z: number, r = 2): number {
  const h = siteY(s, x, z);
  let m = 0;
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    const d = Math.hypot(dx, dz);
    if (d > 0 && d <= r + 0.01) m = Math.max(m, Math.abs(siteY(s, x + dx, z + dz) - h) / d);
  }
  return Math.round(m * 100) / 100;
}

/** 当前（已改动后的）地面高度：该列最高的地形「地面」方块 */
export function currentGround(b: B, x: number, z: number): number | null {
  for (let y = b.maxY; y >= b.minY; y--) {
    const s = b.get([x, y, z]);
    if (s && b.isTerrainAt([x, y, z]) && isNaturalGround(nameOf(s))) return y;
  }
  return null;
}

const norm = (r: Rect): Rect => [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];

export interface ReshapeOptions {
  rect: Rect;
  /** 目标地面高度：常数或 (x,z)=>y */
  y: number | ((x: number, z: number) => number);
  /** 向外过渡带宽度（格）：从目标高度平滑过渡回原地面，默认 4 */
  blend?: number;
  /** 地表方块，默认按坡度自动（草 / 砂土 / 岩石） */
  surface?: string;
  sub?: string;
}

/**
 * 重塑地形：rect 内地面改到目标高度（挖掉多余的、填上不足的），外圈 blend 格平滑过渡。
 * mode = both（grade）/ cut（excavate，只挖不填）/ fill（embank，只填不挖）。返回挖方、填方量（方块数）。
 */
export function reshape(b: B, o: ReshapeOptions, mode: "both" | "cut" | "fill", op: string) {
  const [[x1, z1], [x2, z2]] = norm(o.rect), blend = Math.max(0, Math.round(o.blend ?? 4));
  const target = typeof o.y === "number" ? () => o.y as number : o.y;
  const plan = new Map<string, { x: number; z: number; to: number; from: number }>();
  for (let x = x1 - blend; x <= x2 + blend; x++) for (let z = z1 - blend; z <= z2 + blend; z++) {
    const from = currentGround(b, x, z);
    if (from === null) continue;
    const dOut = Math.max(x1 - x, x - x2, z1 - z, z - z2, 0);
    const tIn = target(Math.max(x1, Math.min(x2, x)), Math.max(z1, Math.min(z2, z)));
    // 过渡带：按 smoothstep 从目标高度回到原地面
    const k = dOut === 0 ? 0 : b.smoothstep(0, 1, dOut / (blend + 1));
    let to = Math.round(tIn + (from - tIn) * k);
    if (mode === "cut") to = Math.min(to, from);
    if (mode === "fill") to = Math.max(to, from);
    if (to !== from) plan.set(`${x},${z}`, { x, z, to, from });
  }
  let cut = 0, fill = 0;
  const groundAt = (x: number, z: number) => plan.get(`${x},${z}`)?.to ?? currentGround(b, x, z) ?? 0;
  b.asTerrain(() => {
    for (const { x, z, to, from } of plan.values()) {
      // 地表以上的植物/树根部一并清掉（树冠交给 clearVegetation）
      for (let y = to + 1; y <= Math.max(from, to) + 2; y++) {
        const s = b.get([x, y, z]);
        if (s && b.isTerrainAt([x, y, z]) && (y <= from || isPlant(nameOf(s)))) { b.set([x, y, z], null); if (y <= from) cut++; }
      }
      let slope = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) slope = Math.max(slope, to - groundAt(x + dx, z + dz));
      const top = o.surface ?? (slope >= 3 ? (b.noise(x, z, 6, 11) < 0.55 ? "stone" : "andesite") : slope >= 2 ? "coarse_dirt" : "grass_block");
      const sub = o.sub ?? (slope >= 3 ? "stone" : "dirt");
      for (let y = Math.min(from + 1, to); y <= to; y++) {
        if (y > from) fill++;
        b.set([x, y, z], y === to ? top : sub);
      }
      // 挖方后露出的新地表：原来的下层方块换成地表材质
      if (to < from) b.set([x, to, z], top);
    }
  });
  b.site?.ops.push({ op, cut, fill });
  return { cut, fill, columns: plan.size };
}

/**
 * 清除植被：rect（外扩 margin）内的整棵树（从树干起连通的原木与树叶）以及草、花等地表植物。
 * 半棵树会被融合指标记为问题，所以按整棵清除。返回清掉的树数量。
 */
export function clearVegetation(b: B, o: { rect: Rect; margin?: number; plants?: boolean }) {
  const [[x1, z1], [x2, z2]] = norm(o.rect), m = o.margin ?? 2;
  const seen = new Set<string>();
  let trees = 0, removed = 0;
  for (let x = x1 - m; x <= x2 + m; x++) for (let z = z1 - m; z <= z2 + m; z++) {
    const g = currentGround(b, x, z);
    if (g === null) continue;
    const base = b.get([x, g + 1, z]);
    if (!base || !b.isTerrainAt([x, g + 1, z])) continue;
    const n = nameOf(base);
    if (/_log$|_wood$|_stem$/.test(n) && !seen.has(`${x},${g + 1},${z}`)) {
      // 从树干出发，沿原木/树叶（含斜向）泛洪，限制在树干周围 9 格内
      const stack: [number, number, number][] = [[x, g + 1, z]];
      seen.add(`${x},${g + 1},${z}`);
      while (stack.length) {
        const [px, py, pz] = stack.pop()!;
        b.asTerrain(() => b.set([px, py, pz], null)); removed++;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
          const q: [number, number, number] = [px + dx, py + dy, pz + dz], k = q.join(",");
          if (seen.has(k) || Math.abs(q[0] - x) > 9 || Math.abs(q[2] - z) > 9 || q[1] <= g) continue;
          const s = b.get(q);
          if (!s || !b.isTerrainAt(q) || !isVeg(nameOf(s))) continue;
          seen.add(k); stack.push(q);
        }
      }
      trees++;
    } else if (o.plants !== false && x >= x1 && x <= x2 && z >= z1 && z <= z2) {
      for (let y = g + 1; y <= g + 2; y++) {
        const s = b.get([x, y, z]);
        if (s && b.isTerrainAt([x, y, z]) && isPlant(nameOf(s))) { b.asTerrain(() => b.set([x, y, z], null)); removed++; }
      }
    }
  }
  b.site?.ops.push({ op: "clearVegetation", cut: 0, fill: 0, trees });
  return { trees, removed };
}

/** 挡土墙：沿折线从当前地面（下探 1 格）砌到 top，可逐段给不同高度（top 为函数） */
export function retainingWall(b: B, o: { path: V2[]; top: number | ((x: number, z: number) => number); block?: string; cap?: string }) {
  const block = o.block ?? "stone_bricks", top = typeof o.top === "number" ? () => o.top as number : o.top;
  let n = 0;
  for (let i = 0; i + 1 < o.path.length; i++) {
    const [a, c] = [o.path[i], o.path[i + 1]];
    const L = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]));
    for (let t = 0; t <= L; t++) {
      const x = Math.round(a[0] + ((c[0] - a[0]) * t) / (L || 1)), z = Math.round(a[1] + ((c[1] - a[1]) * t) / (L || 1));
      const g = currentGround(b, x, z) ?? top(x, z) - 1;
      for (let y = g; y <= top(x, z); y++) { b.set([x, y, z], block); n++; }
      if (o.cap) b.set([x, top(x, z) + 1, z], o.cap);
    }
  }
  return n;
}
