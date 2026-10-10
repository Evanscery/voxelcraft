// 方块状态：解析/格式化 "minecraft:spruce_stairs[facing=east,half=top]"，以及在旋转/镜像下变换朝向属性。
export type Props = Record<string, string>;
export interface BlockState { name: string; props: Props }

export const DIRS = ["north", "east", "south", "west"] as const;
export type Dir = (typeof DIRS)[number];
// MC 坐标：+x=east，+z=south，+y=up
export const DIR_VEC: Record<Dir, [number, number]> = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
export const OPPOSITE: Record<Dir, Dir> = { north: "south", south: "north", east: "west", west: "east" };
export const CCW: Record<Dir, Dir> = { north: "west", west: "south", south: "east", east: "north" };
export const CW: Record<Dir, Dir> = { north: "east", east: "south", south: "west", west: "north" };

export function vecToDir(dx: number, dz: number): Dir {
  if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? "east" : "west";
  return dz >= 0 ? "south" : "north";
}

/** 命名空间：原版方块的 name 不带前缀（"oak_log"），模组方块保留完整 id（"create:andesite_casing"） */
export function parseState(s: string, extra?: Props): BlockState {
  const m = /^\s*(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)\s*(?:\[([^\]]*)\])?\s*$/.exec(s);
  if (!m) throw new Error(`无法解析方块 "${s}"（格式: name 或 name[key=value,...]）`);
  const name = m[1] && m[1] !== "minecraft" ? `${m[1]}:${m[2]}` : m[2];
  const props: Props = {};
  if (m[3]) for (const kv of m[3].split(",")) {
    const [k, v] = kv.split("=").map(t => t.trim());
    if (k && v !== undefined) props[k] = v;
  }
  if (extra) for (const [k, v] of Object.entries(extra)) props[k] = String(v);
  return { name, props };
}

/** 完整命名空间 id */
export const blockId = (name: string) => (name.includes(":") ? name : `minecraft:${name}`);
export const namespaceOf = (name: string) => (name.includes(":") ? name.slice(0, name.indexOf(":")) : "minecraft");

export function formatState(st: BlockState): string {
  const keys = Object.keys(st.props).sort();
  const id = blockId(st.name);
  if (!keys.length) return id;
  return `${id}[${keys.map(k => `${k}=${st.props[k]}`).join(",")}]`;
}

// 2x2 整数矩阵作用于 (x,z)：旋转/镜像。用它同时变换朝向类属性。
export type Mat2 = [number, number, number, number]; // [a,b,c,d]: x'=a*x+b*z, z'=c*x+d*z
export const IDENTITY: Mat2 = [1, 0, 0, 1];

export function mapDir(m: Mat2, d: Dir): Dir {
  const [x, z] = DIR_VEC[d];
  return vecToDir(m[0] * x + m[1] * z, m[2] * x + m[3] * z);
}

export function transformProps(m: Mat2, props: Props): Props {
  if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1) return props;
  const out: Props = { ...props };
  if (props.facing && (DIRS as readonly string[]).includes(props.facing)) out.facing = mapDir(m, props.facing as Dir);
  if (props.axis === "x" || props.axis === "z") {
    const swap = m[0] === 0; // 90°/270° 旋转交换 x/z
    if (swap) out.axis = props.axis === "x" ? "z" : "x";
  }
  const det = m[0] * m[3] - m[1] * m[2];
  if (det < 0 && props.hinge) out.hinge = props.hinge === "left" ? "right" : "left";
  // 连接类属性（fence/pane/wall 的 north/east/...）在 finalize 时重算，这里直接去掉
  for (const d of DIRS) delete out[d];
  delete out.shape;
  return out;
}
