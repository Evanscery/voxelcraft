import { describe, expect, it } from "vitest";
import { mesh } from "../src/render/page/mesher.js";
import { buildAtlas } from "../src/render/atlas.js";
import { bakeState } from "../src/render/models.js";

// 用真实的原版资源（需先下载 1.21.1 资源）把几种方块烘焙后网格化
function run(blocks: [number, number, number, string][]) {
  const palette = [...new Set(blocks.map(b => b[3]))];
  const a = buildAtlas(palette);
  const m = mesh({ xyz: new Int16Array(blocks.flatMap(b => b.slice(0, 3) as number[])), pal: new Uint16Array(blocks.map(b => palette.indexOf(b[3]))), specs: a.specs, tiles: a.tiles, atlasSize: a.atlasSize });
  const faces = (l: "opaque" | "cutout" | "translucent" | "glow") => m[l].index.length / 6;
  return { m, a, faces, palette };
}

describe("原版模型烘焙", () => {
  it("楼梯 11 个面，栅栏按连接选择 multipart", () => {
    expect(bakeState("oak_stairs", { facing: "east", half: "bottom", shape: "straight" })!.quads.length).toBe(11);
    const post = bakeState("oak_fence", { north: "false", east: "false", south: "false", west: "false" })!.quads.length;
    const two = bakeState("oak_fence", { north: "true", east: "false", south: "true", west: "false" })!.quads.length;
    expect(two).toBeGreaterThan(post);
  });
  it("楼梯 y 旋转：facing=south 时高台阶在南半边", () => {
    const q = bakeState("oak_stairs", { facing: "south", half: "bottom", shape: "straight" })!.quads;
    const upTop = q.filter(x => x.n[1] > 0.9 && x.p[1] > 0.99);
    const zs = upTop.flatMap(x => [x.p[2], x.p[5], x.p[8], x.p[11]]);
    expect(Math.min(...zs)).toBeCloseTo(0.5);
    expect(Math.max(...zs)).toBeCloseTo(1);
  });
});

describe("mesher", () => {
  it("相邻完整不透明方块之间的面被剔除", () => {
    expect(run([[0, 0, 0, "stone"]]).faces("opaque")).toBe(6);
    expect(run([[0, 0, 0, "stone"], [1, 0, 0, "stone"]]).faces("opaque")).toBe(10);
  });
  it("草方块：叠加层进入镂空层；Better Grass 时斜坡侧面不画叠加层", () => {
    const single = run([[0, 0, 0, "grass_block[snowy=false]"]]);
    expect(single.faces("cutout")).toBe(4); // 四个侧面叠加层
    // (0,1,0) 的东侧面露出且斜下方 (1,0,0) 是草 → 该面的叠加层被省略
    const slope = run([[0, 0, 0, "grass_block[snowy=false]"], [0, 1, 0, "grass_block[snowy=false]"], [1, 0, 0, "grass_block[snowy=false]"]]);
    expect(slope.faces("cutout")).toBeLessThan(4 + 4 + 3);
  });
  it("告示牌等方块实体有近似几何，不会是空的", () => {
    expect(run([[0, 0, 0, "oak_sign[rotation=4]"]]).faces("opaque")).toBeGreaterThan(6);
  });
});

describe("发光方块", () => {
  it("灯、萤石进 glow 层（不做 AO）并登记点光；熄灭的红石灯不发光", () => {
    const { m, a, palette } = run([[0, 0, 0, "glowstone"], [1, 0, 0, "stone"], [3, 0, 0, "lantern[hanging=true]"], [5, 0, 0, "redstone_lamp[lit=false]"]]);
    expect(a.specs[palette.indexOf("glowstone")].glow).toBe(1);
    expect(a.specs[palette.indexOf("redstone_lamp[lit=false]")].glow).toBeUndefined();
    expect(m.glow.index.length).toBeGreaterThan(0);
    expect(m.lights.length).toBe(8);
    expect([...m.glow.color].every(c => c === 1)).toBe(true);
  });
});
