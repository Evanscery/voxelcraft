// Anvil（.mca）读取器：region 文件 → 区块 NBT → 各 section 的方块调色板与位压缩索引。
// 1.18+ 格式：sections[].block_states.{palette, data}；每个 long 内不跨界存放 floor(64/bits) 个索引，bits = max(4, ceil(log2(调色板大小)))。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync, gunzipSync } from "node:zlib";
import nbt from "prismarine-nbt";

export interface Section { palette: string[]; idx: Uint16Array | null /* null = 整个 section 只有 palette[0] */ }
export interface Chunk { cx: number; cz: number; status: string; sections: Map<number, Section> }

const AIR = "minecraft:air";

/** 方块状态 NBT → "minecraft:name[k=v,...]"（属性按键名排序，与 formatState 一致） */
function stateString(e: any): string {
  const name: string = e.Name.value;
  const props = e.Properties?.value as Record<string, { value: string }> | undefined;
  if (!props) return name;
  const keys = Object.keys(props).sort();
  return `${name}[${keys.map(k => `${k}=${props[k].value}`).join(",")}]`;
}

/** 解包位压缩的 long 数组（prismarine-nbt 给出 [hi, lo] 有符号 int32 对） */
function unpack(longs: [number, number][], bits: number): Uint16Array {
  const out = new Uint16Array(4096), per = Math.floor(64 / bits), mask = (1n << BigInt(bits)) - 1n;
  let i = 0;
  for (const [hi, lo] of longs) {
    let v = (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
    for (let k = 0; k < per && i < 4096; k++, i++) { out[i] = Number(v & mask); v >>= BigInt(bits); }
  }
  return out;
}

export function parseChunk(raw: Buffer): Chunk {
  const root = (nbt as any).parseUncompressed(raw, "big").value;
  const sections = new Map<number, Section>();
  for (const s of root.sections?.value.value ?? []) {
    const bs = s.block_states?.value;
    if (!bs) continue;
    const palette = (bs.palette.value.value as any[]).map(stateString);
    const data = bs.data?.value as [number, number][] | undefined;
    const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
    sections.set(s.Y.value, { palette, idx: data && palette.length > 1 ? unpack(data, bits) : null });
  }
  return { cx: root.xPos.value, cz: root.zPos.value, status: root.Status?.value ?? "?", sections };
}

/** 读 region 文件里的所有区块（原始、未解析的 NBT），键为 "cx,cz" */
export function readRegion(file: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  if (!existsSync(file)) return out;
  const f = readFileSync(file);
  for (let i = 0; i < 1024; i++) {
    const off = f.readUIntBE(i * 4, 3);
    if (!off) continue;
    const len = f.readUInt32BE(off * 4096), type = f[off * 4096 + 4];
    const body = f.subarray(off * 4096 + 5, off * 4096 + 4 + len);
    const raw = type === 2 ? inflateSync(body) : type === 1 ? gunzipSync(body) : type === 3 ? Buffer.from(body) : null;
    if (!raw) continue;
    const m = /r\.(-?\d+)\.(-?\d+)\.mca$/.exec(file)!;
    out.set(`${Number(m[1]) * 32 + (i % 32)},${Number(m[2]) * 32 + Math.floor(i / 32)}`, raw);
  }
  return out;
}

/** 世界的一块区域：按需加载区块，按世界坐标取方块 */
export class AnvilArea {
  private chunks = new Map<string, Chunk | null>();
  private regions = new Map<string, Map<string, Buffer>>();
  constructor(private regionDir: string) {}

  chunk(cx: number, cz: number): Chunk | null {
    const k = `${cx},${cz}`;
    if (this.chunks.has(k)) return this.chunks.get(k)!;
    const rk = `${cx >> 5}.${cz >> 5}`;
    if (!this.regions.has(rk)) this.regions.set(rk, readRegion(join(this.regionDir, `r.${rk}.mca`)));
    const raw = this.regions.get(rk)!.get(k);
    const c = raw ? parseChunk(raw) : null;
    this.chunks.set(k, c);
    return c;
  }

  /** 世界坐标处的方块状态（"minecraft:..."），未生成的区块返回 null */
  get(x: number, y: number, z: number): string | null {
    const c = this.chunk(x >> 4, z >> 4);
    if (!c) return null;
    const s = c.sections.get(y >> 4);
    if (!s) return AIR;
    if (!s.idx) return s.palette[0];
    return s.palette[s.idx[((y & 15) * 16 + (z & 15)) * 16 + (x & 15)]] ?? AIR;
  }

  /** 区域内每个区块的生成状态（应全部为 minecraft:full） */
  statuses(x0: number, z0: number, x1: number, z1: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (let cx = x0 >> 4; cx <= x1 >> 4; cx++) for (let cz = z0 >> 4; cz <= z1 >> 4; cz++) {
      const st = this.chunk(cx, cz)?.status ?? "missing";
      out[st] = (out[st] ?? 0) + 1;
    }
    return out;
  }
}
