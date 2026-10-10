// 原版结构方块 .nbt：Create 的 Schematicannon 也用此格式（放在 schematics/ 目录）。
// 写出时省略空气（与 Create 导出一致），但保留「需要挖开」的空气格（diff 导出）；Create 默认上传上限 256 KB。
import { AIR, DATA_VERSION_1_21_1, emptyVolume, paletteId } from "../scan/format.js";
import { entityFromTag, entityTag, readNbt, simplify, stateFromTag, stateTag, T, writeNbt, type Tag } from "./nbt.js";
import type { BlueprintFormat } from "./registry.js";

export const CREATE_UPLOAD_LIMIT = 256 * 1024;

export const structure: BlueprintFormat = {
  id: "nbt", ext: ".nbt", mods: ["Create", "vanilla structure block"],
  write(v, o = {}) {
    const [W, H, D] = v.meta.size;
    const states = v.palette.map(p => p.state);
    // 有 keep 掩码时：保持原样的格不写，其余（含需要挖开的空气）都写；没有掩码时省略空气
    const blocks: any[] = [];
    const beAt = new Map((v.blockEntities ?? []).map(e => [`${e.pos[0]},${e.pos[1]},${e.pos[2]}`, e]));
    // 按 y 升序（Volume 本身就是 yzx 顺序）：机器逐层建造时先下后上
    for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const i = (y * D + z) * W + x, id = v.idx[i];
      if (v.keep ? v.keep[i] : id === 0) continue;
      const be = beAt.get(`${x},${y},${z}`);
      blocks.push({ pos: T.list("int", [x, y, z]), state: T.int(id), ...(be?.nbt ? { nbt: { type: "compound", value: { ...(be.nbt as any).value, id: T.string(be.id) } } } : {}) });
    }
    return writeNbt(T.comp({
      DataVersion: T.int(v.meta.dataVersion ?? DATA_VERSION_1_21_1),
      size: T.list("int", [W, H, D]),
      palette: T.list("compound", states.map(s => stateTag(s).value)),
      blocks: T.list("compound", blocks),
      entities: T.list("compound", (v.entities ?? []).map(e => ({
        pos: T.list("double", e.pos), blockPos: T.list("int", e.pos.map(Math.floor)), nbt: entityTag(e, e.pos),
      }))),
      author: T.string(o.author ?? "voxelcraft"),
    }));
  },
  check(buf) {
    return buf.length > CREATE_UPLOAD_LIMIT ? `.nbt ${Math.round(buf.length / 1024)} KB 超过 Create 默认上传上限 256 KB（服务器配置 maxTotalSchematicSize 可调；单机直接放 schematics/ 目录不受限）` : null;
  },
  read(buf, o = {}) {
    const root = readNbt(buf);
    const [W, H, D] = simplify(root.size) as [number, number, number];
    const palList = (root.palette ?? root.palettes?.value.value[0]) as Tag;
    const pal = ((root.palette ? palList.value.value : (palList as any).value) as Record<string, Tag>[]).map(stateFromTag);
    const v = emptyVolume({ name: o.name ?? "structure", dataVersion: simplify(root.DataVersion), origin: [0, 0, 0], size: [W, H, D], scanner: { id: "structure" } });
    const cache = new Map<string, number>(), ids = pal.map(s => (s === AIR ? 0 : paletteId(v, s, cache)));
    v.blockEntities = [];
    for (const b of root.blocks.value.value as Record<string, Tag>[]) {
      const [x, y, z] = b.pos.value.value as number[];
      v.idx[(y * D + z) * W + x] = ids[b.state.value];
      if (b.nbt) { const { id, ...rest } = b.nbt.value; v.blockEntities.push({ pos: [x, y, z], id: id?.value ?? "", nbt: { type: "compound", value: rest } as any }); }
    }
    v.entities = ((root.entities?.value?.value ?? []) as Record<string, Tag>[]).map(e => {
      const x = entityFromTag(e.nbt.value);
      return { id: x.id, pos: e.pos.value.value as [number, number, number], yaw: x.yaw, nbt: x.nbt as any };
    });
    return v;
  },
};
