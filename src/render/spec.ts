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
}
