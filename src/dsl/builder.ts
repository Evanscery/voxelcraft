// DSL 核心：Builder。Claude 写的脚本通过它放方块。
// 约定：坐标 [x,y,z]，+x=东 +z=南 +y=上；矩形 [[x1,z1],[x2,z2]] 两端都包含。
import { blockInfo, defaultProps, PROP_DOMAIN } from "../core/blocks.js";
import { formatState, IDENTITY, type Mat2, parseState, transformProps, type Props } from "../core/state.js";
import { VoxelWorld, type EntityData } from "../core/world.js";
import { classify, isStandable } from "../site/classify.js";
import { resolveStyle, STYLES, type Style } from "./style.js";
import type { CraftConfig, MechPart, PartKind } from "../mech/parts.js";

export type V3 = [number, number, number];
export type V2 = [number, number];
export type Rect = [V2, V2];
/** 方块参数：字符串 "spruce_stairs[facing=east]"，或按坐标返回字符串的函数（用于混搭材质） */
export type BlockArg = string | ((x: number, y: number, z: number) => string | null);

export interface Validator {
  isKnown(name: string): boolean; suggest(name: string): string[];
  /** 该方块各属性的合法取值（来自原版 blockstate）；没有时退回内置表 */
  domain?(name: string): Record<string, string[]> | null;
}
export interface BuildIssue { type: string; message: string; line?: number; count?: number; samples?: V3[] }
export interface PillarMeta { x: number; z: number; bottom: number; top: number; size: number }

interface Xf { m: Mat2; t: V3 }

export class BuildLimitError extends Error {}

export class Builder {
  readonly world = new VoxelWorld();
  readonly issues: BuildIssue[] = [];
  readonly logs: string[] = [];
  readonly meta = { pillars: [] as PillarMeta[], terrain: new Set<number>(), notes: [] as string[], anchors: new Set<number>(),
    /** floorplan 登记的房间（世界坐标，rect 为可用室内） */
    rooms: [] as { name: string; use: string; rect: Rect; y: number; height: number }[],
    /** 实体（船等），世界坐标 */
    entities: [] as EntityData[],
    /** 各列已有屋面的最高 y（世界坐标 "x,z"），相交屋顶取高者 */
    roofTops: new Map<string, number>(),
    /** 被挖开（地形方块被删除）的格，fluid_leak 检查场地水是否会灌进来 */
    excavated: new Set<number>(),
    /** 浮在水上 / 悬浮在空中的构件（船、飞艇、浮空岛）：键 → 组号。悬空检查时每组最大的连通块视为有支撑 */
    afloat: new Map<number, number>(),
    /** 机械部件（发动机、螺旋桨、气囊、船体…），世界坐标；b.craft() 设定后由 src/mech 分析 */
    parts: [] as MechPart[],
    craft: null as CraftConfig | null,
    /** craft(cfg, fn) 里放下的格（世界键）；null = 整个建筑 */
    craftCells: null as Set<number> | null,
    /** focal() 标出的特写区域（世界坐标） */
    focals: [] as { name: string; min: number[]; max: number[] }[] };
  private xf: Xf = { m: IDENTITY, t: [0, 0, 0] };
  private resolved = new Map<string, { name: string; props: Props } | null>();
  private issueKeys = new Map<string, BuildIssue>();
  private terrainDepth = 0;
  private seed = 1337;
  maxY = -Infinity; minY = Infinity;
  /** 当前风格（缺省材料来源），见 style.ts */
  st: Style = STYLES.generic;

  constructor(private validator: Validator, public limit = 400_000) {}

  /** 设定风格：预设名（generic/japanese/chinese/medieval/gothic/fantasy）或覆盖字段的对象；返回当前风格 */
  style(p?: string | Partial<Style>): Style { if (p !== undefined) this.st = resolveStyle(p, this.st); return this.st; }

  // ---------------------------------------------------------------- 问题收集
  /** 同类问题只记一次，并定位到脚本行号 */
  issue(type: string, message: string, at?: V3) {
    const k = `${type}:${message}`;
    const ex = this.issueKeys.get(k);
    if (ex) { ex.count = (ex.count ?? 1) + 1; if (at && ex.samples && ex.samples.length < 5) ex.samples.push(at); return; }
    const line = scriptLine(new Error().stack);
    const it: BuildIssue = { type, message, line, count: 1, samples: at ? [at] : undefined };
    this.issueKeys.set(k, it); this.issues.push(it);
  }
  warn(message: string) { this.issue("warning", message); }

