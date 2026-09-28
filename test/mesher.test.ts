import { describe, expect, it } from "vitest";
import { mesh } from "../src/render/page/mesher.js";
import type { PageSpec } from "../src/render/atlas.js";

const grass: PageSpec = { shape: "cube", layer: "opaque", props: {}, faces: { up: 0, down: 1, north: 2, south: 2, east: 2, west: 2 }, grassy: true };
const tiles = [{ cx: 0, cy: 0 }, { cx: 32, cy: 0 }, { cx: 64, cy: 0 }];
const run = (pts: number[][]) => mesh({ xyz: new Int16Array(pts.flat()), pal: new Uint16Array(pts.length), specs: [grass], tiles, atlasSize: [128, 32] });
// 一个面的 4 个顶点 u 坐标的最小值 → 所用贴图格
const tileOfQuad = (uv: Float32Array, q: number) => Math.floor((Math.min(uv[q * 8], uv[q * 8 + 2], uv[q * 8 + 4], uv[q * 8 + 6]) * 128) / 32);

describe("mesher", () => {
  it("相邻不透明方块之间的面被剔除", () => {
    expect(run([[0, 0, 0]]).opaque.index.length / 6).toBe(6);
    expect(run([[0, 0, 0], [1, 0, 0]]).opaque.index.length / 6).toBe(10);
  });
  it("Better Grass：草台阶的侧面在斜下方也是草时画成草顶贴图", () => {
    // (0,1,0) 的东侧面露出，斜下方 (1,0,0) 是草 → 用 up 贴图（格 0）；孤立一块时侧面仍用侧面贴图（格 2）
    const m = run([[0, 0, 0], [0, 1, 0], [1, 0, 0]]);
    const n = m.opaque.normal, faces = m.opaque.index.length / 6;
    let eastTile = -1;
    for (let q = 0; q < faces; q++) {
      const p = m.opaque.position;
      if (n[q * 12] === 1 && p[q * 12 + 1] >= 1) eastTile = tileOfQuad(m.opaque.uv, q);
    }
    expect(eastTile).toBe(0);
    const single = run([[0, 0, 0]]);
    let side = -1;
    for (let q = 0; q < 6; q++) if (single.opaque.normal[q * 12] === 1) side = tileOfQuad(single.opaque.uv, q);
    expect(side).toBe(2);
  });
});
