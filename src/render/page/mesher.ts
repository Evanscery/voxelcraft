// 浏览器端网格生成：每个方块状态已在 Node 端烘焙为四边形（原版模型），这里只做实例化 + 面剔除 + 顶点 AO + Better Grass。
import { QUAD_STRIDE, type PageSpec, type TileRect } from "../spec.js";

export interface MeshInput {
  xyz: Int16Array; pal: Uint16Array; specs: PageSpec[]; tiles: TileRect[]; atlasSize: [number, number];
  /** 只画满足条件的方块（剖面用） */
  filter?: (x: number, y: number, z: number) => boolean;
}
export interface MeshBuffers { position: Float32Array; normal: Float32Array; uv: Float32Array; color: Float32Array; index: Uint32Array }
export type MeshOut = Record<"opaque" | "cutout" | "translucent" | "glow", MeshBuffers> & {
  /** 发光方块的位置与亮度：x, y, z, glow 四个一组（场景里据此加点光） */
  lights: Float32Array;
};

// FACES 顺序与 geometry.ts 一致：down up north south west east
const DIR = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];
// AO 适度即可：过强时单角遮挡会在面上插值出明显的三角形暗纹
const AO_LEVEL = [0.58, 0.74, 0.88, 1];
const K = (x: number, y: number, z: number) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);

export function mesh(inp: MeshInput): MeshOut {
  const { xyz, pal, specs } = inp;
  const grid = new Map<number, number>();
  for (let i = 0; i < pal.length; i++) {
    const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
    if (inp.filter && !inp.filter(x, y, z)) continue;
    grid.set(K(x, y, z), pal[i]);
  }
  const occ = (x: number, y: number, z: number) => { const p = grid.get(K(x, y, z)); return p !== undefined && specs[p].full; };
  const out = { opaque: new Buf(), cutout: new Buf(), translucent: new Buf(), glow: new Buf() };
  const lights: number[] = [];
  const [AW, AH] = inp.atlasSize;
  const tiles = inp.tiles;

  for (const [k, p] of grid) {
    const z = (k % 4096) - 2048, y = (Math.floor(k / 4096) % 4096) - 2048, x = Math.floor(k / 4096 / 4096) - 2048;
    const s = specs[p], q = s.q;
    if (s.glow) lights.push(x + 0.5, y + 0.5, z + 0.5, s.glow);
    // Better Grass：侧面斜下方也是草方块时，侧面画成草顶（并去掉叠加层）
    const betterSide = (d: number[]) => { const b = grid.get(K(x + d[0], y - 1, z + d[2])); return b !== undefined && specs[b].grassTop !== undefined; };
    for (let o = 0; o < q.length; o += QUAD_STRIDE) {
      const cull = q[o + 23], alpha = q[o + 25] === 1;
      let tile = q[o + 24];
      if (cull >= 0) {
        const d = DIR[cull], nx = x + d[0], ny = y + d[1], nz = z + d[2];
        if (occ(nx, ny, nz)) continue;
        if (s.merge) { const nb = grid.get(K(nx, ny, nz)); if (nb !== undefined && specs[nb].merge === s.merge) continue; }
        if (s.grassTop !== undefined && cull >= 2 && betterSide(d)) {
          if (alpha) continue;
          tile = s.grassTop;
        }
      }
      const layer = s.glow ? out.glow : s.layer === "translucent" ? out.translucent : alpha || s.layer === "cutout" ? out.cutout : out.opaque;
      // 换贴图时按格子偏移平移 uv
      const t0 = tiles[q[o + 24]], t1 = tiles[tile], du = (t1.cx - t0.cx) / AW, dv = -(t1.cy - t0.cy) / AH;
      const base = layer.vcount;
      const aos = [3, 3, 3, 3];
      if (cull >= 0) {
        const d = DIR[cull], axis = d[0] ? 0 : d[1] ? 1 : 2, ta = (axis + 1) % 3, tb = (axis + 2) % 3;
        const ox = x + d[0], oy = y + d[1], oz = z + d[2];
        for (let v = 0; v < 4; v++) {
          const pa = q[o + v * 3 + ta], pb = q[o + v * 3 + tb];
          const d1 = [0, 0, 0], d2 = [0, 0, 0];
          d1[ta] = pa < 0.5 ? -1 : 1; d2[tb] = pb < 0.5 ? -1 : 1;
          const s1 = occ(ox + d1[0], oy + d1[1], oz + d1[2]) ? 1 : 0, s2 = occ(ox + d2[0], oy + d2[1], oz + d2[2]) ? 1 : 0;
          const cn = occ(ox + d1[0] + d2[0], oy + d1[1] + d2[1], oz + d1[2] + d2[2]) ? 1 : 0;
          aos[v] = s1 && s2 ? 0 : 3 - (s1 + s2 + cn);
        }
      }
      for (let v = 0; v < 4; v++) {
        layer.pos.push(x + q[o + v * 3], y + q[o + v * 3 + 1], z + q[o + v * 3 + 2]);
        layer.nor.push(q[o + 20], q[o + 21], q[o + 22]);
        layer.uv.push(q[o + 12 + v * 2] + du, q[o + 13 + v * 2] + dv);
        const a = s.glow ? 1 : AO_LEVEL[aos[v]]; layer.col.push(a, a, a);
      }
      layer.vcount += 4;
      // 按 AO 选对角线，避免各向异性的明暗条纹
      if (aos[0] + aos[2] >= aos[1] + aos[3]) layer.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else layer.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    }
  }
  return { opaque: out.opaque.done(), cutout: out.cutout.done(), translucent: out.translucent.done(), glow: out.glow.done(), lights: new Float32Array(lights) };
}

class Buf {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = []; vcount = 0;
  done(): MeshBuffers {
    return { position: new Float32Array(this.pos), normal: new Float32Array(this.nor), uv: new Float32Array(this.uv), color: new Float32Array(this.col), index: new Uint32Array(this.idx) };
  }
}
