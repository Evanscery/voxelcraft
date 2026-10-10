// NBT 小工具：基于 prismarine-nbt 的同步读写（gzip 自动识别）与带类型的标签构造。
import { gunzipSync, gzipSync } from "node:zlib";
import nbt from "prismarine-nbt";
import { blockId, parseState } from "../core/state.js";
import type { EntityData } from "../core/world.js";

export type Tag = { type: string; value: any };
const N = nbt as any;

export const T = {
  byte: (v: number): Tag => ({ type: "byte", value: v }),
  short: (v: number): Tag => ({ type: "short", value: v }),
  int: (v: number): Tag => ({ type: "int", value: v }),
  long: (v: number | bigint): Tag => ({ type: "long", value: toLongPair(BigInt(v)) }),
  float: (v: number): Tag => ({ type: "float", value: v }),
  double: (v: number): Tag => ({ type: "double", value: v }),
  string: (v: string): Tag => ({ type: "string", value: v }),
  comp: (v: Record<string, Tag | undefined>): Tag => ({ type: "compound", value: Object.fromEntries(Object.entries(v).filter(([, t]) => t !== undefined)) }),
  list: (type: string, items: any[]): Tag => ({ type: "list", value: { type: items.length ? type : "end", value: items } }),
  intArray: (v: ArrayLike<number>): Tag => ({ type: "intArray", value: Array.from(v) }),
  byteArray: (v: ArrayLike<number>): Tag => ({ type: "byteArray", value: Array.from(v, b => (b << 24) >> 24) }),
  longArray: (pairs: [number, number][]): Tag => ({ type: "longArray", value: pairs }),
};

export function toLongPair(v: bigint): [number, number] {
  const u = BigInt.asUintN(64, v);
  return [Number(BigInt.asIntN(32, u >> 32n)), Number(BigInt.asIntN(32, u & 0xffffffffn))];
}

export function writeNbt(root: Tag, gz = true): Buffer {
  const buf: Buffer = N.writeUncompressed({ type: "compound", name: "", value: root.value }, "big");
  return gz ? gzipSync(buf) : buf;
}

/** 读 NBT（gzip 自动识别），返回带类型的根 compound 的 value */
export function readNbt(raw: Buffer): Record<string, Tag> {
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  return N.parseUncompressed(buf, "big").value;
}
export const simplify = (t: Tag | undefined): any => (t === undefined ? undefined : N.simplify(t));

/** 方块状态字符串 ↔ {Name, Properties} compound */
export function stateTag(state: string): Tag {
  const st = parseState(state), keys = Object.keys(st.props).sort();
  return T.comp({
    Name: T.string(blockId(st.name)),
    Properties: keys.length ? T.comp(Object.fromEntries(keys.map(k => [k, T.string(st.props[k])]))) : undefined,
  });
}
export function stateFromTag(c: Record<string, Tag>): string {
  const name = c.Name.value as string, props = c.Properties?.value as Record<string, Tag> | undefined;
  const keys = props ? Object.keys(props).sort() : [];
  return keys.length ? `${name}[${keys.map(k => `${k}=${props![k].value}`).join(",")}]` : name;
}

/** 实体 → NBT compound（pos 为相对蓝图原点的坐标） */
export function entityTag(e: EntityData, pos: [number, number, number]): Tag {
  const base = (e.nbt as any)?.type === "compound" ? { ...(e.nbt as any).value } : {};
  return T.comp({
    ...base,
    id: T.string(e.id.includes(":") ? e.id : `minecraft:${e.id}`),
    Pos: T.list("double", pos),
    Rotation: T.list("float", [e.yaw ?? 0, 0]),
    Motion: T.list("double", [0, 0, 0]),
  });
}
export function entityFromTag(c: Record<string, Tag>, posKey = "Pos"): { id: string; pos: [number, number, number]; yaw: number; nbt: Tag } {
  const pos = (c[posKey]?.value?.value ?? [0, 0, 0]) as [number, number, number];
  const rot = c.Rotation?.value?.value ?? [0, 0];
  return { id: c.id?.value ?? "minecraft:unknown", pos, yaw: rot[0], nbt: { type: "compound", value: c } };
}

/** 调色板里非原版的命名空间（required_mods） */
export const requiredMods = (states: string[]) =>
  [...new Set(states.map(s => parseState(s).name).filter(n => n.includes(":")).map(n => n.slice(0, n.indexOf(":"))))].sort();
