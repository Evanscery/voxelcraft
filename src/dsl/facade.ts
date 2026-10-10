// 立面细部：按开间组织的墙面（柱 + 长押 + 各类填充）、线脚、风化纹理、带雕饰栏杆的楼梯。
// 全部经 b.set() 放置，因此在 with({rotate, mirror}) 下朝向同样正确。
import { blockInfo } from "../core/blocks.js";
import { CW, DIR_VEC, type Dir, OPPOSITE, parseState } from "../core/state.js";
import type { Builder, V2, V3 } from "./builder.js";
import { gridLine } from "./hall.js";

type B = Builder & { validatorKnows(n: string): boolean };

/** 开间填充：plaster 白壁（下部腰板）、board 板壁（竖向压条）、lattice 格子（通透）、shitomi 蔀戸（格子 + 暗色背板）、
 *  door 板门（门上欄間）、window 白壁开格子窗（带窗台）、panel 下木上白、open 不砌（开敞） */
export type Infill = "plaster" | "board" | "lattice" | "shitomi" | "door" | "window" | "panel" | "open";
export const INFILLS: Infill[] = ["plaster", "board", "lattice", "shitomi", "door", "window", "panel", "open"];

export interface FacadeOptions {
  from: V2; to: V2; y: number; height: number;
  /** 墙外侧朝向（装饰线脚、窗台朝这一侧挑出） */
  out: Dir;
  /** 开间宽度（柱距，格），默认 4；或用 posts 显式给出沿墙的柱位偏移（从 from 量起） */
  bay?: number; posts?: number[];
  /** 每个开间的填充：单个值、按开间循环的数组、或 (i, n) => Infill */
  infill?: Infill | Infill[] | ((i: number, n: number) => Infill);
  /** 柱、长押（横梁）方块；木材族（腰板、门、格子用） */
  post?: string; beam?: string; wood?: string;
  /** 墙面方块，默认取风格的 plaster */
  plaster?: string;
  /** 窗型：shoji/lattice（竖棂 + 障子）、glass（玻璃窗）、arched（拱头玻璃窗）；默认取风格 */
  windowStyle?: "lattice" | "shoji" | "glass" | "arched";
  /** 腰板高度（格），默认 1 */
  sill?: number;
  /** 格子方块（默认木材族活板门，其贴图无镂空时用 oak_trapdoor；开启竖立贴在外侧）；窗用 window 覆盖 */
  lattice?: string; window?: string;
  /** 蔀戸背板，默认取风格的 backing */
  backing?: string;
  /** 填充向内退进的格数（0/1），柱与长押凸出、立面有阴影；默认 0 */
  recess?: number;
  /** 门头高度处的长押（内法長押）：东方风格墙高 ≥ 5 时默认有 */
  nageshi?: boolean;
  /** 窗棂后衬的障子（白纸），默认同 plaster；false 不衬（窗后是室内） */
  shoji?: string | false;
  /** 长押外侧加一道挑出的台阶线脚，默认 true */
  relief?: boolean;
}

const LOG = (n: string) => blockInfo(parseState(n).name).shape === "axis";

