import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scanFromBuffer } from "../src/scan/format.js";

// Written by the mod's Java unit test (mod/src/test/java/voxelcraft/mod/LogicTest.java, scanFixture).
const FIXTURE = join(__dirname, "fixtures", "mod-scan.scan.json.gz");

describe("mod scan writer ↔ node reader", () => {
  it.skipIf(!existsSync(FIXTURE))("decodes the Java-written scan@1 fixture", () => {
    const v = scanFromBuffer(readFileSync(FIXTURE));
    expect(v.meta.size).toEqual([3, 2, 4]);
    expect(v.meta.origin).toEqual([10, 64, -5]);
    const [W, , D] = v.meta.size;
    const at = (x: number, y: number, z: number) => v.palette[v.idx[(y * D + z) * W + x]].state;
    expect(v.palette[0].state).toBe("minecraft:air");
    expect(at(0, 0, 0)).toBe("minecraft:stone");
    expect(at(2, 0, 3)).toBe("minecraft:stone");
    expect(at(1, 1, 1)).toBe("minecraft:air");
    expect(at(2, 1, 3)).toBe("minecraft:oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=false]");
    expect(v.palette[1].tags).toEqual(["minecraft:base_stone_overworld"]);
  });
});
