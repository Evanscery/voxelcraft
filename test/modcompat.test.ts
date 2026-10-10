import { afterEach, describe, expect, it } from "vitest";
import { formatState, parseState, transformProps } from "../src/core/state.js";
import { classify, clearBlockHints, isNaturalGround, registerBlockHints } from "../src/site/classify.js";
import { Dsl } from "../src/dsl/index.js";

afterEach(() => clearBlockHints());

describe("模组方块：命名空间", () => {
  it("解析/格式化往返，原版不带前缀、模组保留命名空间", () => {
    expect(parseState("minecraft:oak_log[axis=x]")).toEqual({ name: "oak_log", props: { axis: "x" } });
    expect(parseState("create:andesite_casing").name).toBe("create:andesite_casing");
    expect(parseState("tfc:rock/raw/granite").name).toBe("tfc:rock/raw/granite");
    for (const s of ["create:andesite_casing", "biomesoplenty:fir_log[axis=y]", "tfc:rock/raw/granite", "minecraft:stone"])
      expect(formatState(parseState(s))).toBe(s);
    expect(formatState(parseState("oak_planks"))).toBe("minecraft:oak_planks");
  });
  it("旋转对模组方块的 facing/axis 照常生效", () => {
    const st = parseState("create:shaft[axis=x]");
    expect(transformProps([0, -1, 1, 0], st.props).axis).toBe("z");
    const f = parseState("mod:thing[facing=north]");
    expect(transformProps([-1, 0, 0, -1], f.props).facing).toBe("south");
  });
});

describe("方块分类", () => {
  it("名字规则对模组方块同样有效", () => {
    expect(classify("biomesoplenty:fir_log")).toBe("log");
    expect(classify("biomesoplenty:fir_leaves")).toBe("leaves");
    expect(classify("tfc:rock/raw/granite")).toBe("ground");
    expect(classify("create:honey")).toBe("fluid");
    expect(classify("tconstruct:molten_iron")).toBe("fluid");
    expect(classify("create:andesite_casing")).toBe("solid");
    expect(classify("mod:fir_stairs")).toBe("solid");
    expect(classify("mod:paper_lantern")).toBe("nonsolid");
    expect(classify("water")).toBe("fluid");
    expect(classify("short_grass")).toBe("plant");
    expect(classify("nether_wart_block")).toBe("leaves");
    expect(classify("grass_block")).toBe("ground");
    expect(classify("spruce_planks")).toBe("solid");
  });
  it("扫描提供的 tags / 液体提示优先于名字", () => {
    registerBlockHints([["weird:block_a", { tags: ["minecraft:logs"] }], ["weird:goo", { fluid: "weird:goo" }], ["weird:loam", { tags: ["minecraft:dirt"] }]]);
    expect(classify("weird:block_a")).toBe("log");
    expect(classify("weird:goo")).toBe("fluid");
    expect(classify("weird:loam")).toBe("ground");
    expect(isNaturalGround("weird:goo")).toBe(false);
  });
  it("groundY 跳过模组树叶、停在模组岩石上；builder 不能自己放模组方块", () => {
    const b = new Dsl({ isKnown: n => !n.includes(":"), suggest: () => [] });
    b.preload([[0, 10, 0, "tfc:rock/raw/granite"], [0, 11, 0, "biomesoplenty:fir_leaves"], [0, 12, 0, "biomesoplenty:fir_leaves"]]);
    expect(b.groundY(0, 0)).toBe(10);
    b.set([1, 0, 0], "create:andesite_casing");
    expect(b.world.get(1, 0, 0)).toBeUndefined();
    expect(b.issues.some(i => i.type === "unknown_block")).toBe(true);
  });
});
