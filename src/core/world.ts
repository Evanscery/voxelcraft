// 稀疏体素世界：坐标打包成 number 作为 Map 键，值为 palette 下标。
import { blockInfo, isOpaqueCube } from "./blocks.js";
import { CCW, DIR_VEC, type Dir, DIRS, formatState, OPPOSITE, parseState, type BlockState } from "./state.js";

const OFF = 2048, SIZE = 4096;
export const key = (x: number, y: number, z: number) => ((x + OFF) * SIZE + (y + OFF)) * SIZE + (z + OFF);
export function unkey(k: number): [number, number, number] {
  const z = (k % SIZE) - OFF; k = Math.floor(k / SIZE);
  const y = (k % SIZE) - OFF; const x = Math.floor(k / SIZE) - OFF;
  return [x, y, z];
}

export interface Bounds { min: [number, number, number]; max: [number, number, number] }

export interface ModelData {
  format: "voxelcraft-model@1";
  palette: string[];
  count: number;
  bounds: Bounds;
  /** base64(Int16Array[x,y,z,...]) */
  xyz: string;
  /** base64(Uint16Array[paletteIndex,...]) */
  pal: string;
  /** 无原版贴图的方块（模组方块）的显示色：方块名 → "#rrggbb"（来自扫描的地图色） */
  colors?: Record<string, string>;
  /** 实体（船、盔甲架等）：坐标为世界坐标，可为小数 */
  entities?: EntityData[];
}

export interface EntityData { id: string; pos: [number, number, number]; yaw?: number; nbt?: Record<string, unknown> }

export class VoxelWorld {
  readonly blocks = new Map<number, number>();
  readonly palette: string[] = [];
  private paletteIndex = new Map<string, number>();
  private parsed: BlockState[] = [];

  stateId(state: string): number {
    let id = this.paletteIndex.get(state);
    if (id === undefined) {
      id = this.palette.length;
      this.palette.push(state);
      this.parsed.push(parseState(state));
      this.paletteIndex.set(state, id);
    }
    return id;
  }

  set(x: number, y: number, z: number, state: string | null) {
    if (x < -OFF || x >= OFF || y < -OFF || y >= OFF || z < -OFF || z >= OFF) throw new Error(`坐标越界 (${x},${y},${z})，范围 ±2048`);
    const k = key(x, y, z);
    if (state === null) this.blocks.delete(k);
    else this.blocks.set(k, this.stateId(state));
  }

  getId(x: number, y: number, z: number): number | undefined { return this.blocks.get(key(x, y, z)); }
  get(x: number, y: number, z: number): BlockState | undefined {
    const id = this.blocks.get(key(x, y, z));
    return id === undefined ? undefined : this.parsed[id];
  }
  stateOf(id: number): BlockState { return this.parsed[id]; }
  get size() { return this.blocks.size; }

  bounds(): Bounds | null {
    if (!this.blocks.size) return null;
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const k of this.blocks.keys()) {
      const p = unkey(k);
      for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; }
    }
    return { min, max };
  }

  /** 与 MC 放置后的方块更新一致：重算楼梯形状、栅栏/玻璃板/墙的连接 */
  finalize() {
    const updates: [number, string][] = [];
    for (const [k, id] of this.blocks) {
      const st = this.parsed[id];
      const shape = blockInfo(st.name).shape;
      if (shape !== "stairs" && shape !== "fence" && shape !== "pane" && shape !== "wall") continue;
      const [x, y, z] = unkey(k);
      const props = { ...st.props };
      if (shape === "stairs") props.shape = this.stairShape(x, y, z, st);
      else for (const d of DIRS) {
        const [dx, dz] = DIR_VEC[d];
        const c = this.connects(shape, st.name, this.get(x + dx, y, z + dz), d);
        if (shape === "wall") props[d] = c ? "low" : "none"; else props[d] = String(c);
      }
      if (shape === "wall") props.up = "true";
      const next = formatState({ name: st.name, props });
      if (next !== this.palette[id]) updates.push([k, next]);
    }
    for (const [k, s] of updates) this.blocks.set(k, this.stateId(s));
  }

  private connects(shape: string, name: string, nb: BlockState | undefined, towards: Dir): boolean {
    if (!nb) return false;
    const ns = blockInfo(nb.name).shape;
    if (isOpaqueCube(nb.name, nb.props)) return true;
    if (shape === "fence") {
      if (ns === "fence_gate") return true;
      // 木栅栏互连，下界砖栅栏只连同类
      return ns === "fence" && (nb.name === "nether_brick_fence") === (name === "nether_brick_fence");
    }
    if (shape === "pane") return ns === "pane" || ns === "wall";
    if (shape === "wall") return ns === "wall" || ns === "pane" || ns === "fence_gate";
    return false;
  }

  // 移植自 MC StairBlock.getStairsShape
  private stairShape(x: number, y: number, z: number, st: BlockState): string {
    const facing = st.props.facing as Dir, half = st.props.half;
    const at = (d: Dir) => { const [dx, dz] = DIR_VEC[d]; return this.get(x + dx, y, z + dz); };
    const isStair = (b?: BlockState) => !!b && blockInfo(b.name).shape === "stairs";
    const axis = (d: Dir) => (d === "east" || d === "west" ? "x" : "z");
    const canTake = (face: Dir) => { const n = at(face); return !isStair(n) || n!.props.facing !== facing || n!.props.half !== half; };
    const back = at(facing);
    if (isStair(back) && back!.props.half === half) {
      const d1 = back!.props.facing as Dir;
      if (axis(d1) !== axis(facing) && canTake(OPPOSITE[d1])) return d1 === CCW[facing] ? "outer_left" : "outer_right";
    }
    const front = at(OPPOSITE[facing]);
    if (isStair(front) && front!.props.half === half) {
      const d2 = front!.props.facing as Dir;
      if (axis(d2) !== axis(facing) && canTake(d2)) return d2 === CCW[facing] ? "inner_left" : "inner_right";
    }
    return "straight";
  }

  toModel(): ModelData {
    // 只输出被引用的 palette，并按坐标排序保证可复现
    const keys = [...this.blocks.keys()].sort((a, b) => a - b);
    const used = new Map<number, number>(); const palette: string[] = [];
    const xyz = new Int16Array(keys.length * 3), pal = new Uint16Array(keys.length);
    keys.forEach((k, i) => {
      const id = this.blocks.get(k)!;
      let p = used.get(id);
      if (p === undefined) { p = palette.length; palette.push(this.palette[id]); used.set(id, p); }
      const [x, y, z] = unkey(k);
      xyz[i * 3] = x; xyz[i * 3 + 1] = y; xyz[i * 3 + 2] = z; pal[i] = p;
    });
    const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
    return {
      format: "voxelcraft-model@1", palette, count: keys.length,
      bounds: this.bounds() ?? { min: [0, 0, 0], max: [0, 0, 0] }, xyz: b64(xyz), pal: b64(pal),
    };
  }

  static fromModel(m: ModelData): VoxelWorld {
    const w = new VoxelWorld();
    const xyz = new Int16Array(new Uint8Array(Buffer.from(m.xyz, "base64")).buffer);
    const pal = new Uint16Array(new Uint8Array(Buffer.from(m.pal, "base64")).buffer);
    for (let i = 0; i < pal.length; i++) w.set(xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2], m.palette[pal[i]]);
    return w;
  }
}