export function facade(b: B, o: FacadeOptions) {
  const [a, c] = [o.from, o.to];
  const alongX = a[1] === c[1];
  if (!alongX && a[0] !== c[0]) { b.issue("bad_facade", "facade 的 from/to 必须轴对齐"); return { posts: [] as number[], bays: 0 }; }
  const n = Math.abs(alongX ? c[0] - a[0] : c[1] - a[1]), sgn = Math.sign(alongX ? c[0] - a[0] : c[1] - a[1]) || 1;
  const [ox, oz] = DIR_VEC[o.out];
  if ((alongX && ox !== 0) || (!alongX && oz !== 0)) { b.issue("bad_facade", `facade.out=${o.out} 必须垂直于墙（沿 ${alongX ? "x" : "z"} 的墙只能朝 ${alongX ? "north/south" : "east/west"}）`); return { posts: [] as number[], bays: 0 }; }
  /** 墙面坐标 → 局部坐标：t 沿墙，d>0 向外、d<0 向内 */
  const P = (t: number, y: number, d = 0): V3 => (alongX ? [a[0] + sgn * t, y, a[1] + oz * d] : [a[0] + ox * d, y, a[1] + sgn * t]);
  const wood = o.wood ?? b.st.wood;
  const known = (s: string) => b.validatorKnows(parseState(s).name);
  const pick = (...c: string[]) => c.find(known) ?? c[c.length - 1];
  const post = o.post ?? pick(`stripped_${wood}_log`, `${wood}_log`, `${wood}_planks`);
  const beam = o.beam ?? post;
  const planks = pick(`${wood}_planks`, "spruce_planks");
  const plaster = o.plaster ?? b.st.plaster;
  // 西式窗（玻璃 / 拱窗）：窗洞装玻璃，不衬障子；和式（shoji/lattice）用竖棂 + 白色障子
  const glassWin = (o.windowStyle ?? b.st.window) === "glass" || (o.windowStyle ?? b.st.window) === "arched", arched = (o.windowStyle ?? b.st.window) === "arched";
  // 格子要用贴图有镂空的活板门（spruce/birch/dark_oak 的活板门是实心木板，远看就是一面墙）
  const holed = /^(oak|jungle|acacia|mangrove|cherry|bamboo|crimson|warped)$/.test(wood);
  const lattice = o.lattice ?? (holed ? pick(`${wood}_trapdoor`, "oak_trapdoor") : "oak_trapdoor");
  // 窗默认是连子窗式的竖棂（栅栏连成一排），与蔀戸的方格子区分开
  const windowBlock = o.window ?? (glassWin ? b.st.glass : pick(`${wood}_fence`, "spruce_fence"));
  const backing = o.backing ?? b.st.backing;
  const door = pick(`${wood}_door`, "spruce_door");
  const slab = pick(`${wood}_slab`, "spruce_slab");
  const stair = pick(`${wood}_stairs`, "spruce_stairs");
  const top = o.y + o.height - 1, sill = Math.max(0, o.sill ?? 1), rec = Math.max(0, Math.min(1, o.recess ?? 0));
  const mid = (o.nageshi ?? (o.height >= 5 && !glassWin)) && o.y + 2 < top - 1 ? o.y + 2 : null;
  // 高墙（≥ 8）再加一道内法长押（门头高度，约墙高的 0.6），其上到檐下大梁是一条白色小壁：
  // 格子、窗只在两道长押之间，立面上下分层，不是一整面密格子
  const head = mid !== null && o.height >= 8 ? o.y + Math.round(o.height * 0.6) : null;
  const along = alongX ? "x" : "z";
  const inward = OPPOSITE[o.out];
  // 竖立的活板门贴在格子外侧：open 的活板门贴在 facing 的反侧
  const panel = (s: string) => (blockInfo(parseState(s).name).shape === "trapdoor" ? { open: "true", facing: inward, half: "bottom" } : undefined);

  const posts = (o.posts ?? gridLine(0, n, Math.max(2, o.bay ?? 4)))
    .filter(t => t >= 0 && t <= n).sort((p, q) => p - q);
  const bays = posts.length - 1;
  const kind = (i: number): Infill => {
    const f = o.infill ?? "plaster";
    return typeof f === "function" ? f(i, bays) : Array.isArray(f) ? f[i % f.length] : f;
  };

  for (let i = 0; i < bays; i++) {
    const t0 = posts[i] + 1, t1 = posts[i + 1] - 1, w = t1 - t0 + 1, k = kind(i);
    if (w <= 0) continue;
    const put = (t: number, y: number, s: string | null, props?: Record<string, string>) => {
      if (rec) b.set(P(t, y), null);
      b.set(P(t, y, -rec), s, props);
    };
    // 门居中（宽 ≥ 4 为双扇）；窗占满窄开间，宽开间（≥ 5）左右各留 1 格白壁
    const dw = Math.min(w, w >= 4 ? 2 : 1), d0 = t0 + Math.floor((w - dw) / 2);
    const ww = w >= 5 ? w - 2 : w, w0 = t0 + Math.floor((w - ww) / 2);
    const winLo = mid !== null ? mid + 1 : o.y + sill, winHi = (head ?? top) - 1;
    for (let t = t0; t <= t1; t++) for (let y = o.y; y < top; y++) {
      if (y === mid || y === head) continue;
      if (head !== null && y > head) { put(t, y, k === "open" ? null : plaster); continue; } // 小壁
      const low = y < o.y + sill;
      switch (k) {
        case "open": put(t, y, null); break;
        case "plaster": put(t, y, low ? planks : plaster); break;
        case "panel": put(t, y, y < o.y + Math.max(sill, Math.floor(o.height / 2)) ? planks : plaster); break;
        case "board": put(t, y, (t - t0) % 2 === 1 && !low ? post : planks, (t - t0) % 2 === 1 && !low && LOG(post) ? { axis: "y" } : undefined); break;
        case "lattice": case "shitomi":
          if (low) { put(t, y, planks); break; }
          put(t, y, lattice, panel(lattice));
          if (k === "shitomi") b.set(P(t, y, -rec - 1), backing);
          break;
        case "window": {
          // 拱窗：最上一排去掉两角（宽 ≥ 3 时），读成半圆拱头
          const inWin = t >= w0 && t < w0 + ww && y >= winLo && y <= winHi && !(arched && ww >= 3 && y === winHi && (t === w0 || t === w0 + ww - 1));
          put(t, y, inWin ? windowBlock : low ? planks : plaster, inWin ? panel(windowBlock) : undefined);
          // 窗棂后一格衬白色障子：否则透过竖棂看到的是昏暗的室内，远看是一块灰色玻璃
          if (inWin && !glassWin && o.shoji !== false) b.set(P(t, y, -rec - 1), o.shoji ?? plaster);
          break;
        }
        case "door": {
          const inDoor = t >= d0 && t < d0 + dw && y < o.y + 2;
          if (inDoor) {
            if (rec) b.set(P(t, y), null);
            // 门朝外；双扇时铰链左右相对
            if (y === o.y) {
              const hinge = dw === 2 && t === d0 + 1 ? "right" : "left";
              b.set(P(t, y, -rec), door, { facing: inward, half: "lower", hinge });
              b.set(P(t, y + 1, -rec), door, { facing: inward, half: "upper", hinge });
            }
          } else if (y >= o.y + 2) put(t, y, lattice, panel(lattice)); // 欄間（门上格子）
          else put(t, y, low ? planks : plaster);
          break;
        }
      }
    }
    // 窗台：窗下一格向外挑出倒置台阶（窗下正好是长押时由长押的挑线代替）
    if (k === "window" && winLo - 1 >= o.y && winLo - 1 !== mid) for (let t = w0; t < w0 + ww; t++) b.set(P(t, winLo - 1, 1 - rec), stair, { facing: inward, half: "top" });
  }
  // 柱（通高）与长押（腰、门头、檐下的横梁，压在柱前）
  for (const t of posts) for (let y = o.y; y <= top; y++) b.set(P(t, y), post, LOG(post) ? { axis: "y" } : undefined);
  // 退进时，长押那几排在退进面上也补一道木板：否则退进的格子/蔀戸与柱、长押只有棱角相接，是一块块悬空的板
  if (rec) for (const y of [mid, head, top]) if (y !== null) for (let t = 0; t <= n; t++) if (b.isEmpty(P(t, y, -rec))) b.set(P(t, y, -rec), planks);
  for (const y of [mid, head, top].filter((v): v is number => v !== null)) {
    for (let t = 0; t <= n; t++) b.set(P(t, y), beam, LOG(beam) ? { axis: along } : undefined);
    if (o.relief !== false && y === mid) for (let t = 0; t <= n; t++) b.set(P(t, y, 1), slab, { type: "top" });
  }
  return { posts, bays };
}

