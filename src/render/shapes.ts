// 由方块实体渲染的方块（原版模型无几何）：箱子、告示牌、床、旗帜、头颅、潜影盒、饰纹陶罐、钟身等的近似几何。
// 以及液体（水、岩浆）与完全未知方块的回退。
import type { Props } from "../core/state.js";
import { boxQuads, type Face, type FaceDef, type RawQuad } from "./geometry.js";
import { PAINTINGS, paintingTone } from "../core/paintings.js";

const all = (tex: string, extra: Partial<FaceDef> = {}): Partial<Record<Face, FaceDef>> =>
  Object.fromEntries((["down", "up", "north", "south", "west", "east"] as Face[]).map(f => [f, { tex, ...extra }]));
const Y: Record<string, number> = { north: 0, east: 90, south: 180, west: 270 };
const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "bamboo", "crimson", "warped"];
const woodOf = (name: string) => WOODS.filter(w => name.startsWith(w + "_")).sort((a, b) => b.length - a.length)[0] ?? "oak";
const planks = (w: string) => (w === "bamboo" ? "bamboo_planks" : `${w}_planks`);

/** 实体（船等）在渲染时临时占一个格：名字 voxelcraft_entity:<id>，rotation=16 向，dy=竖直偏移（像素） */
export const ENTITY_NS = "voxelcraft_entity:";
function mobShape(id: string, props: Props): RawQuad[] {
  const yaw = Number(props.rotation ?? 0) * 22.5, dy = Number(props.dy ?? 0), m = { y: yaw };
  const box = (a: number[], c: number[], tex: string) => boxQuads([a[0], a[1] + dy, a[2]], [c[0], c[1] + dy, c[2]], all(tex), undefined, m);
  if (/_(chest_)?(boat|raft)$/.test(id)) {
    const t = planks(woodOf(id));
    const q = [box([-2, 0, -6], [18, 2, 22], t), box([-2, 2, -6], [0, 7, 22], t), box([16, 2, -6], [18, 7, 22], t), box([0, 2, -6], [16, 7, -4], t), box([0, 2, 20], [16, 7, 22], t)].flat();
    if (id.includes("chest")) q.push(...box([3, 2, 12], [13, 12, 20], "oak_planks"));
    return q;
  }
  // 挂墙实体：几何按「朝南」（墙在北侧）画，yaw 旋到实际朝向；画按变体尺寸向右、向上展开
  if (id === "painting") {
    const v = String(props.v ?? "kebab"), [w, h] = PAINTINGS[v] ?? [1, 1], tone = paintingTone(v), x0 = 0, x1 = 16 * w, y1 = 16 * h;
    return [box([x0, 0, 0], [x1, y1, 0.6], "dark_oak_planks"), box([x0 + 1, y1 * 0.45, 0.6], [x1 - 1, y1 - 1, 1], tone[0]), box([x0 + 1, 1, 0.6], [x1 - 1, y1 * 0.45, 1], tone[1]),
      box([x0 + 16 * w * 0.35, y1 * 0.3, 0.8], [x0 + 16 * w * 0.6, y1 * 0.7, 1.1], tone[2])].flat();
  }
  if (id === "item_frame" || id === "glow_item_frame") return [box([2, 2, 0], [14, 14, 1], id === "glow_item_frame" ? "glowstone" : "birch_planks"), box([5, 5, 1], [11, 11, 1.6], "red_terracotta")].flat();
  if (id === "armor_stand") return [box([7, 0, 7], [9, 22, 9], "oak_planks"), box([2, 22, 6], [14, 24, 10], "oak_planks"), box([4, 24, 4], [12, 32, 12], "smooth_stone")].flat();
  return box([4, 0, 4], [12, 12, 12], "white_wool");
}

