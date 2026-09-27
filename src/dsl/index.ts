// DSL 对外 API：在 Builder 核心之上提供建筑原语、地形、植被。
import { blockInfo } from "../core/blocks.js";
import { CW, DIR_VEC, type Dir, OPPOSITE, parseState, vecToDir } from "../core/state.js";
import { Builder, type BlockArg, type PillarMeta, type Rect, type V2, type V3, type Validator } from "./builder.js";
import { buildRoof, type RoofOptions } from "./roof.js";

export type { V2, V3, Rect, BlockArg };

export class Dsl extends Builder {
  constructor(private v: Validator, limit?: number) { super(v, limit); }
  validatorKnows(n: string) { return this.v.isKnown(n); }

  // ================================================================ 结构构件
  /**
   * 竖柱。bottom 可以是数字或 "ground"（自动向下落到地面，柱脚埋入 1 格）。
   * 原木类方块自动 axis=y；size=2 为 2×2 粗柱（at 为西北角）。
   */
  pillar(o: { at: V2; top: number; bottom?: number | "ground"; block?: string; size?: number }): PillarMeta {
    const size = o.size ?? 1, block = o.block ?? "stripped_spruce_log";
    const [x, z] = o.at;
    let bottom: number;
    if (o.bottom === undefined || o.bottom === "ground") {
      let g: number | null = null;
      for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
        const gy = this.groundY(x + i, z + j, o.top - 1);
        if (gy !== null) g = g === null ? gy : Math.min(g, gy);
      }
      if (g === null) { this.issue("no_ground", `pillar at [${x},${z}] 下方找不到地面，已从 y=${this.minY} 起建`); g = this.minY - 1; }
      bottom = g; // 埋入地面一格：替换地表方块
    } else bottom = o.bottom;
    const props = blockInfo(parseState(block).name).shape === "axis" ? { axis: "y" } : undefined;
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) for (let y = bottom; y <= o.top; y++) this.set([x + i, y, z + j], block, props);
    const w = this.toWorld(x, bottom, z);
    const meta = { x: w[0], z: w[2], bottom: w[1], top: w[1] + (o.top - bottom), size };
    this.meta.pillars.push(meta);
    return { ...meta, x, z, bottom, top: o.top };
  }

  /** 柱网：xs × zs 的每个交点立一根柱。返回柱子列表（可传给 tieBeams） */
  pillarGrid(o: { xs: number[]; zs: number[]; top: number; bottom?: number | "ground"; block?: string; size?: number; skip?: V2[] }): PillarMeta[] {
    const out: PillarMeta[] = [];
    for (const x of o.xs) for (const z of o.zs) {
      if (o.skip?.some(s => s[0] === x && s[1] === z)) continue;
      out.push(this.pillar({ at: [x, z], top: o.top, bottom: o.bottom, block: o.block, size: o.size }));
    }
    return out;
  }

  /** 两点之间的梁（轴对齐时原木方向自动设置） */
  beam(from: V3, to: V3, block = "stripped_spruce_log", opts: { onlyEmpty?: boolean } = {}) {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const axis = d[0] !== 0 && !d[1] && !d[2] ? "x" : d[2] !== 0 && !d[0] && !d[1] ? "z" : "y";
    const props = blockInfo(parseState(block).name).shape === "axis" ? { axis } : undefined;
    const n = Math.max(...d.map(Math.abs));
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0, p: V3 = [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t];
      if (opts.onlyEmpty && !this.isEmpty(p.map(Math.round) as V3)) continue;
      this.set(p, block, props);
    }
  }

  /**
   * 贯（穿枋）：在给定高度把柱网横向串起来。只连接该高度处存在的柱子，
   * 所以坡地上低层的贯会自动变短。extend=贯头伸出柱外的长度。
   */
  tieBeams(o: { pillars: PillarMeta[]; levels: number[]; block?: string; extend?: number; dirs?: ("x" | "z")[] }) {
    const block = o.block ?? "spruce_planks", ext = o.extend ?? 1, dirs = o.dirs ?? ["x", "z"];
    // pillars 里的坐标是局部坐标（pillar() 的返回值）
    for (const y of o.levels) for (const dir of dirs) {
      const rows = new Map<number, number[]>();
      for (const p of o.pillars) {
        if (p.bottom > y || p.top < y) continue;
        const rowKey = dir === "x" ? p.z : p.x, pos = dir === "x" ? p.x : p.z;
        for (let s = 0; s < p.size; s++) {
          if (!rows.has(rowKey + s)) rows.set(rowKey + s, []);
          rows.get(rowKey + s)!.push(pos, pos + p.size - 1);
        }
      }
      for (const [row, ps] of rows) {
        if (ps.length < 4) continue; // 至少两根柱
        const a = Math.min(...ps) - ext, bb = Math.max(...ps) + ext;
        if (dir === "x") this.beam([a, y, row], [bb, y, row], block, { onlyEmpty: true });
        else this.beam([row, y, a], [row, y, bb], block, { onlyEmpty: true });
      }
    }
  }

  /** 平面（楼板/地板） */
  floor(o: { rect: Rect; y: number; block: BlockArg }) {
    const [[x1, z1], [x2, z2]] = o.rect;
    this.fill([x1, o.y, z1], [x2, o.y, z2], o.block);
  }

  /** 沿折线的栏杆（折线各段需轴对齐）。block 默认云杉栅栏 */
  railing(o: { path: V2[]; y: number; block?: string; closed?: boolean; gaps?: V2[]; cap?: string }) {
    const block = o.block ?? "spruce_fence";
    const pts = o.closed ? [...o.path, o.path[0]] : o.path;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, c] = [pts[i], pts[i + 1]];
      const n = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]));
      for (let t = 0; t <= n; t++) {
        const x = Math.round(a[0] + ((c[0] - a[0]) * t) / (n || 1)), z = Math.round(a[1] + ((c[1] - a[1]) * t) / (n || 1));
        if (o.gaps?.some(g => g[0] === x && g[1] === z)) continue;
        this.set([x, o.y, z], block);
        if (o.cap) this.set([x, o.y + 1, z], o.cap);
      }
    }
  }

  /** 平台：地板 + 可选外缘封边 + 周边栏杆（openings 处留口） */
  deck(o: { rect: Rect; y: number; block: BlockArg; railing?: string | false; edge?: string; openings?: V2[] }) {
    this.floor(o);
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    if (o.edge) for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      if (x === x1 || x === x2 || z === z1 || z === z2) this.set([x, o.y - 1, z], o.edge);
    }
    if (o.railing !== false) this.railing({ path: [[x1, z1], [x2, z1], [x2, z2], [x1, z2]], closed: true, y: o.y + 1, block: o.railing ?? "spruce_fence", gaps: o.openings });
  }

  /**
   * 一面直墙（from→to 轴对齐，含两端），高度 height。
   * frame: 木构框架（每 every 格一根柱 + 顶/底梁）；windows: 在框架之间开窗。
   */
  wall(o: {
    from: V2; to: V2; y: number; height: number; block: BlockArg;
    frame?: { block: string; every: number; beams?: boolean };
    windows?: { every: number; width: number; height: number; sill: number; block?: string; offset?: number };
  }) {
    const [a, c] = [o.from, o.to];
    const alongX = a[1] === c[1];
    if (!alongX && a[0] !== c[0]) { this.issue("bad_wall", "wall 的 from/to 必须轴对齐"); return; }
    const n = Math.abs(alongX ? c[0] - a[0] : c[1] - a[1]), sgn = Math.sign(alongX ? c[0] - a[0] : c[1] - a[1]) || 1;
    const P = (t: number, y: number): V3 => (alongX ? [a[0] + sgn * t, y, a[1]] : [a[0], y, a[1] + sgn * t]);
    for (let t = 0; t <= n; t++) for (let y = o.y; y < o.y + o.height; y++) this.set(P(t, y), o.block);
    if (o.windows) {
      const w = o.windows, off = w.offset ?? Math.floor(w.every / 2);
      for (let t = off; t + w.width - 1 <= n - 1; t += w.every) {
        if (t < 1) continue;
        for (let i = 0; i < w.width; i++) for (let y = o.y + w.sill; y < o.y + w.sill + w.height; y++) this.set(P(t + i, y), w.block ?? "glass_pane");
      }
    }
    if (o.frame) {
      const f = o.frame, isLog = blockInfo(parseState(f.block).name).shape === "axis";
      for (let t = 0; t <= n; t += f.every) for (let y = o.y; y < o.y + o.height; y++) this.set(P(t, y), f.block, isLog ? { axis: "y" } : undefined);
      if (n % f.every) for (let y = o.y; y < o.y + o.height; y++) this.set(P(n, y), f.block, isLog ? { axis: "y" } : undefined);
      if (f.beams !== false) for (const y of [o.y, o.y + o.height - 1]) for (let t = 0; t <= n; t++) this.set(P(t, y), f.block, isLog ? { axis: alongX ? "x" : "z" } : undefined);
    }
  }

  /** 四面围合的房间：地板 + 四面墙（参数同 wall），doors 在指定面开门 */
  room(o: {
    rect: Rect; y: number; height: number; wall: BlockArg; floor?: BlockArg;
    frame?: { block: string; every: number; beams?: boolean };
    windows?: { every: number; width: number; height: number; sill: number; block?: string };
    doors?: { side: Dir; at: number; width?: number; block?: string }[];
  }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    if (o.floor) this.floor({ rect: [[x1, z1], [x2, z2]], y: o.y - 1, block: o.floor });
    const sides: [V2, V2][] = [[[x1, z1], [x2, z1]], [[x2, z1], [x2, z2]], [[x2, z2], [x1, z2]], [[x1, z2], [x1, z1]]];
    for (const [f, t] of sides) this.wall({ from: f, to: t, y: o.y, height: o.height, block: o.wall, frame: o.frame, windows: o.windows });
    for (const d of o.doors ?? []) {
      const w = d.width ?? 1;
      for (let i = 0; i < w; i++) {
        const p: V3 = d.side === "north" ? [d.at + i, o.y, z1] : d.side === "south" ? [d.at + i, o.y, z2] : d.side === "west" ? [x1, o.y, d.at + i] : [x2, o.y, d.at + i];
        this.door({ at: p, facing: d.side, block: d.block, hinge: i % 2 ? "right" : "left" });
      }
    }
  }

  /** 两格高的门（自动放上下两半）。facing = 门朝外的方向 */
  door(o: { at: V3; facing: Dir; block?: string; hinge?: "left" | "right" }) {
    const block = o.block ?? "spruce_door";
    const [x, y, z] = o.at;
    // MC 门的 facing 指向「推门进去的方向」，外侧在其反方向；这里用「朝外」更直观
    const f = OPPOSITE[o.facing];
    this.set([x, y, z], block, { facing: f, half: "lower", hinge: o.hinge ?? "left" });
    this.set([x, y + 1, z], block, { facing: f, half: "upper", hinge: o.hinge ?? "left" });
  }

  /** 楼梯：从 from 开始朝 dir 方向每格升 1，width 向右侧扩展；solid 时下方填实 */
  stairs(o: { from: V3; dir: Dir; steps: number; width?: number; block: string; solid?: string }) {
    const [dx, dz] = DIR_VEC[o.dir], [rx, rz] = DIR_VEC[CW[o.dir]];
    for (let i = 0; i < o.steps; i++) for (let w = 0; w < (o.width ?? 1); w++) {
      const x = o.from[0] + dx * i + rx * w, z = o.from[2] + dz * i + rz * w, y = o.from[1] + i;
      this.set([x, y, z], o.block, { facing: o.dir, half: "bottom" });
      if (o.solid) for (let yy = o.from[1]; yy < y; yy++) this.set([x, yy, z], o.solid);
    }
  }

  /** 屋顶（gable 双坡 / hip 四坡 / irimoya 入母屋 / shed 单坡 / pyramid / flat），详见 dsl-reference.md */
  roof(o: RoofOptions) { return buildRoof(this, o); }

  /** 基座：从 top 往下每列填到地面 */
  foundation(o: { rect: Rect; top: number; block: BlockArg }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      const g = this.groundY(x, z, o.top - 1) ?? this.minY;
      for (let y = g + 1; y <= o.top; y++) this.set([x, y, z], o.block);
    }
  }

  // ================================================================ 地形与植被
  /**
   * 地形：每列从 bottom 填到 height(x,z)。表层 surface，其下 subDepth 格 sub，再往下 core。
   * height 可以是常数或函数；可配合 b.noise() 做自然起伏。
   */
  terrain(o: { rect: Rect; height: number | ((x: number, z: number) => number); surface?: string; sub?: string; subDepth?: number; core?: string; bottom?: number }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    const hf = typeof o.height === "number" ? () => o.height as number : o.height;
    const surface = o.surface ?? "grass_block", sub = o.sub ?? "dirt", core = o.core ?? "stone", sd = o.subDepth ?? 3;
    let bottom = o.bottom;
    if (bottom === undefined) {
      let mn = Infinity;
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) mn = Math.min(mn, Math.round(hf(x, z)));
      bottom = mn - 2;
    }
    this.asTerrain(() => {
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        const h = Math.round(hf(x, z));
        for (let y = bottom!; y <= h; y++) this.set([x, y, z], y === h ? surface : y >= h - sd ? sub : core);
      }
    });
  }

  /** 在地面上种树。kind: oak/spruce/birch/cherry/dark_oak/pine */
  tree(o: { at: V2; kind?: "oak" | "spruce" | "birch" | "cherry" | "dark_oak" | "pine"; height?: number; radius?: number }) {
    const kind = o.kind ?? "oak", [x, z] = o.at;
    const g = this.groundY(x, z);
    if (g === null) { this.issue("no_ground", `tree at [${x},${z}] 下方没有地面`); return; }
    const logKind = kind === "pine" ? "spruce" : kind;
    const log = `${logKind}_log`, leaves = `${logKind}_leaves`;
    const h = o.height ?? (kind === "spruce" || kind === "pine" ? 9 : 6), r = o.radius ?? (kind === "spruce" || kind === "pine" ? 3 : 3);
    const base = g + 1, rnd = (a: number, b2: number, c: number) => this.rand(a, b2, c);
    this.asTerrain(() => {
      if (kind === "spruce" || kind === "pine") {
        for (let y = 0; y < h; y++) {
          const layer = h - y, rr = kind === "pine" ? (y > h * 0.55 ? Math.max(1, Math.round((layer / (h * 0.45)) * r)) : 0) : Math.max(0, Math.round((layer / h) * r + (y % 2 ? -0.5 : 0)));
          if (y >= 2 && rr > 0) for (let dx = -rr; dx <= rr; dx++) for (let dz = -rr; dz <= rr; dz++) {
            if (Math.abs(dx) + Math.abs(dz) > rr + 0.5) continue;
            if (this.isEmpty([x + dx, base + y, z + dz])) this.set([x + dx, base + y, z + dz], leaves);
          }
          this.set([x, base + y, z], log, { axis: "y" });
        }
        this.set([x, base + h, z], leaves);
        return;
      }
      for (let y = 0; y < h; y++) this.set([x, base + y, z], log, { axis: "y" });
      const cy = base + h - 1, ry = kind === "cherry" ? Math.max(2, r - 1) : r - 1;
      for (let dx = -r - 1; dx <= r + 1; dx++) for (let dy = -ry; dy <= ry + 1; dy++) for (let dz = -r - 1; dz <= r + 1; dz++) {
        const d = (dx / (r + 0.5)) ** 2 + (dy / (ry + 0.8)) ** 2 + (dz / (r + 0.5)) ** 2;
        if (d > 1 || (d > 0.7 && rnd(x + dx, cy + dy, z + dz) < 0.45)) continue;
        if (this.isEmpty([x + dx, cy + dy, z + dz])) this.set([x + dx, cy + dy, z + dz], leaves);
      }
      if (kind === "cherry" || kind === "dark_oak") for (const d of ["north", "east", "south", "west"] as Dir[]) {
        const [dx, dz] = DIR_VEC[d];
        this.beam([x, cy - 1, z], [x + dx * 2, cy - 1, z + dz * 2], log);
      }
    });
  }

  /** 方向工具：把 (dx,dz) 转为 north/east/south/west */
  dir(dx: number, dz: number): Dir { return vecToDir(dx, dz); }
}

function norm(r: Rect): Rect {
  return [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];
}
