// 浏览器端网格生成：方块 → 元素盒子（MC 模型风格，单位 1/16）→ 面剔除 + 顶点 AO → 三组缓冲（不透明/镂空/半透明）。
import type { PageSpec, TileRect } from "../atlas.js";

type Face = "up" | "down" | "north" | "south" | "east" | "west";
type Dir = "north" | "east" | "south" | "west";
interface Elem { from: number[]; to: number[]; faces?: Face[]; rot?: Partial<Record<Face, boolean>>; tile?: number }

export interface MeshInput {
  xyz: Int16Array; pal: Uint16Array; specs: PageSpec[]; tiles: TileRect[]; atlasSize: [number, number];
  /** 只画满足条件的方块（剖面用） */
  filter?: (x: number, y: number, z: number) => boolean;
}
export interface MeshBuffers { position: Float32Array; normal: Float32Array; uv: Float32Array; color: Float32Array; index: Uint32Array }
export type MeshOut = Record<"opaque" | "cutout" | "translucent", MeshBuffers>;

const NORMAL: Record<Face, number[]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };
// 每个面的两条切向轴（a×b = 法线），用于生成逆时针四边形
const TAN: Record<Face, [number, number]> = { up: [2, 0], down: [0, 2], south: [0, 1], north: [1, 0], east: [1, 2], west: [2, 1] };
const ALL: Face[] = ["up", "down", "north", "south", "east", "west"];
// AO 适度即可：过强时单角遮挡会在面上插值出明显的三角形暗纹
const AO_LEVEL = [0.58, 0.74, 0.88, 1];

const K = (x: number, y: number, z: number) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);

export function mesh(inp: MeshInput): MeshOut {
  const { xyz, pal, specs } = inp;
  const n = pal.length;
  const grid = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
    if (inp.filter && !inp.filter(x, y, z)) continue;
    grid.set(K(x, y, z), pal[i]);
  }
  const opaqueCube = specs.map(s => s.layer === "opaque" && (s.shape === "cube" || s.shape === "axis" || (s.shape === "slab" && s.props.type === "double")));
  const occ = (x: number, y: number, z: number) => { const p = grid.get(K(x, y, z)); return p !== undefined && opaqueCube[p]; };
  // 树叶/水/玻璃类：与同类相邻的面互相剔除
  const merges = specs.map(s => s.shape === "leaves" || s.shape === "water" || (s.shape === "cube" && s.layer !== "opaque"));
  const sameKind = (x: number, y: number, z: number, p: number) => {
    const q = grid.get(K(x, y, z));
    return q !== undefined && merges[p] && specs[q].shape === specs[p].shape && specs[q].layer === specs[p].layer;
  };

  const out = { opaque: new Buf(), cutout: new Buf(), translucent: new Buf() };
  const [AW, AH] = inp.atlasSize;

  for (const [k, p] of grid) {
    const z = (k % 4096) - 2048, y = (Math.floor(k / 4096) % 4096) - 2048, x = Math.floor(k / 4096 / 4096) - 2048;
    const s = specs[p];
    const buf = out[s.layer as keyof typeof out];
    const els = elements(s, (d: Dir) => {
      const [dx, dz] = d === "north" ? [0, -1] : d === "south" ? [0, 1] : d === "east" ? [1, 0] : [-1, 0];
      return grid.get(K(x + dx, y, z + dz));
    }, grid.get(K(x, y + 1, z)) !== undefined && specs[grid.get(K(x, y + 1, z))!].shape === "water");
    for (const e of els) {
      if (e.from === CROSS) { crossQuads(buf, x, y, z, e, s, inp.tiles, AW, AH); continue; }
      for (const f of e.faces ?? ALL) {
        const nv = NORMAL[f];
        const axis = nv[0] ? 0 : nv[1] ? 1 : 2, pos = nv[axis] > 0 ? e.to[axis] : e.from[axis];
        const onBoundary = pos === (nv[axis] > 0 ? 16 : 0);
        if (onBoundary) {
          const nx = x + nv[0], ny = y + nv[1], nz = z + nv[2];
          if (occ(nx, ny, nz) || sameKind(nx, ny, nz, p)) continue;
        }
        // Better Grass：草坡上侧面下方斜邻也是草方块时，侧面也画成草（避免草坡出现一圈圈土色等高线）
        let tileIdx = e.tile ?? s.faces[f];
        if (s.grassy && f !== "up" && f !== "down") {
          const q = grid.get(K(x + nv[0], y - 1, z + nv[2]));
          if (q !== undefined && specs[q].grassy) tileIdx = s.faces.up;
        }
        const tile = inp.tiles[tileIdx];
        face(buf, x, y, z, e, f, tile, AW, AH, onBoundary ? occ : null, !!e.rot?.[f]);
      }
    }
  }
  return { opaque: out.opaque.done(), cutout: out.cutout.done(), translucent: out.translucent.done() };
}

const CROSS = [-1];

