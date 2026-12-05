import { describe, expect, it } from "vitest";
import { FORMATS, formatForFile } from "../src/blueprint/registry.js";
import { bitsFor, packBits, unpackBits } from "../src/blueprint/litematic.js";
import { packShorts, unpackShorts } from "../src/blueprint/structurize.js";
import { billOfMaterials, diffExport, exportVolume } from "../src/blueprint/export.js";
import { readNbt, simplify } from "../src/blueprint/nbt.js";
import { AIR, decodeScan, emptyVolume, encodeScan, paletteId, scanFromBuffer, scanToBuffer, trimY, type Volume } from "../src/scan/format.js";
import { deriveSite } from "../src/site/site.js";
import { clearBlockHints } from "../src/site/classify.js";
import { VoxelWorld } from "../src/core/world.js";

/** 16×8×16 的小扫描：草地 + 模组岩石 + 一个水坑 + 一棵模组树 + 一个箱子方块实体 */
function fixture(): Volume {
  const v = emptyVolume({ name: "fx", origin: [100, 60, -200], size: [16, 8, 16], scanner: { id: "test" } });
  const set = (x: number, y: number, z: number, s: string) => { v.idx[(y * 16 + z) * 16 + x] = paletteId(v, s); };
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
    set(x, 0, z, "tfc:rock/raw/granite"); set(x, 1, z, "minecraft:dirt"); set(x, 2, z, "minecraft:grass_block[snowy=false]");
  }
  for (let x = 2; x < 5; x++) for (let z = 2; z < 5; z++) set(x, 2, z, "minecraft:water[level=0]");
  for (let y = 3; y < 6; y++) set(10, y, 10, "biomesoplenty:fir_log[axis=y]");
  set(10, 6, 10, "biomesoplenty:fir_leaves[distance=1,persistent=false,waterlogged=false]");
  set(12, 3, 12, "minecraft:chest[facing=north,type=single,waterlogged=false]");
  v.palette.find(p => p.state.startsWith("tfc:"))!.color = "#7a7266";
  v.blockEntities = [{ pos: [12, 3, 12], id: "minecraft:chest", nbt: { type: "compound", value: {} } as any }];
  v.entities = [{ id: "minecraft:oak_boat", pos: [3.5, 3, 3.5], yaw: 90 }];
  return v;
}
const stateAt = (v: Volume, x: number, y: number, z: number) => v.palette[v.idx[(y * v.meta.size[2] + z) * v.meta.size[0] + x]].state;

describe("位打包", () => {
  it("litematic：跨 long 连续存放（手算用例）", () => {
    // 3 bits，22 个值：第 21 个值（下标 21）起始位 63，跨越第 0、1 个 long
    const vals = Array.from({ length: 22 }, (_, i) => i % 8);
    const longs = packBits(vals, 3);
    expect(longs.length).toBe(2); // ceil(22*3/64)=2
    // 下标 21 = 5 (0b101)：位 63 = 1 存在 long0 的最高位，位 64-65 = 0b10 存在 long1 的低位
    expect(longs[0][0] >>> 31).toBe(1);
    expect(longs[1][1] & 0b11).toBe(0b10);
    expect(Array.from(unpackBits(longs, 3, 22))).toEqual(vals);
    expect(bitsFor(1)).toBe(2); expect(bitsFor(4)).toBe(2); expect(bitsFor(5)).toBe(3); expect(bitsFor(17)).toBe(5);
  });
  it("structurize：两个 short 一个 int，偶数下标在高位，奇数个末尾补 0", () => {
    const ints = packShorts([1, 2, 3]);
    expect(Array.from(ints)).toEqual([(1 << 16) | 2, 3 << 16]);
    expect(Array.from(unpackShorts(ints, 3))).toEqual([1, 2, 3]);
  });
});

describe("扫描格式 voxelcraft-scan@1", () => {
  it("RLE 编解码往返、gzip 往返、trimY 去空层并修正原点", () => {
    const v = fixture();
    expect(Array.from(decodeScan(encodeScan(v)).idx)).toEqual(Array.from(v.idx));
    const back = scanFromBuffer(scanToBuffer(v));
    expect(back.palette).toEqual(v.palette); expect(back.entities).toEqual(v.entities);
    const t = trimY(v);
    expect(t.meta.size[1]).toBe(7); expect(t.meta.origin[1]).toBe(60);
  });
  it("派生场地：模组岩石算地面、水面、模组树、地图色进 model.colors", () => {
    clearBlockHints();
    const s = deriveSite(fixture());
    expect(s.ground[0]).toBe(62);
    expect(s.water[3 * 16 + 3]).toBe(62);
    expect(s.trees[10 * 16 + 10]).toBe(1);
    expect(s.ground[10 * 16 + 10]).toBe(62);
    expect(s.source.world).toEqual([100, -200]);
    expect(s.source.mods).toEqual(["biomesoplenty", "tfc"]);
    expect(s.model.colors?.["tfc:rock/raw/granite"]).toBe("#7a7266");
  });
});

