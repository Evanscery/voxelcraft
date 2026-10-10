import { describe, expect, it } from "vitest";
import { Dsl } from "../src/dsl/index.js";
import { analyze } from "../src/analyze/checks.js";
import { cells, ring, toShape, type Footprint } from "../src/dsl/shape.js";

const mk = () => new Dsl({ isKnown: () => true, suggest: () => [] });
const keySet = (cs: [number, number][]) => new Set(cs.map(([x, z]) => `${x},${z}`));
const DIRV: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

describe("多边形平面", () => {
  it("八角形：格集合在 90° 旋转与镜像下不变，边界格 4 连通闭环", () => {
    for (const r of [4.5, 6, 7.5, 10]) {
      const s = toShape({ regular: { center: [0, 0], r, sides: 8 } }), cs = cells(s), set = keySet(cs);
      for (const [x, z] of cs) {
        expect(set.has(`${-z},${x}`)).toBe(true); // 旋转 90°
        expect(set.has(`${-x},${z}`)).toBe(true); // 镜像
        expect(set.has(`${z},${x}`)).toBe(true); // 对角镜像
      }
      // 边界格每个都至少有 2 个边界格 4/8 邻居（闭环），且 4 连通无缺口：从任一格出发 8 邻接可走遍
      const rc = ring(s, cs), rs = keySet(rc), seen = new Set<string>([`${rc[0][0]},${rc[0][1]}`]), q = [rc[0]];
      while (q.length) {
        const [x, z] = q.pop()!;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const k = `${x + dx},${z + dz}`;
          if (rs.has(k) && !seen.has(k)) { seen.add(k); q.push([x + dx, z + dz]); }
        }
      }
      expect(seen.size).toBe(rc.length);
    }
  });
  it("六角形：南北、东西镜像不变，南北两条边水平", () => {
    const s = toShape({ regular: { center: [0, 0], r: 7, sides: 6 } }), cs = cells(s), set = keySet(cs);
    for (const [x, z] of cs) { expect(set.has(`${-x},${z}`)).toBe(true); expect(set.has(`${x},${-z}`)).toBe(true); }
    const maxZ = Math.max(...cs.map(c => c[1]));
    expect(cs.filter(c => c[1] === maxZ).length).toBeGreaterThan(3); // 平边而不是尖角
  });
  it("围墙：斜边阶梯状不漏缝（墙内外 4 连通不相通），门开在指定边并朝外", () => {
    const b = mk(), fp: Footprint = { regular: { center: [0, 0], r: 7, sides: 8 } };
    b.walls({ fp, y: 0, height: 4, block: "stone_bricks", corners: "spruce_log", windows: { width: 1, height: 2 }, door: { edge: 1, block: "oak_door" } });
    const info = b.footprint(fp);
    // 门在第 1 条边的中点附近、朝外
    const e = info.edges[1];
    let door: [number, number] | null = null;
    for (const [x, z] of info.ring) if (b.world.get(x, 0, z)?.name === "oak_door") door = [x, z];
    expect(door).not.toBeNull();
    expect(b.world.get(door![0], 0, door![1])?.props.facing).toBe({ north: "south", south: "north", east: "west", west: "east" }[e.out]);
    expect(Math.hypot(door![0] - e.mid[0], door![1] - e.mid[1])).toBeLessThan(1.5);
    // y=3（窗与门以上）一层：从中心 4 连通泛洪不能走出 bbox
    const [[x1, z1], [x2, z2]] = info.bbox, seen = new Set(["0,0"]), q: [number, number][] = [[0, 0]];
    while (q.length) {
      const [x, z] = q.pop()!;
      expect(x > x1 - 1 && x < x2 + 1 && z > z1 - 1 && z < z2 + 1).toBe(true);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x + dx},${z + dz}`;
        if (!seen.has(k) && !b.world.get(x + dx, 3, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); }
      }
    }
    // 角柱竖放
    expect(info.corners.every(([x, z]) => b.world.get(x, 2, z)?.props.axis === "y")).toBe(true);
  });
  it("多边形屋顶：完全覆盖平面无漏洞，屋面楼梯朝向屋顶中心（朝外的低边），顶部有宝珠", () => {
    for (const sides of [6, 8]) {
      const b = mk(), fp: Footprint = { regular: { center: [0, 0], r: 6, sides } };
      b.walls({ fp, y: 0, height: 4, block: "stone_bricks" });
      const r = b.roof({ footprint: fp, y: 4, type: "pyramid", overhang: 2, pitch: 0.9, material: "dark_oak", finial: ["gold_block", "lightning_rod"] }) as { peakY: number };
      const info = b.footprint(fp), roofTop = (x: number, z: number) => { let t = -1; for (let y = 0; y <= r.peakY; y++) if (b.world.get(x, y, z)?.name.startsWith("dark_oak")) t = y; return t; };
      for (const [x, z] of info.cells) expect(roofTop(x, z), `${sides} 边形 (${x},${z}) 上方没有屋面`).toBeGreaterThanOrEqual(0);
      // 墙线（边界格）处屋面不低于 y，出檐格才低于 y
      for (const [x, z] of info.ring) expect(roofTop(x, z), `${sides} 边形墙线 (${x},${z})`).toBeGreaterThanOrEqual(4);
      let stairs = 0;
      for (let x = -10; x <= 10; x++) for (let z = -10; z <= 10; z++) for (let y = 3; y <= r.peakY; y++) {
        const s = b.world.get(x, y, z);
        if (!s || !s.name.endsWith("_stairs") || s.props.half === "top") continue;
        const v = DIRV[s.props.facing];
        stairs++;
        expect(v[0] * -x + v[1] * -z, `(${x},${y},${z}) facing ${s.props.facing}`).toBeGreaterThanOrEqual(0);
      }
      expect(stairs).toBeGreaterThan(20);
      expect(b.world.get(0, r.peakY, 0)?.name).toBe("lightning_rod");
      expect(analyze(b).floating.blocks).toBe(0);
    }
  });
  it("屋顶相交：低屋顶不覆盖已存在的高屋面", () => {
    const b = mk();
    b.roof({ footprint: { regular: { center: [0, 0], r: 6, sides: 8 } }, y: 10, type: "pyramid", overhang: 1, material: "dark_oak" });
    const before = b.world.get(0, 10, 0)?.name ?? null;
    b.roof({ rect: [[-3, -3], [3, 3]], y: 6, type: "hip", overhang: 1, material: "oak" });
    // 八角屋顶下方的低屋顶格被跳过：在八角屋顶格上方/同格不出现 oak
    expect(b.world.get(0, 10, 0)?.name ?? null).toBe(before);
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y <= 20; y++) expect(b.world.get(x, y, z)?.name.startsWith("oak")).not.toBe(true);
  });
  it("楼板/台基/环柱/栏杆接受多边形", () => {
    const b = mk(), fp: Footprint = { regular: { center: [0, 0], r: 5, sides: 6 } };
    b.terrain({ rect: [[-8, -8], [8, 8]], height: 2, surface: "grass_block" });
    b.foundation({ fp, top: 4, block: "cobblestone" });
    b.deck({ fp, y: 5, block: "spruce_planks", pattern: "border", alt: "stripped_spruce_log", railing: "spruce_fence" });
    const ps = b.ringPillars({ fp, top: 9, block: "spruce_log" });
    expect(ps.length).toBe(6);
    const info = b.footprint(fp);
    for (const [x, z] of info.cells) expect(b.world.get(x, 3, z)?.name).toBe("cobblestone");
    expect(info.ring.filter(([x, z]) => b.world.get(x, 6, z)?.name === "spruce_fence" || b.world.get(x, 6, z)?.name === "spruce_log").length).toBe(info.ring.length);
    expect(analyze(b).floating.blocks).toBe(0);
  });
  it("圆塔开窗：按 count 等角度开在四个正方向，左右对称", () => {
    const b = mk();
    b.walls({ fp: b.circle([0, 0], 5), y: 0, height: 4, block: "stone", windows: { width: 1, height: 2, count: 4 } });
    const glass = [...Array(11)].flatMap((_, i) => [...Array(11)].map((_, j) => [i - 5, j - 5] as [number, number])).filter(([x, z]) => b.world.get(x, 1, z)?.name === "glass");
    expect(glass.length).toBeGreaterThanOrEqual(4);
    for (const [x, z] of glass) expect(b.world.get(-x, 1, z)?.name).toBe("glass");
    expect(glass.some(([x, z]) => x === 5 && z === 0)).toBe(true);
    expect(glass.some(([x, z]) => x === 0 && z === -5)).toBe(true);
  });
});