export interface BandOptions {
  from: V2; to: V2; y: number; out: Dir; block: string;
  /** cornice 倒置台阶（檐口/压顶线脚）、base 正置台阶（勒脚/披水）、slab 半砖挑线、full 整块凸线；默认按方块形状 */
  kind?: "cornice" | "base" | "slab" | "full";
}
/** 线脚：沿墙外侧（out 方向一格）放一道水平线脚 */
export function band(b: B, o: BandOptions) {
  const [a, c] = [o.from, o.to], alongX = a[1] === c[1];
  if (!alongX && a[0] !== c[0]) { b.issue("bad_band", "band 的 from/to 必须轴对齐"); return 0; }
  const [ox, oz] = DIR_VEC[o.out], shape = blockInfo(parseState(o.block).name).shape;
  const kind = o.kind ?? (shape === "stairs" ? "cornice" : shape === "slab" ? "slab" : "full");
  const n = Math.abs(alongX ? c[0] - a[0] : c[1] - a[1]), sgn = Math.sign(alongX ? c[0] - a[0] : c[1] - a[1]) || 1;
  const props: Record<string, string> | undefined = kind === "cornice" ? { facing: OPPOSITE[o.out], half: "top" } : kind === "base" ? { facing: OPPOSITE[o.out], half: "bottom" } : kind === "slab" ? { type: "top" } : undefined;
  for (let t = 0; t <= n; t++) {
    const [x, z] = alongX ? [a[0] + sgn * t, a[1]] : [a[0], a[1] + sgn * t];
    b.set([x + ox, o.y, z + oz], o.block, props);
  }
  return n + 1;
}

