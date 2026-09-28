// 方块几何核心：把「元素盒子 + 面定义 + 元素旋转 + 模型旋转」烘焙成最终四边形。
// 原版模型（models.ts）与手写回退形状（shapes.ts）共用。坐标单位为 1/16 格（0..16）。
export type Face = "down" | "up" | "north" | "south" | "west" | "east";
export const FACES: Face[] = ["down", "up", "north", "south", "west", "east"];
export const FACE_VEC: Record<Face, [number, number, number]> = {
  down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0],
};

export interface RawQuad {
  /** 4 个顶点（逆时针，0..1 格） */
  p: number[];
  /** 4 个顶点的贴图坐标（0..16 贴图像素） */
  uv: number[];
  /** 贴图键（不含 block/ 前缀），如 "oak_planks" */
  tex: string;
  /** 染色（#rrggbb），null 表示不染色 */
  tint: string | null;
  /** 该面贴在方块边界上、朝向 cull 方向时，若邻居是完整不透明方块就剔除 */
  cull: Face | null;
  /** 旋转后的法线 */
  n: [number, number, number];
}

export interface FaceDef { tex: string; uv?: number[]; cull?: Face | null; tint?: string | null; rotation?: number }
export interface ElemRot { origin: number[]; axis: "x" | "y" | "z"; angle: number; rescale?: boolean }
export interface ModelRot { x?: number; y?: number; uvlock?: boolean }

// 各面在盒子上的四个角：按 (a,b) 切向组合，a×b = 法线，保证逆时针
const TAN: Record<Face, [number, number]> = { up: [2, 0], down: [0, 2], south: [0, 1], north: [1, 0], east: [1, 2], west: [2, 1] };

/** MC 默认 UV（未显式给 uv 时，由元素边界推出） */
function defaultUV(f: Face, from: number[], to: number[]): number[] {
  switch (f) {
    case "down": return [from[0], 16 - to[2], to[0], 16 - from[2]];
    case "up": return [from[0], from[2], to[0], to[2]];
    case "north": return [16 - to[0], 16 - to[1], 16 - from[0], 16 - from[1]];
    case "south": return [from[0], 16 - to[1], to[0], 16 - from[1]];
    case "west": return [from[2], 16 - to[1], to[2], 16 - from[1]];
    default: return [16 - to[2], 16 - to[1], 16 - from[2], 16 - from[1]];
  }
}

/** 某点在该面方向上的「贴图投影坐标」(s,t)：与 defaultUV 方向一致（s 增 → u 增，t 增 → v 增） */
function project(f: Face, p: number[]): [number, number] {
  const [x, y, z] = p;
  switch (f) {
    case "down": return [x, 16 - z];
    case "up": return [x, z];
    case "north": return [16 - x, 16 - y];
    case "south": return [x, 16 - y];
    case "west": return [z, 16 - y];
    default: return [16 - z, 16 - y];
  }
}

function rotAxis(p: number[], axis: "x" | "y" | "z", deg: number, o: number[]): number[] {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const x = p[0] - o[0], y = p[1] - o[1], z = p[2] - o[2];
  let q: number[];
  if (axis === "x") q = [x, y * c - z * s, y * s + z * c];
  else if (axis === "y") q = [x * c + z * s, y, -x * s + z * c];
  else q = [x * c - y * s, x * s + y * c, z];
  return [q[0] + o[0], q[1] + o[1], q[2] + o[2]];
}

/** MC 模型旋转：先绕 x（x=90 把北面转到下面），再绕 y（y=90 把东转到南，俯视顺时针） */
function modelRotate(p: number[], m?: ModelRot): number[] {
  if (!m) return p;
  let q = p;
  if (m.x) q = rotAxis(q, "x", -m.x, [8, 8, 8]);
  if (m.y) q = rotAxis(q, "y", -m.y, [8, 8, 8]);
  return q;
}

function dirOf(n: number[]): Face {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ay >= ax && ay >= az) return n[1] > 0 ? "up" : "down";
  if (ax >= az) return n[0] > 0 ? "east" : "west";
  return n[2] > 0 ? "south" : "north";
}

export function rotateFace(f: Face, m?: ModelRot): Face {
  if (!m || (!m.x && !m.y)) return f;
  const v = modelRotate(FACE_VEC[f].map(c => c * 8 + 8), m).map(c => c - 8);
  return dirOf(v);
}

/** 把一个元素盒子烘焙成四边形 */
export function boxQuads(from: number[], to: number[], faces: Partial<Record<Face, FaceDef>>, rot?: ElemRot, model?: ModelRot): RawQuad[] {
  const out: RawQuad[] = [];
  for (const f of FACES) {
    const fd = faces[f];
    if (!fd) continue;
    const n = FACE_VEC[f], axis = n[0] ? 0 : n[1] ? 1 : 2, [ta, tb] = TAN[f];
    let corners: number[][] = [];
    for (const [ia, ib] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const c = [0, 0, 0];
      c[axis] = n[axis] > 0 ? to[axis] : from[axis];
      c[ta] = ia ? to[ta] : from[ta];
      c[tb] = ib ? to[tb] : from[tb];
      corners.push(c);
    }
    // 贴图坐标：按元素内的相对位置映射到 uv 矩形，再按面旋转
    const uvr = fd.uv ?? defaultUV(f, from, to);
    const st = corners.map(c => project(f, c));
    const s0 = Math.min(...st.map(q => q[0])), s1 = Math.max(...st.map(q => q[0])), t0 = Math.min(...st.map(q => q[1])), t1 = Math.max(...st.map(q => q[1]));
    let uv = st.map(([s, t]) => {
      let a = s1 > s0 ? (s - s0) / (s1 - s0) : 0, b = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      for (let r = ((fd.rotation ?? 0) / 90) % 4; r > 0; r--) [a, b] = [b, 1 - a];
      return [uvr[0] + (uvr[2] - uvr[0]) * a, uvr[1] + (uvr[3] - uvr[1]) * b];
    });
    // 元素旋转（含 rescale）
    if (rot && rot.angle) {
      const k = rot.rescale ? 1 / Math.cos((Math.abs(rot.angle) * Math.PI) / 180) : 1;
      corners = corners.map(c => {
        let q = rotAxis(c, rot.axis, rot.angle, rot.origin);
        if (k !== 1) q = q.map((v, i) => (i === "xyz".indexOf(rot.axis) ? v : rot.origin[i] + (v - rot.origin[i]) * k));
        return q;
      });
    }
    const nv0 = rot && rot.angle ? rotAxis(n.map(c => c + 8), rot.axis, rot.angle, [8, 8, 8]).map(c => c - 8) : [...n];
    corners = corners.map(c => modelRotate(c, model));
    const nv = modelRotate(nv0.map(c => c + 8), model).map(c => c - 8);
    // uvlock：贴图跟随世界坐标，不随模型旋转
    if (model?.uvlock && (model.x || model.y)) {
      const fw = dirOf(nv);
      const ws = corners.map(c => project(fw, c));
      // 保持原面的贴图区域大小，按世界坐标投影重新定位
      uv = ws.map(([s, t]) => [s, t]);
    }
    const len = Math.hypot(nv[0], nv[1], nv[2]) || 1;
    out.push({
      p: corners.flatMap(c => c.map(v => v / 16)), uv: uv.flat(), tex: fd.tex, tint: fd.tint ?? null,
      cull: fd.cull ? rotateFace(fd.cull, model) : null, n: [nv[0] / len, nv[1] / len, nv[2] / len],
    });
  }
  return out;
}