export function entityShape(name: string, props: Props): RawQuad[] | null {
  if (name.startsWith(ENTITY_NS)) return mobShape(name.slice(ENTITY_NS.length), props);
  const f = props.facing ?? "north";
  // 挂墙类用 facing，立式（告示牌/旗帜/头颅）用 16 向 rotation
  const yaw = props.facing ? Y[props.facing] : Number(props.rotation ?? 0) * 22.5;
  if (/(^|_)chest$/.test(name)) {
    const tex = name === "ender_chest" ? "obsidian" : "oak_planks";
    return [...boxQuads([1, 0, 1], [15, 10, 15], all(tex)), ...boxQuads([1, 10, 1], [15, 14, 15], all(name === "ender_chest" ? "obsidian" : "spruce_planks")), ...boxQuads([7, 7, 0], [9, 11, 1], all("iron_block"), undefined, { y: Y[f] })];
  }
  if (name.endsWith("_hanging_sign") || name.endsWith("_wall_hanging_sign")) {
    const t = planks(woodOf(name));
    return [...boxQuads([1, 0, 7], [15, 10, 9], all(t), undefined, { y: yaw }), ...boxQuads([3, 10, 8], [4, 16, 8.5], all("chain"), undefined, { y: yaw }), ...boxQuads([12, 10, 8], [13, 16, 8.5], all("chain"), undefined, { y: yaw })];
  }
  if (name.endsWith("_wall_sign")) return boxQuads([0, 4.5, 14], [16, 12.5, 16], all(planks(woodOf(name))), undefined, { y: Y[f] });
  if (name.endsWith("_sign")) {
    const t = planks(woodOf(name));
    return [...boxQuads([7.25, 0, 7.25], [8.75, 9.33, 8.75], all(t)), ...boxQuads([0, 9.33, 7.25], [16, 17.33, 8.75], all(t), undefined, { y: yaw })];
  }
  if (name.endsWith("_bed")) {
    const wool = name.replace(/_bed$/, "_wool");
    return [...boxQuads([0, 3, 0], [16, 9, 16], { ...all(wool), up: { tex: props.part === "head" ? "white_wool" : wool } }), ...boxQuads([0, 0, 0], [3, 3, 3], all("oak_planks")), ...boxQuads([13, 0, 13], [16, 3, 16], all("oak_planks"))];
  }
  if (name.endsWith("_wall_banner")) return boxQuads([1, -8, 14], [15, 16, 15], all(name.replace(/_wall_banner$/, "_wool")), undefined, { y: Y[f] });
  if (name.endsWith("_banner")) {
    const wool = name.replace(/_banner$/, "_wool");
    return [...boxQuads([7, 0, 7], [9, 28, 9], all("oak_planks")), ...boxQuads([1, 4, 9], [15, 28, 10], all(wool), undefined, { y: yaw }), ...boxQuads([1, 28, 7], [15, 30, 9], all("oak_planks"), undefined, { y: yaw })];
  }
  if (/(skull|head)$/.test(name)) {
    const tex = name.includes("wither") ? "coal_block" : name.includes("skeleton") ? "bone_block_side" : name.includes("zombie") ? "green_terracotta" : name.includes("creeper") ? "lime_terracotta" : name.includes("dragon") ? "black_concrete" : name.includes("piglin") ? "pink_terracotta" : "brown_terracotta";
    return name.includes("wall") ? boxQuads([4, 4, 8], [12, 12, 16], all(tex), undefined, { y: yaw }) : boxQuads([4, 0, 4], [12, 8, 12], all(tex), undefined, { y: yaw });
  }
  if (name.endsWith("shulker_box")) return boxQuads([0, 0, 0], [16, 16, 16], all(name === "shulker_box" ? "purpur_block" : name.replace(/_shulker_box$/, "_concrete")));
  if (name === "decorated_pot") return [...boxQuads([1, 0, 1], [15, 13, 15], all("terracotta")), ...boxQuads([4, 13, 4], [12, 16, 12], all("terracotta"))];
  if (name === "bell") return boxQuads([4, 4, 4], [12, 11, 12], all("gold_block"));
  if (name === "conduit") return boxQuads([5, 5, 5], [11, 11, 11], all("prismarine"));
  return null;
}

/** 液体：只画顶面略低的盒子，同类相邻面由 mesher 剔除 */
export function fluidShape(name: string): RawQuad[] | null {
  if (name !== "water" && name !== "lava" && name !== "bubble_column") return null;
  const tex = name === "lava" ? "lava_still" : "water_still", tint = name === "lava" ? null : "#3f76e4";
  const faces = Object.fromEntries((["down", "up", "north", "south", "west", "east"] as Face[]).map(f => [f, { tex, tint, cull: f }]));
  return boxQuads([0, 0, 0], [16, 14, 16], faces);
}

/** 没有贴图/模型时的色块立方体 */
export function colorCube(color: string): RawQuad[] {
  const faces = Object.fromEntries((["down", "up", "north", "south", "west", "east"] as Face[]).map(f => [f, { tex: `color:${color}`, cull: f }]));
  return boxQuads([0, 0, 0], [16, 16, 16], faces);
}