export interface WeatherOptions {
  from: V3; to: V3;
  /** 方块名 → {变体: 比例}，如 { stone_bricks: { mossy_stone_bricks: .15, cracked_stone_bricks: .08 } } */
  replace: Record<string, Record<string, number>>;
  /** 成簇尺度（格），默认 4；0 为逐块随机 */
  scale?: number;
  /** 底部加重：离区域底部 low 格以内，比例逐渐加倍（青苔、潮湿从地面爬上来） */
  low?: number;
  seed?: number;
}
/** 风化 / 纹理：区域内把指定方块按成簇噪声换成同色系变体，保留朝向等属性。返回替换数 */
export function weather(b: B, o: WeatherOptions) {
  const [x0, x1] = [Math.min(o.from[0], o.to[0]), Math.max(o.from[0], o.to[0])];
  const [y0, y1] = [Math.min(o.from[1], o.to[1]), Math.max(o.from[1], o.to[1])];
  const [z0, z1] = [Math.min(o.from[2], o.to[2]), Math.max(o.from[2], o.to[2])];
  const scale = o.scale ?? 4, seed = o.seed ?? 0;
  const table = new Map(Object.entries(o.replace).map(([k, v]) => [parseState(k).name, Object.entries(v)]));
  let n = 0;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    const cur = b.get([x, y, z]);
    if (!cur) continue;
    const st = parseState(cur), vars = table.get(st.name);
    if (!vars) continue;
    // 成簇：用平滑噪声调制每格的概率（噪声高处更密），平均比例仍约等于给定值
    const cluster = scale > 0 ? 0.3 + 1.4 * b.noise(x + y * 3, z - y * 5, scale, seed + 31) : 1;
    const boost = o.low ? 1 + Math.max(0, 1 - (y - y0) / o.low) : 1;
    const u = b.rand(x, y + seed * 13, z);
    let acc = 0;
    for (const [v, p] of vars) {
      acc += p * boost * cluster;
      if (u < acc) { b.set([x, y, z], v, stripConn(st.props)); n++; break; }
    }
  }
  return n;
}
const stripConn = (p: Record<string, string>) => { const q = { ...p }; for (const d of ["north", "east", "south", "west", "shape"]) delete q[d]; return q; };

