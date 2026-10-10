// Sponge Schematic v3（.schem）：WorldEdit / FAWE 读写，Axiom 可导入。索引 x + z*W + y*W*L，数据为 varint 字节流。读入兼容 v2。
import { readVarint, writeVarint, DATA_VERSION_1_21_1, emptyVolume, paletteId } from "../scan/format.js";
import { entityFromTag, entityTag, readNbt, requiredMods, simplify, T, writeNbt, type Tag } from "./nbt.js";
import type { BlueprintFormat } from "./registry.js";

export const schem: BlueprintFormat = {
  id: "schem", ext: ".schem", mods: ["WorldEdit", "FAWE", "Axiom"],
  write(v, o = {}) {
    const [W, H, D] = v.meta.size;
    if (W > 65535 || H > 65535 || D > 65535) throw new Error("schem: 尺寸超过 65535");
    const states = v.palette.map(p => p.state);
    const data: number[] = [];
    for (let i = 0; i < v.idx.length; i++) writeVarint(data, v.idx[i]); // Volume 与 schem 同为 yzx 顺序
    return writeNbt(T.comp({
      Schematic: T.comp({
        Version: T.int(3), DataVersion: T.int(v.meta.dataVersion ?? DATA_VERSION_1_21_1),
        Metadata: T.comp({
          Name: T.string(o.name ?? v.meta.name), Author: T.string(o.author ?? "voxelcraft"), Date: T.long(Date.now()),
          RequiredMods: T.list("string", requiredMods(states)),
          // 世界原点（WorldEdit 约定的 WEOffset 之外，额外记录便于原位放置）
          VoxelcraftOrigin: T.intArray(v.meta.origin),
        }),
        Width: T.short(W << 16 >> 16), Height: T.short(H << 16 >> 16), Length: T.short(D << 16 >> 16),
        Offset: T.intArray([0, 0, 0]),
        Blocks: T.comp({
          Palette: T.comp(Object.fromEntries(states.map((s, i) => [s, T.int(i)]))),
          Data: T.byteArray(data),
          BlockEntities: T.list("compound", (v.blockEntities ?? []).map(e => ({ Pos: T.intArray(e.pos), Id: T.string(e.id), ...(e.nbt ? { Data: e.nbt as any } : {}) }))),
        }),
        Entities: T.list("compound", (v.entities ?? []).map(e => {
          const t = entityTag(e, e.pos).value;
          return { Pos: t.Pos, Id: t.id, Data: T.comp(t) };
        })),
      }),
    }));
  },
  read(buf, o = {}) {
    const root = readNbt(buf);
    const s = (root.Schematic?.value ?? root) as Record<string, Tag>; // v3 包一层 Schematic，v2 直接在根
    const version = simplify(s.Version) ?? 2;
    const u16 = (t: Tag) => t.value & 0xffff;
    const W = u16(s.Width), H = u16(s.Height), D = u16(s.Length);
    const blocks = (version >= 3 ? s.Blocks.value : s) as Record<string, Tag>;
    const palTag = (blocks.Palette.value) as Record<string, Tag>;
    const dataTag = version >= 3 ? blocks.Data : blocks.BlockData;
    const meta = simplify(s.Metadata) ?? {};
    const origin = (meta.VoxelcraftOrigin ?? simplify(s.Offset) ?? [0, 0, 0]) as [number, number, number];
    const v = emptyVolume({ name: o.name ?? meta.Name ?? "schem", dataVersion: simplify(s.DataVersion), origin, size: [W, H, D], scanner: { id: "schem", version: String(version) } });
    const cache = new Map<string, number>(), map: number[] = [];
    for (const [state, t] of Object.entries(palTag)) map[t.value] = paletteId(v, state, cache);
    const bytes = Uint8Array.from(dataTag.value as number[], b => b & 0xff), pos = { i: 0 };
    for (let i = 0; i < W * H * D && pos.i < bytes.length; i++) v.idx[i] = map[readVarint(bytes, pos)] ?? 0;
    const beList = (version >= 3 ? blocks.BlockEntities : s.BlockEntities)?.value?.value ?? [];
    v.blockEntities = (beList as Record<string, Tag>[]).map(e => ({ pos: e.Pos.value as [number, number, number], id: e.Id?.value ?? "", nbt: e.Data as any }));
    v.entities = ((s.Entities?.value?.value ?? []) as Record<string, Tag>[]).map(e => {
      const inner = (e.Data?.value ?? e) as Record<string, Tag>;
      const x = entityFromTag({ ...inner, id: e.Id ?? inner.id, Pos: e.Pos ?? inner.Pos });
      return { id: x.id, pos: x.pos, yaw: x.yaw, nbt: x.nbt as any };
    });
    return v;
  },
};