  // ---------------------------------------------------------------- 方块解析
  private resolve(block: string): { name: string; props: Props } | null {
    let r = this.resolved.get(block);
    if (r !== undefined) return r;
    try {
      const st = parseState(block);
      if (!this.validator.isKnown(st.name)) {
        const sug = this.validator.suggest(st.name);
        this.issue("unknown_block", `未知方块 "${st.name}"${sug.length ? `，是否想用: ${sug.join(" / ")}` : ""}`);
        r = null;
      } else {
        const info = blockInfo(st.name);
        const props = { ...defaultProps(st.name), ...st.props };
        if (info.shape === "leaves") props.persistent ??= "true";
        r = { name: st.name, props };
      }
    } catch (e: any) {
      this.issue("bad_block", e.message); r = null;
    }
    this.resolved.set(block, r);
    return r;
  }

  /** 校验属性（原版 blockstate 定义的属性与取值）：非法的属性去掉、非法取值退回默认，并记录问题 */
  private propCache = new Map<string, Props>();
  private checkProps(name: string, props: Props): Props {
    const key = `${name}|${JSON.stringify(props)}`;
    const hit = this.propCache.get(key);
    if (hit) return hit;
    // 方块实体（床、箱子、告示牌、旗帜、头颅…）的方块状态 JSON 里没有列出属性（由实体渲染），不能据此把 facing/part 当非法属性删掉
    const r0 = this.validator.domain?.(name) ?? null;
    const real = r0 && !Object.keys(r0).length && /_bed$|chest$|_sign$|_banner$|_head$|_skull$|shulker_box$|^bell$|^decorated_pot$|^conduit$/.test(name) ? null : r0;
    const dom = real ?? PROP_DOMAIN[blockInfo(name).shape];
    const out: Props = { ...props }, def = defaultProps(name);
    for (const [k, v] of Object.entries(props)) {
      if (real && !real[k]) {
        if (!(k in def) && k !== "persistent") this.issue("bad_prop", `${name} 没有属性 ${k}${Object.keys(real).length ? `，可用属性: ${Object.keys(real).join("/")}` : ""}`);
        delete out[k];
      } else if (dom && dom[k] && !dom[k].includes(String(v))) {
        this.issue("bad_prop", `${name} 的属性 ${k}=${v} 非法，可选: ${dom[k].join("/")}`);
        if (def[k] !== undefined && dom[k].includes(def[k])) out[k] = def[k]; else if (dom[k].length) out[k] = dom[k][0]; else delete out[k];
      }
    }
    this.propCache.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- 坐标变换
  /** 局部坐标 → 世界坐标 */
  toWorld(x: number, y: number, z: number): V3 {
    const { m, t } = this.xf;
    return [m[0] * x + m[1] * z + t[0], y + t[1], m[2] * x + m[3] * z + t[2]];
  }
  /** 世界坐标 → 局部坐标（m 是正交整数矩阵，逆 = 转置） */
  toLocal(x: number, y: number, z: number): V3 {
    const { m, t } = this.xf;
    const dx = x - t[0], dz = z - t[2];
    return [m[0] * dx + m[2] * dz, y - t[1], m[1] * dx + m[3] * dz];
  }

  /**
   * 在局部变换下执行 fn。顺序：先镜像，再绕 y 轴顺时针旋转（俯视），再平移。
   * 方块朝向（facing/axis/hinge）会随之自动变换。
   */
  with(opts: { offset?: V3; rotate?: 0 | 90 | 180 | 270; mirror?: "x" | "z" }, fn: (b: this) => void) {
    let m: Mat2 = [1, 0, 0, 1];
    if (opts.mirror === "x") m = [-1, 0, 0, 1];
    if (opts.mirror === "z") m = [1, 0, 0, -1];
    const r = ((opts.rotate ?? 0) % 360 + 360) % 360;
    if (r % 90 !== 0) throw new Error(`rotate 只能是 0/90/180/270，收到 ${opts.rotate}`);
    const R: Record<number, Mat2> = { 0: [1, 0, 0, 1], 90: [0, -1, 1, 0], 180: [-1, 0, 0, -1], 270: [0, 1, -1, 0] };
    m = mul(R[r], m);
    const o = opts.offset ?? [0, 0, 0];
    this.pushXf(m, o, fn);
  }

  /** 先原样执行 fn，再以平面 axis=center 镜像执行一次（center 可为 .5，用于偶数宽度） */
  symmetric(opts: { axis: "x" | "z"; center: number }, fn: (b: this) => void) {
    const c2 = opts.center * 2;
    if (!Number.isInteger(c2)) throw new Error(`symmetric.center 必须是整数或 .5，收到 ${opts.center}`);
    fn(this);
    if (opts.axis === "x") this.pushXf([-1, 0, 0, 1], [c2, 0, 0], fn);
    else this.pushXf([1, 0, 0, -1], [0, 0, c2], fn);
  }

  /** 重复 n 次，每次偏移 step*i；fn 收到 (b, i) */
  repeat(n: number, step: V3, fn: (b: this, i: number) => void) {
    for (let i = 0; i < n; i++) this.pushXf(IDENTITY, [step[0] * i, step[1] * i, step[2] * i], b => fn(b, i));
  }

  private pushXf(m: Mat2, t: V3, fn: (b: this) => void) {
    const prev = this.xf;
    // world = Mc*(Ml*p + tl) + tc
    const tw: V3 = [prev.m[0] * t[0] + prev.m[1] * t[2] + prev.t[0], t[1] + prev.t[1], prev.m[2] * t[0] + prev.m[3] * t[2] + prev.t[2]];
    this.xf = { m: mul(prev.m, m), t: tw };
    try { fn(this); } finally { this.xf = prev; }
  }

  /** 把局部方向（north/east/...）变换到世界方向 */
  worldProps(props: Props): Props { return transformProps(this.xf.m, props); }

  // ---------------------------------------------------------------- 基础操作
  /** 放一个方块。block 可带属性："spruce_stairs[facing=east,half=top]"；props 会覆盖字符串里的属性 */
  set(p: V3, block: BlockArg | null, props?: Props) {
    const [x, y, z] = p.map(Math.round) as V3;
    if (block === null) {
      const w = this.toWorld(x, y, z), k = key3(w);
      if (this.meta.terrain.has(k) && this.terrainDepth === 0) this.meta.excavated.add(k);
      this.world.set(w[0], w[1], w[2], null); this.meta.terrain.delete(k); this.captured?.add(k); return;
    }
    const s = typeof block === "function" ? block(x, y, z) : block;
    if (s === null || s === undefined) return;
    const r = this.resolve(s);
    if (!r) return;
    const w = this.toWorld(x, y, z);
    let merged = this.checkProps(r.name, props ? { ...r.props, ...props } : r.props);
    // 含水：可含水方块放进水里自动 waterlogged；往可含水方块上倒水 → 方块含水而不是被替换（与游戏里用水桶一致）
    const cur = this.world.get(w[0], w[1], w[2]);
    if (cur && this.waterloggable(r.name, merged) && merged.waterlogged === undefined && cur.name === "water" && (cur.props.level ?? "0") === "0") merged = { ...merged, waterlogged: "true" };
    if (cur && r.name === "water" && (merged.level ?? "0") === "0" && this.waterloggable(cur.name, cur.props) && this.terrainDepth === 0) {
      if (cur.props.waterlogged !== "true") this.world.set(w[0], w[1], w[2], formatState({ name: cur.name, props: { ...cur.props, waterlogged: "true" } }));
      return;
    }
    const st = formatState({ name: r.name, props: this.worldProps(merged) });
    if (this.world.size >= this.limit && this.world.getId(w[0], w[1], w[2]) === undefined) {
      throw new BuildLimitError(`方块数超过上限 ${this.limit}，请缩小规模`);
    }
    this.world.set(w[0], w[1], w[2], blockInfo(r.name).shape === "air" ? null : st);
    if (w[1] > this.maxY) this.maxY = w[1];
    if (w[1] < this.minY) this.minY = w[1];
    const k = key3(w);
    if (this.terrainDepth > 0) this.meta.terrain.add(k); else this.meta.terrain.delete(k);
    this.captured?.add(k);
  }

  private captured: Set<number> | null = null;
  /** 当前 capture 中已放的格（craft 回调里就是这台机器到目前为止的方块） */
  capturing(): ReadonlySet<number> | null { return this.captured; }
  /** 执行 fn，返回 fn 放下（含清空）的所有格的世界键；嵌套时外层也收到 */
  capture<T>(fn: () => T): { cells: Set<number>; result: T } {
    const outer = this.captured, cells = new Set<number>();
    this.captured = cells;
    try { return { cells, result: fn() }; } finally { this.captured = outer; if (outer) for (const k of cells) outer.add(k); }
  }
  /** 登记一个机械部件：cells 为世界键或局部坐标，at 为局部坐标；data 里的 facing（north/east/…）换算成世界方向 */
  part(kind: PartKind, o: { at: V3; cells?: Iterable<number> | V3[]; name?: string; data?: Record<string, any> }): MechPart {
    const cells: number[] = [];
    for (const c of o.cells ?? []) cells.push(typeof c === "number" ? c : key3(this.toWorld(c[0], c[1], c[2])));
    const data = { ...(o.data ?? {}) };
    if (typeof data.facing === "string" && data.facing !== "up" && data.facing !== "down") data.facing = this.worldProps({ facing: data.facing }).facing;
    const p: MechPart = { kind, name: o.name, cells, at: this.toWorld(o.at[0], o.at[1], o.at[2]), data };
    this.meta.parts.push(p);
    return p;
  }

  /** 放一个实体（船、盔甲架、物品展示框…）：pos 局部坐标（可带小数，方块中心 = 整数 + 0.5），yaw 为 MC 朝向（0=南 90=西 180=北 270=东），随 with() 变换 */
  entity(id: string, pos: V3, opts: { yaw?: number; nbt?: Record<string, unknown> } = {}) {
    // 连续坐标：方块中心在整数 + 0.5，变换要绕格心做（直接变换 x+0.5 在旋转/镜像后会偏到隔壁格）
    const c = this.toWorld(pos[0] - 0.5, pos[1], pos[2] - 0.5), w: V3 = [c[0] + 0.5, c[1], c[2] + 0.5];
    let yaw: number | undefined;
    if (opts.yaw !== undefined) {
      const r = (opts.yaw * Math.PI) / 180, dx = -Math.sin(r), dz = Math.cos(r), m = this.xf.m;
      const wx = m[0] * dx + m[1] * dz, wz = m[2] * dx + m[3] * dz;
      yaw = Math.round(((Math.atan2(-wx, wz) * 180) / Math.PI + 360) % 360);
    }
    const e: EntityData = { id: id.includes(":") ? id : `minecraft:${id}`, pos: w, ...(yaw !== undefined ? { yaw } : {}), ...(opts.nbt ? { nbt: opts.nbt } : {}) };
    this.meta.entities.push(e);
    return e;
  }

  /** 方块能否含水（有 waterlogged 属性；整块双层台阶除外） */
  waterloggable(name: string, props: Props = {}): boolean {
    if (props.type === "double") return false;
    const real = this.validator.domain?.(name);
    if (real) return !!real.waterlogged;
    return WATERLOGGABLE.has(blockInfo(name).shape) || /(_sign|ladder|chest|_coral_fan|_coral|candle|lightning_rod|scaffolding|conduit|_rail)$/.test(name);
  }

  /** 读局部坐标处的方块（字符串）或 null */
  get(p: V3): string | null {
    const w = this.toWorld(p[0], p[1], p[2]);
    const id = this.world.getId(w[0], w[1], w[2]);
    return id === undefined ? null : this.world.palette[id];
  }
  isEmpty(p: V3) { return this.get(p) === null; }

  /** 实心长方体（两角都包含）。opts.hollow: 只要外壳；opts.onlyEmpty: 不覆盖已有方块 */
  fill(a: V3, b: V3, block: BlockArg | null, opts: { hollow?: boolean; onlyEmpty?: boolean; props?: Props } = {}) {
    const [x0, x1] = sort2(a[0], b[0]), [y0, y1] = sort2(a[1], b[1]), [z0, z1] = sort2(a[2], b[2]);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      if (opts.hollow && x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1) continue;
      if (opts.onlyEmpty && !this.isEmpty([x, y, z])) continue;
      this.set([x, y, z], block, opts.props);
    }
  }
  /** 删除区域内所有方块 */
  clear(a: V3, b: V3) { this.fill(a, b, null); }
  /** 区域内把 from（方块名，忽略属性）替换成 to */
  replace(a: V3, b: V3, from: string, to: BlockArg) {
    const name = parseState(from).name;
    const [x0, x1] = sort2(a[0], b[0]), [y0, y1] = sort2(a[1], b[1]), [z0, z1] = sort2(a[2], b[2]);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const cur = this.get([x, y, z]);
      if (cur && parseState(cur).name === name) this.set([x, y, z], to);
    }
  }
  /** 3D 直线（含两端） */
  line(a: V3, b: V3, block: BlockArg, props?: Props) {
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]));
    for (let i = 0; i <= n; i++) {
      const t = n === 0 ? 0 : i / n;
      this.set([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], block, props);
    }
  }
  /** 竖直圆柱：base 为底面中心 */
  cylinder(o: { base: V3; radius: number; height: number; block: BlockArg; hollow?: boolean; axis?: "x" | "y" | "z" }) {
    const r = o.radius, [cx, cy, cz] = o.base, ax = o.axis ?? "y";
    for (let i = -Math.ceil(r); i <= Math.ceil(r); i++) for (let j = -Math.ceil(r); j <= Math.ceil(r); j++) {
      const d = Math.hypot(i, j);
      if (d > r + 0.3) continue;
      if (o.hollow && d < r - 0.7) continue;
      for (let h = 0; h < o.height; h++) this.set(ax === "y" ? [cx + i, cy + h, cz + j] : ax === "x" ? [cx + h, cy + i, cz + j] : [cx + i, cy + j, cz + h], o.block);
    }
  }
  /** 椭球 */
  ellipsoid(o: { center: V3; radii: V3; block: BlockArg; hollow?: boolean }) {
    const [cx, cy, cz] = o.center, [rx, ry, rz] = o.radii;
    for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x++) for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) for (let z = -Math.ceil(rz); z <= Math.ceil(rz); z++) {
      const d = (x / (rx + 0.3)) ** 2 + (y / (ry + 0.3)) ** 2 + (z / (rz + 0.3)) ** 2;
      if (d > 1) continue;
      if (o.hollow && d < 0.6) continue;
      this.set([cx + x, cy + y, cz + z], o.block);
    }
  }

  // ---------------------------------------------------------------- 工具
  /** 包含两端的等差数组：range(0,12,4) → [0,4,8,12] */
  range(a: number, b: number, step = 1): number[] {
    if (step <= 0) throw new Error("range step 必须 > 0");
    const out: number[] = [];
    if (a <= b) for (let v = a; v <= b + 1e-9; v += step) out.push(Math.round(v));
    else for (let v = a; v >= b - 1e-9; v -= step) out.push(Math.round(v));
    return out;
  }
  /** 按权重随机混搭材质（按坐标确定性），如 mix({cobblestone:3, mossy_cobblestone:1}) */
  mix(weights: Record<string, number>): BlockArg {
    const entries = Object.entries(weights), total = entries.reduce((s, e) => s + e[1], 0);
    return (x, y, z) => {
      let r = hash3(x, y, z, this.seed) * total;
      for (const [b, w] of entries) { if ((r -= w) < 0) return b; }
      return entries[entries.length - 1][0];
    };
  }
  /** 确定性伪随机 [0,1) */
  rand(x = 0, y = 0, z = 0) { return hash3(x, y, z, this.seed + 7); }
  /** 平滑值噪声 [0,1)，scale 越大越平缓 */
  noise(x: number, z: number, scale = 16, seed = 0): number {
    const fx = x / scale, fz = z / scale, ix = Math.floor(fx), iz = Math.floor(fz);
    const sx = smooth(fx - ix), sz = smooth(fz - iz);
    const h = (a: number, b: number) => hash3(a, 0, b, this.seed + seed * 101);
    const top = h(ix, iz) * (1 - sx) + h(ix + 1, iz) * sx, bot = h(ix, iz + 1) * (1 - sx) + h(ix + 1, iz + 1) * sx;
    return top * (1 - sz) + bot * sz;
  }
  /** 分形噪声（多个倍频叠加），比 noise 更自然，适合地形 [0,1) */
  fbm(x: number, z: number, scale = 24, octaves = 4, seed = 0): number {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let i = 0; i < octaves; i++) { sum += this.noise(x * f, z * f, scale, seed + i * 17) * amp; norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  }
  /** 平滑阶跃：x 从 a 到 b 时由 0 平滑过渡到 1（塑造坡顶、坡脚的圆角） */
  smoothstep(a: number, b: number, x: number) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
  clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)); }
  log(...args: unknown[]) { if (this.logs.length < 50) this.logs.push(args.map(a => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")); }
  note(text: string) { this.meta.notes.push(text); }

  /** 地面高度：局部 (x,z) 列中 fromY 以下最高的「实体」方块的 y（跳过树叶、花草、灯等），没有则返回 null */
  groundY(x: number, z: number, fromY = Infinity): number | null {
    const top = Math.min(Math.floor(fromY), this.maxY - this.xf.t[1]);
    for (let y = top; y >= this.minY - this.xf.t[1]; y--) {
      const s = this.get([x, y, z]);
      if (!s) continue;
      const n = parseState(s).name;
      // 天然树木的树干不算地面（场地里的树），否则柱子会立在树干上
      if (isGround(n) && !(classify(n) === "log" && this.isTerrainAt([x, y, z]))) return y;
    }
    return null;
  }

  /** 水面高度：局部 (x,z) 列中最高的液体格 y（穿过栈桥等建筑构件，碰到地形地面即停），没有则返回 null */
  fluidY(x: number, z: number, fromY = Infinity): number | null {
    const top = Math.min(Math.floor(fromY), this.maxY - this.xf.t[1]);
    for (let y = top; y >= this.minY - this.xf.t[1]; y--) {
      const s = this.get([x, y, z]);
      if (!s) continue;
      const st = parseState(s);
      if (classify(st.name) === "fluid" || st.props.waterlogged === "true") return y;
      if (isGround(st.name) && this.isTerrainAt([x, y, z])) return null;
    }
    return null;
  }

  /** 地形地面高度：只认 terrain() 放置的方块（屋顶、平台等建筑构件不算地面），没有则返回 null */
  terrainY(x: number, z: number): number | null {
    for (let y = this.maxY - this.xf.t[1]; y >= this.minY - this.xf.t[1]; y--) {
      const w = this.toWorld(x, y, z);
      if (!this.meta.terrain.has(key3(w))) continue;
      const s = this.get([x, y, z]);
      if (s && isGround(parseState(s).name)) return y;
    }
    return null;
  }
  /** 局部坐标处是否为「非地形」方块（建筑构件） */
  isBuilt(p: V3): boolean {
    const w = this.toWorld(p[0], p[1], p[2]);
    return this.world.getId(w[0], w[1], w[2]) !== undefined && !this.meta.terrain.has(key3(w));
  }

  /** 在 fn 内放置的方块标记为「地形」（分析时和建筑分开统计） */
  /** 该处是否为地形方块（terrain()/tree()/场地预载放置的） */
  isTerrainAt(p: V3): boolean {
    const w = this.toWorld(p[0], p[1], p[2]);
    return this.world.getId(w[0], w[1], w[2]) !== undefined && this.meta.terrain.has(key3(w));
  }

  /** 直接预载一批方块为地形（场地数据，已是合法状态，跳过校验）；方块上限相应提高 */
  preload(blocks: Iterable<[number, number, number, string]>) {
    let n = 0;
    for (const [x, y, z, st] of blocks) {
      this.world.set(x, y, z, st);
      const k = key3([x, y, z]);
      this.meta.terrain.add(k); this.meta.anchors.add(k);
      if (y > this.maxY) this.maxY = y;
      if (y < this.minY) this.minY = y;
      n++;
    }
    this.limit += n;
    return n;
  }

  asTerrain(fn: () => void) { this.terrainDepth++; try { fn(); } finally { this.terrainDepth--; } }

  private afloatGroups = 0;
  /**
   * 悬浮物（飞艇、浮空岛、挂在空中的船）：fn 里新放的方块自成一组，悬空检查只要求这一组自身连成一体
   * （组内最大的连通块视为有支撑；与它断开的碎块仍报悬空）。返回 fn 的返回值
   */
  aloft<T>(fn: () => T): T {
    const before = new Set(this.world.blocks.keys()), g = ++this.afloatGroups;
    try { return fn(); } finally {
      for (const k of this.world.blocks.keys()) if (!before.has(k) && !this.meta.terrain.has(k)) this.meta.afloat.set(k, g);
    }
  }
}

const WATERLOGGABLE = new Set(["stairs", "slab", "fence", "wall", "pane", "trapdoor", "lantern", "chain"]);

/** 能站立的方块（不含树叶、花草、灯链、液体；分类见 site/classify.ts） */
export const isGround = isStandable;

function mul(a: Mat2, b: Mat2): Mat2 {
  return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
}
const sort2 = (a: number, b: number): [number, number] => (a <= b ? [Math.round(a), Math.round(b)] : [Math.round(b), Math.round(a)]);
const smooth = (t: number) => t * t * (3 - 2 * t);
export const key3 = (w: V3) => ((w[0] + 2048) * 4096 + (w[1] + 2048)) * 4096 + (w[2] + 2048);
export function hash3(x: number, y: number, z: number, s: number): number {
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(s, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 从调用栈里找脚本行号（脚本以 filename=script.js 执行） */
export function scriptLine(stack?: string): number | undefined {
  const m = stack && /script\.js:(\d+)/.exec(stack);
  return m ? Number(m[1]) : undefined;
}