describe("蓝图格式往返", () => {
  for (const f of FORMATS) {
    it(`${f.ext}（${f.mods.join("/")}）：逐格一致、模组方块原样、实体保留`, () => {
      const v = fixture();
      const back = f.read!(f.write(v, { name: "fx" }), { name: "fx" });
      expect(back.meta.size).toEqual(v.meta.size);
      for (let y = 0; y < 8; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) expect(stateAt(back, x, y, z)).toBe(stateAt(v, x, y, z));
      expect(back.entities?.[0].id).toBe("minecraft:oak_boat");
      expect(back.entities?.[0].pos).toEqual([3.5, 3, 3.5]);
      expect(back.blockEntities?.[0].pos).toEqual([12, 3, 12]);
    });
  }
  it("按扩展名找格式；.blueprint 写入 required_mods 与 mcversion", () => {
    expect(formatForFile("a/b.LITEMATIC")?.id).toBe("litematic");
    const root = readNbt(formatForFile("x.blueprint")!.write(fixture()));
    expect(simplify(root.required_mods)).toEqual(["biomesoplenty", "tfc"]);
    expect(simplify(root.mcversion)).toBe(3955);
    expect(simplify(root.version)).toBe(1);
  });
});

describe("导出 diff", () => {
  it("只含改动：新放方块 + 被挖开的原地形写空气，未改动格 keep；原点为世界坐标", () => {
    const orig = new VoxelWorld();
    for (let x = 0; x < 4; x++) orig.set(x, 10, 0, "minecraft:dirt");
    const now = new VoxelWorld();
    for (let x = 0; x < 4; x++) now.set(x, 10, 0, "minecraft:dirt");
    now.set(1, 10, 0, null); // 挖掉一格
    now.set(2, 11, 0, "minecraft:oak_planks");
    const e = diffExport(now, orig, [500, 0, -300]);
    const v = exportVolume(e);
    expect(v.meta.origin).toEqual([501, 10, -300]);
    expect(v.meta.size).toEqual([2, 2, 1]);
    expect(stateAt(v, 0, 0, 0)).toBe(AIR); expect(v.keep![0]).toBe(0); // 需要挖开
    expect(stateAt(v, 1, 1, 0)).toBe("minecraft:oak_planks");
    expect(v.keep![1]).toBe(1); // (2,10) 未改动
    // .nbt 省略 keep 格、保留挖开的空气
    const nbtFmt = FORMATS.find(f => f.id === "nbt")!;
    const blocks = simplify(readNbt(nbtFmt.write(v)).blocks) as any[];
    expect(blocks.length).toBe(2);
  });
  it("给了扫描框时蓝图范围 = 选区：原点是选区角，虚影与游戏里的框对齐", () => {
    const orig = new VoxelWorld(), now = new VoxelWorld();
    orig.set(3, 10, 3, "minecraft:dirt"); now.set(3, 10, 3, "minecraft:dirt");
    now.set(4, 11, 5, "minecraft:oak_planks");
    const v = exportVolume(diffExport(now, orig, [500, 0, -300], undefined, { min: [0, 8, 0], max: [9, 20, 11] }));
    expect(v.meta.origin).toEqual([500, 8, -300]);
    expect(v.meta.size).toEqual([10, 13, 12]);
    expect(stateAt(v, 4, 3, 5)).toBe("minecraft:oak_planks");
    expect(v.keep!.reduce((s, k) => s + k, 0)).toBe(10 * 13 * 12 - 1);
  });
  it("材料清单：双层台阶算 2、门只算 1、空气不计", () => {
    const w = new VoxelWorld();
    w.set(0, 0, 0, "minecraft:oak_slab[type=double]"); w.set(1, 0, 0, "minecraft:oak_slab[type=bottom]");
    w.set(2, 0, 0, "minecraft:oak_door[half=lower]"); w.set(2, 1, 0, "minecraft:oak_door[half=upper]"); w.set(3, 0, 0, AIR);
    const bom = billOfMaterials(w.toModel());
    expect(bom.items.find(i => i.id === "minecraft:oak_slab")?.count).toBe(3);
    expect(bom.items.find(i => i.id === "minecraft:oak_door")?.count).toBe(1);
    expect(bom.total).toBe(4);
  });
});
