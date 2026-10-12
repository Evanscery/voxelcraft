// 原版画（1.21.1）：变体 → 尺寸（宽 × 高，格）。DSL 按墙面空位挑画，渲染按尺寸画画板。
export const PAINTINGS: Record<string, [number, number]> = {
  kebab: [1, 1], aztec: [1, 1], alban: [1, 1], aztec2: [1, 1], bomb: [1, 1], plant: [1, 1], wasteland: [1, 1], meditative: [1, 1],
  pool: [2, 1], courbet: [2, 1], sea: [2, 1], sunset: [2, 1], creebet: [2, 1],
  wanderer: [1, 2], graham: [1, 2], prairie_ride: [1, 2],
  match: [2, 2], bust: [2, 2], stage: [2, 2], void: [2, 2], skull_and_roses: [2, 2], wither: [2, 2], baroque: [2, 2], humble: [2, 2],
  fighters: [4, 2], changing: [4, 2], finding: [4, 2], lowmist: [4, 2], passage: [4, 2],
  bouquet: [3, 3], cavebird: [3, 3], cotan: [3, 3], endboss: [3, 3], fern: [3, 3], owlemons: [3, 3], sunflowers: [3, 3], tides: [3, 3],
  skeleton: [4, 3], donkey_kong: [4, 3], backyard: [3, 4], pond: [3, 4],
  pointer: [4, 4], pigscene: [4, 4], burning_skull: [4, 4], orb: [4, 4], unpacked: [4, 4],
};
/** 画面的主色调（渲染时画板上的两三块颜色，按变体固定） */
export const PAINTING_TONES = [
  ["light_blue_wool", "green_terracotta", "yellow_terracotta"], ["brown_terracotta", "orange_terracotta", "black_wool"],
  ["cyan_terracotta", "white_terracotta", "blue_wool"], ["red_terracotta", "yellow_wool", "brown_wool"],
  ["lime_terracotta", "light_blue_terracotta", "white_wool"], ["purple_terracotta", "magenta_terracotta", "gray_wool"],
];
export const paintingTone = (variant: string) => {
  let h = 0;
  for (const c of variant) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PAINTING_TONES[h % PAINTING_TONES.length];
};