function face(b: Buf, x: number, y: number, z: number, e: Elem, f: Face, tile: TileRect, AW: number, AH: number,
  occ: ((x: number, y: number, z: number) => boolean) | null, rot: boolean) {
  const nv = NORMAL[f], [ta, tb] = TAN[f];
  const axis = nv[0] ? 0 : nv[1] ? 1 : 2;
  const corners: number[][] = [];
  for (const [ia, ib] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const c = [0, 0, 0];
    c[axis] = nv[axis] > 0 ? e.to[axis] : e.from[axis];
    c[ta] = ia ? e.to[ta] : e.from[ta];
    c[tb] = ib ? e.to[tb] : e.from[tb];
    corners.push(c);
  }
  const aos = corners.map(c => {
    if (!occ) return 3;
    const ox = x + nv[0], oy = y + nv[1], oz = z + nv[2];
    const sa = c[ta] < 8 ? -1 : 1, sb = c[tb] < 8 ? -1 : 1;
    const d1 = [0, 0, 0], d2 = [0, 0, 0]; d1[ta] = sa; d2[tb] = sb;
    const s1 = occ(ox + d1[0], oy + d1[1], oz + d1[2]) ? 1 : 0, s2 = occ(ox + d2[0], oy + d2[1], oz + d2[2]) ? 1 : 0;
    const cn = occ(ox + d1[0] + d2[0], oy + d1[1] + d2[1], oz + d1[2] + d2[2]) ? 1 : 0;
    return s1 && s2 ? 0 : 3 - (s1 + s2 + cn);
  });
  const base = b.vcount;
  for (let i = 0; i < 4; i++) {
    const c = corners[i];
    let [u, v] = uvFor(f, c);
    if (rot) [u, v] = [16 - v, u];
    b.pos.push(x + c[0] / 16, y + c[1] / 16, z + c[2] / 16);
    b.nor.push(nv[0], nv[1], nv[2]);
    b.uv.push((tile.cx + 8 + u) / AW, 1 - (tile.cy + 8 + v) / AH);
    const a = AO_LEVEL[aos[i]]; b.col.push(a, a, a);
  }
  b.vcount += 4;
  // 按 AO 选对角线，避免各向异性的明暗条纹
  if (aos[0] + aos[2] >= aos[1] + aos[3]) b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  else b.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
}

function uvFor(f: Face, c: number[]): [number, number] {
  const [px, py, pz] = c;
  switch (f) {
    case "up": return [px, pz];
    case "down": return [px, 16 - pz];
    case "north": return [16 - px, 16 - py];
    case "south": return [px, 16 - py];
    case "west": return [pz, 16 - py];
    default: return [16 - pz, 16 - py];
  }
}