export interface StairOptions {
  from: V3; dir: Dir; steps: number; width?: number; block: string; solid?: string;
  /** 两侧栏杆：true 按踏步材质自动（木 → 栅栏 + 台阶扶手，石 → 墙 + 台阶压顶），或 {rail, cap, post, top} */
  railing?: boolean | { rail?: string; cap?: string; post?: string; top?: string };
  /** 栏杆侧：both（默认）/ left / right（沿 dir 看的左右） */
  sides?: "both" | "left" | "right";
  /** 雕饰：侧帮下沿做连续倒置台阶的锯齿线脚，端柱用雕纹方块；默认随 railing 开启 */
  carve?: boolean;
}
/** 楼梯：从 from 朝 dir 每格升 1，width 向右扩展；可带两侧栏杆、端柱（望柱）与雕饰侧帮 */
export function stairs(b: B, o: StairOptions) {
  const [dx, dz] = DIR_VEC[o.dir], [rx, rz] = DIR_VEC[CW[o.dir]], W = o.width ?? 1;
  for (let i = 0; i < o.steps; i++) for (let w = 0; w < W; w++) {
    const x = o.from[0] + dx * i + rx * w, z = o.from[2] + dz * i + rz * w, y = o.from[1] + i;
    b.set([x, y, z], o.block, { facing: o.dir, half: "bottom" });
    if (o.solid) for (let yy = o.from[1]; yy < y; yy++) b.set([x, yy, z], o.solid);
  }
  if (!o.railing) return { top: [o.from[0] + dx * (o.steps - 1), o.from[1] + o.steps - 1, o.from[2] + dz * (o.steps - 1)] as V3 };
  const fam = parseState(o.block).name.replace(/_stairs$/, "");
  const known = (s: string) => b.validatorKnows(s);
  const pick = (...c: string[]) => c.find(known) ?? c[c.length - 1];
  const woody = /^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped|pale_oak)$/.test(fam);
  const cfg = typeof o.railing === "object" ? o.railing : {};
  const rail = cfg.rail ?? (woody ? pick(`${fam}_fence`, "spruce_fence") : pick(`${fam}_wall`, `${fam.replace(/_brick$/, "_bricks")}_wall`, "stone_brick_wall"));
  const cap = cfg.cap ?? o.block;
  const post = cfg.post ?? (woody ? pick(`stripped_${fam}_log`, `${fam}_log`, `${fam}_planks`) : pick(`chiseled_${fam}s`, `chiseled_${fam.replace(/_brick$/, "_bricks")}`, `polished_${fam}`, "chiseled_stone_bricks"));
  const topOrn = cfg.top ?? (woody ? "lantern" : pick(`${fam}_slab`, "stone_brick_slab"));
  const stringer = o.solid ?? o.block;
  const carve = o.carve ?? true;
  const sideOffs = o.sides === "left" ? [-1] : o.sides === "right" ? [W] : [-1, W];
  for (const s of sideOffs) {
    for (let i = 0; i < o.steps; i++) {
      const x = o.from[0] + dx * i + rx * s, z = o.from[2] + dz * i + rz * s, y = o.from[1] + i;
      const end = i === 0 || i === o.steps - 1;
      // 侧帮：与踏步同高的斜梁（楼梯块）；实心楼梯的侧帮一直砌到底
      b.set([x, y, z], stringer === o.block ? o.block : stringer, stringer === o.block ? { facing: o.dir, half: "bottom" } : undefined);
      if (o.solid) for (let yy = o.from[1]; yy < y; yy++) b.set([x, yy, z], o.solid);
      else if (carve && y - 1 >= o.from[1]) b.set([x, y - 1, z], o.block, { facing: OPPOSITE[o.dir], half: "top" }); // 侧帮下沿的锯齿线脚
      if (end) {
        // 端柱（望柱）：两格高，雕纹柱身 + 顶饰
        b.set([x, y + 1, z], post, LOG(post) ? { axis: "y" } : undefined);
        b.set([x, y + 2, z], post, LOG(post) ? { axis: "y" } : undefined);
        const tp = blockInfo(parseState(topOrn).name).shape;
        b.set([x, y + 3, z], topOrn, tp === "slab" ? { type: "bottom" } : tp === "lantern" ? { hanging: "false" } : undefined);
      } else {
        b.set([x, y + 1, z], rail);
        b.set([x, y + 2, z], cap, blockInfo(parseState(cap).name).shape === "stairs" ? { facing: o.dir, half: "bottom" } : undefined);
      }
      // 实心石阶的侧面每 3 级嵌一块雕纹方块（壁面装饰）
      if (carve && o.solid && !woody && i % 3 === 1 && y - 1 >= o.from[1]) b.set([x, y - 1, z], post);
    }
  }
  return { top: [o.from[0] + dx * (o.steps - 1), o.from[1] + o.steps - 1, o.from[2] + dz * (o.steps - 1)] as V3 };
}
