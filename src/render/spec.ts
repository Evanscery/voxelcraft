// Node 端（atlas）与浏览器端（mesher）共享的渲染规格定义，不能依赖任何 Node 模块。
/** 每个四边形打包为 QUAD_STRIDE 个数：p(12) uv(8, 已归一化到图集) n(3) cull(1, -1 或 FACES 下标) tile(1) alpha(1) */
export const QUAD_STRIDE = 26;

export interface TileRect { cx: number; cy: number }
export interface PageSpec {
  layer: "opaque" | "cutout" | "translucent";
  /** 打包的四边形数组 */
  q: number[];
  /** 六面都是完整不透明面：参与相邻剔除与 AO */
  full: boolean;
  /** 与同类相邻时剔除相接面（树叶、玻璃、液体） */
  merge?: string;
  /** Better Grass：草方块侧面可换成的顶面贴图 */
  grassTop?: number;
  /** 发光方块（灯、萤石、岩浆…）：0~1 亮度，不受光照明暗影响，并在附近加暖色点光 */
  glow?: number;
}

/** 方块的发光亮度（MC 光照等级 / 15）；不发光为 0。只收亮度 ≥ 10 的常见光源 */
export function glowOf(name: string, props: Record<string, string>): number {
  const n = name.includes(":") ? name.slice(name.indexOf(":") + 1) : name;
  if (/^(glowstone|sea_lantern|shroomlight|beacon|lava|jack_o_lantern|conduit|end_gateway)$/.test(n) || /_froglight$/.test(n)) return 1;
  if (/^(lantern|torch|wall_torch|campfire)$/.test(n)) return n === "campfire" && props.lit === "false" ? 0 : 1;
  if (/^(soul_lantern|soul_torch|soul_wall_torch|soul_campfire)$/.test(n)) return n === "soul_campfire" && props.lit === "false" ? 0 : 0.67;
  if (n === "redstone_lamp") return props.lit === "true" ? 1 : 0;
  if (/copper_bulb$/.test(n)) return props.lit === "true" ? (/oxidized/.test(n) ? 0.27 : /weathered/.test(n) ? 0.53 : /exposed/.test(n) ? 0.8 : 1) : 0;
  if (n === "end_rod") return 0.93;
  if (/^(crying_obsidian|magma_block|ochre_froglight|glow_lichen|enchanting_table|amethyst_cluster)$/.test(n)) return n === "crying_obsidian" ? 0.67 : n === "glow_lichen" ? 0.47 : n === "amethyst_cluster" ? 0.33 : n === "magma_block" ? 0.2 : 0.47;
  if (n === "respawn_anchor") return Math.min(1, Number(props.charges ?? 0) / 4);
  if (/candle$/.test(n) && props.lit === "true") return Math.min(1, 0.2 * Number(props.candles ?? 1));
  return 0;
}