function crossQuads(b: Buf, x: number, y: number, z: number, e: Elem, s: PageSpec, tiles: TileRect[], AW: number, AH: number) {
  const tile = tiles[s.faces.north];
  const w = e.to[0]; // 复用 to[0] 表示半宽（1/16）
  const h = e.to[1];
  const lo = 8 - w, hi = 8 + w;
  const planes = [[[lo, lo], [hi, hi]], [[lo, hi], [hi, lo]]];
  for (const [[ax, az], [bx, bz]] of planes) {
    for (const flip of [false, true]) {
      const base = b.vcount;
      const pts = [[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]];
      const nx = bz - az, nz = -(bx - ax), len = Math.hypot(nx, nz) || 1;
      pts.forEach((p, i) => {
        b.pos.push(x + p[0] / 16, y + p[1] / 16, z + p[2] / 16);
        b.nor.push(0, 1, 0); // 植物用朝上的法线，光照更柔和
        const u = i === 0 || i === 3 ? 8 - w : 8 + w, v = 16 - p[1];
        b.uv.push((tile.cx + 8 + u) / AW, 1 - (tile.cy + 8 + v) / AH);
        b.col.push(1, 1, 1);
      });
      void nx; void nz; void len;
      b.vcount += 4;
      if (flip) b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      else b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
}

const QUAD: Record<string, [number, number, number, number]> = { NW: [0, 8, 0, 8], NE: [8, 16, 0, 8], SW: [0, 8, 8, 16], SE: [8, 16, 8, 16] };
const DIR_Q: Record<Dir, string[]> = { north: ["NW", "NE"], south: ["SW", "SE"], east: ["NE", "SE"], west: ["NW", "SW"] };
const CCW: Record<Dir, Dir> = { north: "west", west: "south", south: "east", east: "north" };
const CW: Record<Dir, Dir> = { north: "east", east: "south", south: "west", west: "north" };
const OPP: Record<Dir, Dir> = { north: "south", south: "north", east: "west", west: "east" };
const inter = (a: string[], b: string[]) => a.filter(q => b.includes(q));

function elements(s: PageSpec, nb: (d: Dir) => number | undefined, waterAbove: boolean): Elem[] {
  const P = s.props;
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Elem> = {}): Elem => ({ from: [x0, y0, z0], to: [x1, y1, z1], ...extra });
  switch (s.shape) {
    case "slab":
      if (P.type === "double") return [box(0, 0, 0, 16, 16, 16)];
      return P.type === "top" ? [box(0, 8, 0, 16, 16, 16)] : [box(0, 0, 0, 16, 8, 16)];
    case "stairs": {
      const f = (P.facing ?? "north") as Dir, top = P.half === "top", sh = P.shape ?? "straight";
      let qs = DIR_Q[f];
      if (sh === "outer_left") qs = inter(DIR_Q[f], DIR_Q[CCW[f]]);
      else if (sh === "outer_right") qs = inter(DIR_Q[f], DIR_Q[CW[f]]);
      else if (sh === "inner_left") qs = [...DIR_Q[f], ...inter(DIR_Q[OPP[f]], DIR_Q[CCW[f]])];
      else if (sh === "inner_right") qs = [...DIR_Q[f], ...inter(DIR_Q[OPP[f]], DIR_Q[CW[f]])];
      const [sy0, sy1, qy0, qy1] = top ? [8, 16, 0, 8] : [0, 8, 8, 16];
      return [box(0, sy0, 0, 16, sy1, 16), ...qs.map(q => { const [x0, x1, z0, z1] = QUAD[q]; return box(x0, qy0, z0, x1, qy1, z1); })];
    }
    case "fence": case "wall": case "pane": {
      const [pw, arm, a0, a1] = s.shape === "fence" ? [2, 2, 0, 0] : s.shape === "wall" ? [4, 3, 0, 14] : [1, 1, 0, 16];
      const els: Elem[] = [box(8 - pw, 0, 8 - pw, 8 + pw, s.shape === "wall" ? 16 : 16, 8 + pw)];
      const conn = (d: Dir) => P[d] === "true" || P[d] === "low" || P[d] === "tall";
      const heights = s.shape === "fence" ? [[6, 9], [12, 15]] : [[a0, a1]];
      const aw = s.shape === "fence" ? 1 : arm;
      for (const d of ["north", "south", "east", "west"] as Dir[]) {
        if (!conn(d)) continue;
        for (const [h0, h1] of heights) {
          if (d === "north") els.push(box(8 - aw, h0, 0, 8 + aw, h1, 8 - pw));
          if (d === "south") els.push(box(8 - aw, h0, 8 + pw, 8 + aw, h1, 16));
          if (d === "west") els.push(box(0, h0, 8 - aw, 8 - pw, h1, 8 + aw));
          if (d === "east") els.push(box(8 + pw, h0, 8 - aw, 16, h1, 8 + aw));
        }
      }
      return els;
    }
    case "fence_gate": {
      const alongX = P.facing === "north" || P.facing === "south";
      return alongX ? [box(0, 5, 7, 2, 16, 9), box(14, 5, 7, 16, 16, 9), box(2, 6, 7, 14, 9, 9), box(2, 12, 7, 14, 15, 9)]
        : [box(7, 5, 0, 9, 16, 2), box(7, 5, 14, 9, 16, 16), box(7, 6, 2, 9, 9, 14), box(7, 12, 2, 9, 15, 14)];
    }
    case "trapdoor": {
      if (P.open === "true") {
        const f = P.facing;
        return [f === "north" ? box(0, 0, 13, 16, 16, 16) : f === "south" ? box(0, 0, 0, 16, 16, 3) : f === "west" ? box(13, 0, 0, 16, 16, 16) : box(0, 0, 0, 3, 16, 16)];
      }
      return [P.half === "top" ? box(0, 13, 0, 16, 16, 16) : box(0, 0, 0, 16, 3, 16)];
    }
    case "door": {
      const f = P.facing, tile = P.half === "upper" ? s.faces.up : s.faces.north;
      const e = f === "north" ? box(0, 0, 13, 16, 16, 16) : f === "south" ? box(0, 0, 0, 16, 16, 3) : f === "west" ? box(13, 0, 0, 16, 16, 16) : box(0, 0, 0, 3, 16, 16);
      return [{ ...e, tile }];
    }
    case "carpet": return [box(0, 0, 0, 16, 1, 16)];
    case "lantern": {
      const o = P.hanging === "true" ? 1 : 0;
      return [box(5, o, 5, 11, 7 + o, 11), box(6, 7 + o, 6, 10, 9 + o, 10)];
    }
    case "torch": return [box(7, 0, 7, 9, 10, 9)];
    case "chain": return [{ from: CROSS, to: [1.5, 16, 0] }];
    case "cross": return [{ from: CROSS, to: [8, 16, 0] }];
    case "water": return [box(0, 0, 0, 16, waterAbove ? 16 : 14, 16)];
    case "fallback": return [box(3, 0, 3, 13, 10, 13)];
    case "axis": {
      const a = P.axis ?? "y";
      const rot: Partial<Record<Face, boolean>> = a === "x" ? { north: true, south: true, up: true, down: true } : a === "z" ? { east: true, west: true } : {};
      return [box(0, 0, 0, 16, 16, 16, { rot })];
    }
    default: return [box(0, 0, 0, 16, 16, 16)];
  }
}

class Buf {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = []; vcount = 0;
  done(): MeshBuffers {
    return { position: new Float32Array(this.pos), normal: new Float32Array(this.nor), uv: new Float32Array(this.uv), color: new Float32Array(this.col), index: new Uint32Array(this.idx) };
  }
}
