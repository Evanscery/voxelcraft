// DSL 对外 API：在 Builder 核心之上提供建筑原语、地形、植被。
import { blockInfo } from "../core/blocks.js";
import { DIR_VEC, type Dir, OPPOSITE, parseState, vecToDir } from "../core/state.js";
import { Builder, type BlockArg, type PillarMeta, type Rect, type V2, type V3, type Validator } from "./builder.js";
import { buildRoof, type RoofOptions } from "./roof.js";
import { buildBridge, cliffProfile, type BridgeOptions, type CliffOptions } from "./parts.js";
import { profile, type ProfileOptions } from "./profile.js";
import { unkey, VoxelWorld } from "../core/world.js";
import type { SiteData } from "../site/site.js";
import { clearVegetation, reshape, retainingWall, siteY, slopeAt, type ReshapeOptions, type SiteState } from "../site/ops.js";
import { band, facade, stairs, weather, type BandOptions, type FacadeOptions, type StairOptions, type WeatherOptions } from "./facade.js";
import { gridLine, hall, stilts, type HallOptions, type StiltsOptions } from "./hall.js";
import { floorplan, furnish, stairwell, type FloorplanOptions, type FurnishOptions, type StairwellOptions } from "./interior.js";
import { scanSite, type ScanOptions } from "./sitescan.js";
import { adorn, decorate, THEMES, type AdornOptions, type DecorateOptions } from "./decor.js";
import { woodPart } from "./style.js";
import { cells as shapeCells, regularPoly, ring as shapeRing, toShape, type Footprint } from "./shape.js";
import { footprintInfo, ringPillars, ringRailing, terrace, walls, type TerraceOptions, type WallsOptions } from "./forms.js";
import { portal, type PortalOptions } from "./western.js";
import { arch, arcade, battlements, buttress, chimney, column, dome, dormer, ship, spiralStair, stoneBridge, timberFrame, tower, window, type ArcadeOptions, type ArchOptions, type BattlementOptions, type ButtressOptions, type ChimneyOptions, type ColumnOptions, type DomeOptions, type DormerOptions, type ShipOptions, type SpiralOptions, type StoneBridgeOptions, type TimberFrameOptions, type TowerOptions, type WindowOptions } from "./western.js";
import { STYLES } from "./style.js";
import { envelope, gear, hull, pipe, propeller, rope, type EnvelopeOptions, type GearOptions, type HullOptions, type PipeOptions, type PropellerOptions, type RopeOptions } from "./vehicle.js";
import { focal, layout, prefab, variants, type LayoutOptions, type Prefab, type PrefabVariant } from "./layout.js";
import { aeroBlock, craft, engine, shaft, weigh, type EngineOptions, type ShaftOptions } from "./mech.js";
import type { AeroRole } from "../mech/aero.js";
import { gameCatalog, moddedBlocks } from "../core/game.js";
import type { CraftConfig } from "../mech/parts.js";
import { boat, fountain, moat, pier, pool, stream, well, type BoatOptions, type FountainOptions, type MoatOptions, type PierOptions, type PoolOptions, type StreamOptions, type WellOptions } from "./water.js";

export type { V2, V3, Rect, BlockArg };

export class Dsl extends Builder {
  constructor(private v: Validator, limit?: number) { super(v, limit); }
  validatorKnows(n: string) { return this.v.isKnown(n); }

  // ================================================================ 场地（真实地形）
  site?: SiteState;
  /** 预载场地：所有方块标为地形（child 在执行脚本前调用） */
  loadSite(data: SiteData) {
    const w = VoxelWorld.fromModel(data.model);
    const it = function* () { for (const [k, id] of w.blocks) { const [x, y, z] = unkey(k); yield [x, y, z, w.palette[id]] as [number, number, number, string]; } };
    this.preload(it());
    this.site = { data, W: data.size[0], D: data.size[1], ops: [] };
  }
  private needSite(fn: string): SiteState {
    if (!this.site) throw new Error(`${fn}() 需要场地：本任务没有加载场地（voxel_start 的 site 参数）`);
    return this.site;
  }
  /** 场地原始地面高度（不含树、草、水；不受之后的改动影响） */
  siteY(x: number, z: number) { return siteY(this.needSite("siteY"), x, z); }
  /** 场地原始坡度（格/格，半径 r 内最大值） */
  slopeAt(x: number, z: number, r = 2) { return slopeAt(this.needSite("slopeAt"), x, z, r); }
  /** 场地信息：{size:[W,D], ground:{min,max}}，局部坐标 x∈[0,W)、z∈[0,D) */
  siteInfo() { const s = this.needSite("siteInfo"); return { size: s.data.size, ground: { min: Math.min(...s.data.ground), max: Math.max(...s.data.ground) } }; }
  /** 平整：rect 内地面挖填到 y（常数或函数），外圈 blend 格平滑过渡。返回 {cut, fill} */
  grade(o: ReshapeOptions) { return reshape(this, o, "both", "grade"); }
  /** 挖方：只挖不填（地下室、嵌入山体的基座） */
  excavate(o: ReshapeOptions) { return reshape(this, o, "cut", "excavate"); }
  /** 填方：只填不挖（台地、护坡） */
  embank(o: ReshapeOptions) { return reshape(this, o, "fill", "embank"); }
  /** 清除 rect（外扩 margin，默认 2）内的整棵树与地表植物，返回 {trees, removed} */
  clearVegetation(o: { rect: Rect; margin?: number; plants?: boolean }) { return clearVegetation(this, o); }
  /** 挡土墙：沿折线从地面砌到 top（常数或函数） */
  retainingWall(o: { path: V2[]; top: number | ((x: number, z: number) => number); block?: string; cap?: string }) { return retainingWall(this, o); }
  /** 选址扫描：枚举主体 + 前方平台的位置与朝向，返回定量打分的候选（见 sitescan.ts） */
  scanSite(o: ScanOptions) { return scanSite(this, o); }

  // ================================================================ 组合构件 / 立面 / 室内
  /** 木构殿堂：自动台基/柱网 + 回廊 + 开间立面 + 斗栱 + 入母屋（见 hall.ts） */
  hall(o: HallOptions) { return hall(this, o); }
  /** 懸造柱网 + 平台（见 hall.ts） */
  stilts(o: StiltsOptions) { return stilts(this, o); }
  /** 按开间组织的立面：柱、长押、各开间填充（白壁/板壁/格子/蔀戸/门/窗） */
  facade(o: FacadeOptions) { return facade(this, o); }
  /** 线脚：沿墙外侧的水平挑线（檐口、勒脚、腰线） */
  band(o: BandOptions) { return band(this, o); }
  /** 风化 / 纹理：按成簇噪声把方块换成同色系变体 */
  weather(o: WeatherOptions) { return weather(this, o); }
  /** 室内分隔：按用途划分房间、自动门洞、布置家具 */
  floorplan(o: FloorplanOptions) { return floorplan(this, o); }
  /** 按用途布置一个房间 */
  furnish(o: FurnishOptions) { return furnish(this, o); }
  /** 楼梯间：楼梯 + 上层楼板开洞 + 栏杆 */
  stairwell(o: StairwellOptions) { return stairwell(this, o); }
  /** 房间软装：地毯、墙饰、墙角、桌面、天花梁、补灯（furnish 默认已调用，密度 0.5） */
  decorate(o: DecorateOptions) { return decorate(this, o); }
  /** 外立面点缀：窗台花箱、百叶、门灯、门楣旗帜、爬藤 */
  adorn(o: AdornOptions) { return adorn(this, o); }
  /** 装饰主题名列表 */
  themes() { return Object.keys(THEMES); }

  // ================================================================ 多边形平面
  /** 正多边形 footprint：center 中心、r 外接圆半径、sides 边数（8=八角、6=六角）；八角形四条边轴对齐，六角形南北两边水平 */
  regular(center: V2, r: number, sides: number, rot?: number): Footprint { return { regular: { center, r, sides, rot } }; }
  /** 圆形 footprint */
  circle(center: V2, r: number): Footprint { return { circle: { center, r } }; }
  /** footprint 信息：cells 全部格、ring 边界格、center、bbox、edges（每条边的中点/朝外方向/长度）、corners（顶点处的格） */
  footprint(fp: Footprint) { return footprintInfo(fp); }
  /** 沿多边形轮廓的围墙（角柱、每边开窗、在某条边开门、压顶） */
  walls(o: WallsOptions) { return walls(this, o); }
  /** 沿轮廓立柱（默认每个顶点一根；every 按弧长均布；inset 向内收） */
  ringPillars(o: { fp: Footprint; top: number; bottom?: number | "ground"; block?: string; every?: number; base?: string; inset?: number }) { return ringPillars(this, o); }

  // ================================================================ 通用 / 西式 / 奇幻构件
  /** 风格预设名列表 */
  styles() { return Object.keys(STYLES); }
  /** 在墙上开拱洞（round/pointed/segmental/flat），可加拱圈 */
  arch(o: ArchOptions) { return arch(this, o); }
  /** 拱廊 */
  arcade(o: ArcadeOptions) { return arcade(this, o); }
  /** 开窗：glass/arched/pointed/rose/leaded/shutter/lattice */
  window(o: WindowOptions) { return window(this, o); }
  /** 柱式（柱础 + 柱身 + 柱头） */
  column(o: ColumnOptions) { return column(this, o); }
  /** 扶壁（可选飞扶壁） */
  buttress(o: ButtressOptions) { return buttress(this, o); }
  /** 城垛（沿 path 或 fp 一圈） */
  battlements(o: BattlementOptions) { return battlements(this, o); }
  /** 半木构墙 */
  timberFrame(o: TimberFrameOptions) { return timberFrame(this, o); }
  /** 烟囱 */
  chimney(o: ChimneyOptions) { return chimney(this, o); }
  /** 老虎窗（主屋顶之后调用） */
  dormer(o: DormerOptions) { return dormer(this, o); }
  /** 穹顶 / 洋葱顶 */
  dome(o: DomeOptions) { return dome(this, o); }
  /** 塔（多边形/圆形墙身 + 分层 + 锥顶/穹顶/洋葱顶/平顶城垛） */
  tower(o: TowerOptions) { return tower(this, o); }
  portal(o: PortalOptions) { return portal(this, o); }
  /** 螺旋楼梯 */
  spiralStair(o: SpiralOptions) { return spiralStair(this, o); }
  /** 方块帆船 */
  ship(o: ShipOptions) { return ship(this, o); }
  hull(o: HullOptions) { return hull(this, o); }
  envelope(o: EnvelopeOptions) { return envelope(this, o); }
  propeller(o: PropellerOptions) { return propeller(this, o); }
  gear(o: GearOptions) { return gear(this, o); }
  pipe(o: PipeOptions) { return pipe(this, o); }
  rope(o: RopeOptions) { return rope(this, o); }
  // ================================================================ 规模化
  /** 可复用构件模板（正面朝南、原点为落位点），v 提供按种子变化的随机数；返回 {place({at, facing}), placeAll(spots)} */
  prefab(name: string, fn: (b: this, v: PrefabVariant) => unknown) { return prefab(this, name, fn as any); }
  /** 落位点：grid / ring / path（沿路两侧，面朝路）/ scatter；y 默认取地面 + 1 */
  layout(o: LayoutOptions) { return layout(this, o); }
  /** 标出要给特写的区域（成品与评论员额外出近景） */
  variants(list: Prefab[], o?: { weights?: number[]; seed?: number }) { return variants(this, list, o); }
  focal(name: string, box: [V3, V3] | { at: V3; r?: number }) { return focal(this, name, box); }

  /** 动力源（蒸汽 / 内燃 / 魔导 / 发条），登记为机械部件；返回 output 接传动轴 */
  engine(o: EngineOptions) { return engine(this, o); }
  /** 传动轴（直角折线），把 engine.output 接到螺旋桨 / 机器 */
  shaft(o: ShaftOptions) { return shaft(this, o); }
  /** 声明整机（airship / ship / machine）：构建后自动做机械分析（质量、浮力、配平、推力、动力链、操纵面） */
  craft<T>(cfg: CraftConfig, fn?: () => T) { return craft(this, cfg, fn); }
  /** 称重：到这一行为止（craft 回调里即这台机器）已放方块的质量 t、重心 com（局部坐标）、各气体所需囊内体积 need（m³） */
  weigh() { return weigh(this); }
  /** Create Aeronautics：这局游戏里某个角色（assembler / levitite / burner / vent / envelope / propeller / bearing / sail / source / kinetic / helm / sensor）的真实方块 id */
  aeroBlock(role: AeroRole, prefer?: string) { return aeroBlock(this, role, prefer); }
  /** 这局游戏装的模组与可用的模组方块（按关键字过滤，最多 60 个）；没有游戏目录时为空 */
  gameBlocks(query?: string) {
    const c = gameCatalog();
    return { mods: c?.mods.map(m => m.id) ?? [], blocks: moddedBlocks().filter(id => !query || id.includes(query)).slice(0, 60) };
  }

  // ================================================================ 水景与液体
  /** 水池（fp 任意平面；natural 自然池塘）：池壁、池底、压顶，悬空处补到实地。fluid:"lava" 做岩浆池 */
  pool(o: PoolOptions) { return pool(this, o); }
  /** 溪流 / 水渠：沿 path 下行，水面只降不升，地面变低处自动跌水 */
  stream(o: StreamOptions) { return stream(this, o); }
  /** 护城河：围着 fp 一圈 */
  moat(o: MoatOptions) { return moat(this, o); }
  /** 多层喷泉 */
  fountain(o: FountainOptions) { return fountain(this, o); }
  /** 井（井栏 + 可选井亭） */
  well(o: WellOptions) { return well(this, o); }
  /** 码头 / 栈桥（桩柱插到水底） */
  pier(o: PierOptions) { return pier(this, o); }
  /** 船（实体），自动浮在水面 */
  boat(o: BoatOptions) { return boat(this, o); }

  // ================================================================ 结构构件
  /**
   * 竖柱。bottom 可以是数字或 "ground"（自动向下落到地面，柱脚埋入 1 格）。
   * 原木类方块自动 axis=y；size=2 为 2×2 粗柱（at 为西北角）。
   */
  pillar(o: { at: V2; top: number; bottom?: number | "ground"; block?: string; size?: number; base?: string; baseHeight?: number }): PillarMeta {
    const size = o.size ?? 1, block = o.block ?? this.st.post;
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
    // 础石：柱脚（落地时含埋入地面的一格）换成 base，露出 baseHeight 格
    const grounded = o.bottom === undefined || o.bottom === "ground";
    const baseTop = o.base ? (grounded ? bottom : bottom - 1) + (o.baseHeight ?? 1) : bottom - 1;
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) for (let y = bottom; y <= o.top; y++) {
      if (y <= baseTop) this.set([x + i, y, z + j], o.base!);
      else this.set([x + i, y, z + j], block, props);
    }
    // 粗柱落在起伏的地面上时，个别柱脚格下面可能是空的：把那一格的础石向下补到实地（最多 12 格）
    if (grounded) for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
      for (let y = bottom - 1, n = 0; n < 12 && y > this.minY && this.isEmpty([x + i, y, z + j]); y--, n++) this.set([x + i, y, z + j], o.base ?? block, o.base ? undefined : props);
    }
    const w = this.toWorld(x, bottom, z);
    const meta = { x: w[0], z: w[2], bottom: w[1], top: w[1] + (o.top - bottom), size };
    this.meta.pillars.push(meta);
    return { ...meta, x, z, bottom, top: o.top };
  }

  /** 柱网：xs × zs 的每个交点立一根柱。返回柱子列表（可传给 tieBeams） */
  pillarGrid(o: { xs: number[]; zs: number[]; top: number; bottom?: number | "ground"; block?: string; size?: number; skip?: V2[]; base?: string; baseHeight?: number }): PillarMeta[] {
    const out: PillarMeta[] = [];
    for (const x of o.xs) for (const z of o.zs) {
      if (o.skip?.some(s => s[0] === x && s[1] === z)) continue;
      out.push(this.pillar({ at: [x, z], top: o.top, bottom: o.bottom, block: o.block, size: o.size, base: o.base, baseHeight: o.baseHeight }));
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
   * 贯（穿枋）：在给定高度把柱网横向串起来。只连接同一行里相邻、且在该高度都存在的两根柱子，
   * 所以坡地上低层的贯会自动变短；clip（默认开）时整段会穿过山体的贯不放，贯头只伸进空中。
   */
  tieBeams(o: { pillars: PillarMeta[]; levels: number[]; block?: string; extend?: number; dirs?: ("x" | "z")[]; clip?: boolean; thin?: boolean }) {
    const block = o.block ?? woodPart(this.st.wood, "planks"), ext = o.extend ?? 1, dirs = o.dirs ?? ["x", "z"], clip = o.clip ?? true;
    // pillars 里的坐标是局部坐标（pillar() 的返回值）
    for (const y of o.levels) for (const dir of dirs) {
      const rows = new Map<number, [number, number][]>();
      for (const p of o.pillars) {
        if (p.bottom > y || p.top < y) continue;
        const rowKey = dir === "x" ? p.z : p.x, pos = dir === "x" ? p.x : p.z;
        // thin：粗柱只在第一排串一道贯（不做成两道并排的厚带）
        for (let s = 0; s < (o.thin ? 1 : p.size); s++) {
          if (!rows.has(rowKey + s)) rows.set(rowKey + s, []);
          rows.get(rowKey + s)!.push([pos, pos + p.size - 1]);
        }
      }
      const at = (row: number, t: number): V3 => (dir === "x" ? [t, y, row] : [row, y, t]);
      for (const [row, spans] of rows) {
        if (spans.length < 2) continue; // 至少两根柱
        spans.sort((a, c) => a[0] - c[0]);
        const segs: [number, number][] = [];
        for (let i = 0; i + 1 < spans.length; i++) segs.push([spans[i][1] + 1, spans[i + 1][0] - 1]);
        for (const [a, c] of segs) {
          if (clip) { let hit = false; for (let t = a; t <= c && !hit; t++) hit = this.isTerrainAt(at(row, t)); if (hit) continue; }
          if (c >= a) this.beam(at(row, a), at(row, c), block, { onlyEmpty: true });
        }
        // 贯头：两端伸出 ext 格（只伸进空中）
        for (const [from, sgn] of [[spans[0][0] - 1, -1], [spans[spans.length - 1][1] + 1, 1]] as const) for (let k = 0; k < ext; k++) {
          const p = at(row, from + sgn * k);
          if (!this.isEmpty(p)) break;
          this.set(p, block, blockInfo(parseState(block).name).shape === "axis" ? { axis: dir } : undefined);
        }
      }
    }
  }

  /**
   * 平面（楼板/地板）。pattern 用 alt 方块做纹样：border 镶边、stripes-x/stripes-z 条纹（木地板的铺向）、checker 棋盘。
   */
  floor(o: { rect?: Rect; fp?: Footprint; y: number; block: BlockArg; pattern?: "border" | "stripes-x" | "stripes-z" | "checker"; alt?: string; every?: number }) {
    if (o.fp && !o.rect) {
      // 多边形楼板：border 镶边取边界格，条纹/棋盘按坐标
      const sh = toShape(o.fp), cs = shapeCells(sh), edge = new Set(shapeRing(sh, cs).map(c => `${c[0]},${c[1]}`)), k = Math.max(1, o.every ?? (o.pattern === "checker" ? 1 : 2));
      for (const [x, z] of cs) {
        const alt = !!o.alt && (o.pattern === "border" ? edge.has(`${x},${z}`) : o.pattern === "stripes-x" ? ((z % (2 * k)) + 2 * k) % (2 * k) >= k
          : o.pattern === "stripes-z" ? ((x % (2 * k)) + 2 * k) % (2 * k) >= k : o.pattern === "checker" ? (((Math.floor(x / k) + Math.floor(z / k)) % 2) + 2) % 2 === 1 : false);
        this.set([x, o.y, z], alt ? o.alt! : o.block);
      }
      return;
    }
    if (!o.rect) throw new Error("floor 需要 rect 或 fp");
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    if (!o.pattern || !o.alt) { this.fill([x1, o.y, z1], [x2, o.y, z2], o.block); return; }
    const k = Math.max(1, o.every ?? (o.pattern === "checker" ? 1 : 2));
    const useAlt = (x: number, z: number) =>
      o.pattern === "border" ? x === x1 || x === x2 || z === z1 || z === z2
        : o.pattern === "stripes-x" ? ((z - z1) % (2 * k)) >= k
          : o.pattern === "stripes-z" ? ((x - x1) % (2 * k)) >= k
            : (Math.floor((x - x1) / k) + Math.floor((z - z1) / k)) % 2 === 1;
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) this.set([x, o.y, z], useAlt(x, z) ? o.alt : o.block);
  }

  /**
   * 沿折线的栏杆（折线各段需轴对齐）。block 默认取风格的 railing。
   * style: fence 单层栅栏；balustrade 栅栏 + 横放原木扶手（2 格高）+ 每 every 格（默认 6）一根与扶手齐平的望柱；
   * parapet 实心矮墙（block 用整块或墙，cap 压顶）。
   */
  railing(o: { path: V2[]; y: number; block?: string; closed?: boolean; gaps?: V2[]; cap?: string; style?: "fence" | "balustrade" | "parapet"; post?: string; every?: number }) {
    const style = o.style ?? "fence";
    const block = o.block ?? (style === "parapet" ? this.st.masonry : this.st.railing);
    const wood = block.replace(/^minecraft:/, "").replace(/_(fence|wall|planks)$/, "");
    const known = (n: string) => this.v.isKnown(n);
    const cap = o.cap ?? (style === "balustrade" ? [`stripped_${wood}_log`, `${wood}_slab`, "spruce_slab"].find(known) : style === "parapet" ? [`${wood}_slab`, `${wood.replace(/s$/, "")}_slab`].find(known) : undefined);
    const post = style === "balustrade" ? o.post ?? [`stripped_${wood}_log`, `${wood}_planks`, `${wood}_log`].find(known) ?? block : o.post;
    // 望柱默认每 6 格一根：再密（尤其是点缀色的望柱）远看像一排城垛
    const every = Math.max(2, o.every ?? (style === "balustrade" ? 6 : 4));
    const pts = o.closed ? [...o.path, o.path[0]] : o.path;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, c] = [pts[i], pts[i + 1]];
      const n = Math.max(Math.abs(c[0] - a[0]), Math.abs(c[1] - a[1]));
      // 望柱在每段上均分（关于段中点对称），留口两侧各一根
      const postAt = new Set(gridLine(0, n, every));
      for (let t = 0; t <= n; t++) {
        const x = Math.round(a[0] + ((c[0] - a[0]) * t) / (n || 1)), z = Math.round(a[1] + ((c[1] - a[1]) * t) / (n || 1));
        if (o.gaps?.some(g => g[0] === x && g[1] === z)) continue;
        if (t === 0 && i > 0) continue; // 折点只放一次
        const nx = (d: number) => [Math.round(a[0] + ((c[0] - a[0]) * (t + d)) / (n || 1)), Math.round(a[1] + ((c[1] - a[1]) * (t + d)) / (n || 1))];
        const byGap = !!o.gaps?.some(g => [nx(1), nx(-1)].some(p => p[0] === g[0] && p[1] === g[1]));
        const isPost = post !== undefined && (postAt.has(t) || byGap);
        // 扶手：半砖，或（balustrade 默认）顺着栏杆方向横放的去皮原木，栏杆 2 格高、远看是一道实在的木扶手，不是一条细线
        const along = Math.abs(c[0] - a[0]) >= Math.abs(c[1] - a[1]) ? "x" : "z";
        const capProps: Record<string, string> | undefined = cap?.endsWith("_slab") ? { type: "bottom" } : cap && /_log$|_wood$/.test(cap) ? { axis: along } : undefined;
        // 望柱与扶手齐平：点缀色的望柱通高 2 格，扶手在望柱之间连续（凸出的方块远看像城垛）
        if (isPost) { this.set([x, o.y, z], post!, axisY(post!)); if (cap) this.set([x, o.y + 1, z], post!, axisY(post!)); }
        else { this.set([x, o.y, z], block); if (cap) this.set([x, o.y + 1, z], cap, capProps); }
      }
    }
  }

  /** 平台：地板 + 可选外缘封边 + 周边栏杆（openings 处留口） */
  deck(o: { rect?: Rect; fp?: Footprint; y: number; block: BlockArg; pattern?: "border" | "stripes-x" | "stripes-z" | "checker"; alt?: string; every?: number; railing?: string | false; edge?: string; openings?: V2[]; cap?: string }) {
    this.floor(o);
    if (o.fp && !o.rect) {
      const sh = toShape(o.fp);
      if (o.edge) for (const [x, z] of shapeRing(sh)) this.set([x, o.y - 1, z], o.edge);
      if (o.railing !== false) ringRailing(this, { fp: o.fp, y: o.y + 1, block: o.railing ?? this.st.railing, cap: o.cap, openings: o.openings });
      return;
    }
    if (!o.rect) throw new Error("deck 需要 rect 或 fp");
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    if (o.edge) for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
      if (x === x1 || x === x2 || z === z1 || z === z2) this.set([x, o.y - 1, z], o.edge);
    }
    if (o.railing !== false) this.railing({ path: [[x1, z1], [x2, z1], [x2, z2], [x1, z2]], closed: true, y: o.y + 1, block: o.railing ?? this.st.railing, gaps: o.openings });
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
        for (let i = 0; i < w.width; i++) for (let y = o.y + w.sill; y < o.y + w.sill + w.height; y++) this.set(P(t + i, y), w.block ?? this.st.glass);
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
    const block = o.block ?? this.st.door;
    const [x, y, z] = o.at;
    // MC 门的 facing 指向「推门进去的方向」，外侧在其反方向；这里用「朝外」更直观
    const f = OPPOSITE[o.facing];
    this.set([x, y, z], block, { facing: f, half: "lower", hinge: o.hinge ?? "left" });
    this.set([x, y + 1, z], block, { facing: f, half: "upper", hinge: o.hinge ?? "left" });
  }

  /** 楼梯：从 from 朝 dir 每格升 1，width 向右扩展，solid 填实下方；railing 两侧栏杆 + 端柱 + 雕饰侧帮（见 facade.ts） */
  stairs(o: StairOptions) { return stairs(this, o); }

  /**
   * 斗栱/挑檐托架：沿矩形外周、从墙线向外逐层挑出倒置楼梯，承托屋檐。
   * depth=挑出层数；every=每隔几格一组（1 为连续的叠涩檐口）；y=最下一层高度。
   */
  corbels(o: { rect: Rect; y: number; block: string; depth?: number; every?: number; style?: "step" | "bracket"; arm?: string }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect), depth = o.depth ?? 2, every = Math.max(1, o.every ?? 1);
    const sides: { dir: Dir; pts: V2[] }[] = [
      { dir: "north", pts: this.range(x1, x2).map(x => [x, z1] as V2) }, { dir: "south", pts: this.range(x1, x2).map(x => [x, z2] as V2) },
      { dir: "west", pts: this.range(z1, z2).map(z => [x1, z] as V2) }, { dir: "east", pts: this.range(z1, z2).map(z => [x2, z] as V2) },
    ];
    for (const { dir, pts } of sides) {
      const [dx, dz] = DIR_VEC[dir];
      // 每边按 every 均分（关于中点对称，与 facade 的柱位一致）
      const at = new Set(every > 1 ? gridLine(0, pts.length - 1, every) : pts.map((_, i) => i));
      pts.forEach(([x, z], i) => {
        if (!at.has(i)) return;
        for (let d = 1; d <= depth; d++) {
          // 第 d 层挑出 d 格、升高 d-1 格；楼梯倒置、背面朝外，下沿形成阶梯状托架
          this.set([x + dx * d, o.y + d - 1, z + dz * d], o.block, { facing: OPPOSITE[dir], half: "top" });
          for (let k = 1; k < d; k++) this.set([x + dx * k, o.y + d - 1, z + dz * k], o.block, { facing: OPPOSITE[dir], half: "top" });
        }
        // 斗栱式：最外一层向左右各伸出一臂（一斗三升），托架呈 T 形，朵朵分明
        if (o.style === "bracket") {
          const [px, pz] = [dz, dx], top = o.y + depth - 1;
          for (const s of [1, -1]) {
            const p: V3 = [x + dx * depth + px * s, top, z + dz * depth + pz * s];
            this.set(p, o.arm ?? o.block, { facing: vecToDir(-px * s, -pz * s), half: "top" });
          }
        }
      });
    }
  }

  /** 拱桥（举折曲线：两端陡、中央缓），详见 dsl-reference.md */
  bridge(o: BridgeOptions | (StoneBridgeOptions & { kind: "stone_arch" })) { return "kind" in o && o.kind === "stone_arch" ? stoneBridge(this, o) : buildBridge(this, o as BridgeOptions); }

  /** 分段曲线（举折）：返回 {segs, heights, total}，可用于任何「由缓到陡」的剖面 */
  profile(o: ProfileOptions) { return profile(o); }

  /** 崖壁剖面：返回 d → 高度的函数（坡脚缓 → 崖面陡 → 坡顶圆角），配合 terrain 使用 */
  cliffProfile(o: CliffOptions) { return cliffProfile(o); }

  /** 屋顶（gable 双坡 / hip 四坡 / irimoya 入母屋 / shed 单坡 / pyramid / flat），详见 dsl-reference.md */
  roof(o: RoofOptions) { return buildRoof(this, o); }

  /**
   * 基座：从 top 往下每列填到地面。batter（石垣收分）：外圈每低 batter 格（true=3）向外多出一圈，
   * 边沿用 edge 楼梯收口（默认按 block 推断），高台基不再是一堵笔直的墙
   */
  /** 基座这一列从哪一格之上开始填：地面（含正好在 top 处的地面）；场地上找不到地面时退回原始地面高度，绝不一路填到世界底部 */
  foundationBase(x: number, z: number, top: number): number | null {
    const g = this.groundY(x, z, top);
    if (g !== null) return g;
    if (this.site) { const w = this.toWorld(x, 0, z); return siteY(this.site, w[0], w[2]) - w[1]; }
    return this.minY;
  }
  terrace(o: TerraceOptions) { return terrace(this, o); }
  foundation(o: { rect?: Rect; fp?: Footprint; top: number; block: BlockArg; batter?: boolean | number; edge?: string }) {
    let tallest = 0;
    const column = (x: number, z: number) => {
      const g = this.foundationBase(x, z, o.top);
      if (g === null) return;
      for (let y = g + 1; y <= o.top; y++) this.set([x, y, z], o.block);
      tallest = Math.max(tallest, o.top - g);
    };
    const warn = () => {
      if (tallest > 6 && !o.batter) this.issue("tall_plinth", `foundation 最高处是 ${tallest} 格的一整堵直墙（像一块巨石墩）：改用 terrace({fp, top, rise, ledge}) 一级级退台到地面，或 batter，或把建筑抬在柱子/吊脚上`);
    };
    if (o.fp && !o.rect) { for (const [x, z] of shapeCells(toShape(o.fp))) column(x, z); warn(); return; }
    if (!o.rect) throw new Error("foundation 需要 rect 或 fp");
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) column(x, z);
    warn();
    if (!o.batter) return;
    const per = o.batter === true ? 3 : Math.max(1, o.batter);
    const fam = typeof o.block === "string" ? parseState(o.block).name.replace(/s$/, "") : "stone_brick";
    const edge = o.edge ?? (this.v.isKnown(`${fam}_stairs`) ? `${fam}_stairs` : "stone_brick_stairs");
    for (let d = 1; d <= 8; d++) {
      const topY = o.top - per * d;
      let placed = 0;
      const ring: [number, number, Dir][] = [];
      for (let x = x1 - d; x <= x2 + d; x++) { ring.push([x, z1 - d, "south"]); ring.push([x, z2 + d, "north"]); }
      for (let z = z1 - d + 1; z <= z2 + d - 1; z++) { ring.push([x1 - d, z, "east"]); ring.push([x2 + d, z, "west"]); }
      for (const [x, z, inward] of ring) {
        const g = this.groundY(x, z, topY);
        if (g === null || topY <= g) continue;
        for (let y = g + 1; y < topY; y++) this.set([x, y, z], o.block);
        this.set([x, topY, z], edge, { facing: inward, half: "bottom" });
        placed++;
      }
      if (!placed) break;
    }
  }

  // ================================================================ 地形与植被
  /**
   * 地形：每列从 bottom 填到 height(x,z)。表层 surface，其下 subDepth 格 sub，再往下 core。
   * height 可以是常数或函数；可配合 b.noise() 做自然起伏。
   */
  terrain(o: {
    rect: Rect; height: number | ((x: number, z: number) => number); surface?: BlockArg; sub?: string; subDepth?: number; core?: string; bottom?: number;
    /** 坡度自适应（默认开启，指定 surface 时关闭）：缓坡草地、中坡土石混杂、陡坡/崖面露出岩石 */
    auto?: boolean; rock?: BlockArg; scree?: BlockArg;
    /** 内部列只填到「最低邻列表面 - shell」为止（看不见的地下不填，省方块）；边缘列始终填满以保持剖面完整 */
    shell?: number;
  }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect);
    const hf = typeof o.height === "number" ? () => o.height as number : o.height;
    const auto = o.auto ?? o.surface === undefined;
    const surface = o.surface ?? "grass_block", sub = o.sub ?? "dirt", core = o.core ?? "stone", sd = o.subDepth ?? 3;
    // 默认材质按平滑噪声成片分布（岩层、土斑成簇），避免逐块随机造成的斑驳噪点
    const rock = o.rock ?? ((x: number, y: number, z: number) => (this.noise(x + y, z - y, 6, 11) < 0.55 ? "stone" : "andesite"));
    const scree = o.scree ?? ((x: number, _y: number, z: number) => { const n = this.noise(x, z, 5, 12); return n < 0.5 ? "grass_block" : n < 0.8 ? "coarse_dirt" : "rooted_dirt"; });
    const H = (x: number, z: number) => Math.round(hf(x, z));
    let bottom = o.bottom;
    if (bottom === undefined) {
      let mn = Infinity;
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) mn = Math.min(mn, Math.round(hf(x, z)));
      bottom = mn - 2;
    }
    this.asTerrain(() => {
      const shell = o.shell ?? 4;
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        const h = H(x, z);
        let from = bottom!;
        if (x > x1 && x < x2 && z > z1 && z < z2) {
          const lo = Math.min(H(x + 1, z), H(x - 1, z), H(x, z + 1), H(x, z - 1), h);
          from = Math.max(bottom!, lo - shell);
        }
        if (!auto) { for (let y = from; y <= h; y++) this.set([x, y, z], y === h ? surface : y >= h - sd ? sub : core); continue; }
        // 该列与四邻的最大高差决定地表：≤1 草地，2 土石混杂，≥3 岩石（整列岩心外露，崖面才自然）
        let slope = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, nz = z + dz;
          if (nx < x1 || nx > x2 || nz < z1 || nz > z2) continue;
          slope = Math.max(slope, h - H(nx, nz));
        }
        const wob = this.noise(x, z, 5, 3) * 1.2;
        const top = slope + wob >= 3 ? rock : slope + wob >= 1.8 ? scree : surface;
        const soil = slope + wob >= 3 ? 0 : slope >= 2 ? 1 : sd;
        for (let y = from; y <= h; y++) this.set([x, y, z], y === h ? top : y >= h - soil ? sub : slope >= 2 ? rock : core);
      }
    });
  }

  /**
   * 在地面上种树。kind: oak/spruce/pine/birch/cherry/dark_oak/maple。
   * 默认高度与冠幅按位置随机浮动；树冠由多个错位的团块组成，外沿稀疏。
   */
  tree(o: { at: V2; kind?: "oak" | "spruce" | "pine" | "birch" | "cherry" | "dark_oak" | "maple"; height?: number; radius?: number }) {
    const kind = o.kind ?? "oak", [x, z] = o.at;
    // 只在地形上种树（屋顶、平台不算地面）
    const g = this.terrainY(x, z) ?? this.groundY(x, z);
    if (g === null) { this.issue("no_ground", `tree at [${x},${z}] 下方没有地面`); return false; }
    const r0 = (i: number) => this.rand(x * 7 + i, g, z * 13 - i);
    const conifer = kind === "spruce" || kind === "pine";
    const woodKind = kind === "pine" ? "spruce" : kind === "maple" ? "oak" : kind;
    const log = `${woodKind}_log`;
    const leaves = kind === "maple" ? this.mix({ oak_leaves: 3, nether_wart_block: 2 }) : `${woodKind === "cherry" ? "cherry" : kind === "pine" ? "spruce" : woodKind}_leaves`;
    const h = o.height ?? Math.round((conifer ? 9 : kind === "cherry" ? 5 : 6) * (0.8 + r0(1) * 0.45));
    const r = o.radius ?? Math.round((conifer ? 3 : 4) * (0.8 + r0(2) * 0.4));
    const base = g + 1;
    // 净空检查：树干与树冠占用的空间里若有建筑构件，就不种（否则树会穿过屋顶、平台）
    const reach = r + 2;
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
      if (dx * dx + dz * dz > reach * reach) continue;
      for (let y = base; y <= base + h + r + 1; y++) {
        if (this.isBuilt([x + dx, y, z + dz])) { this.issue("tree_blocked", "树与建筑构件冲突（树冠或树干会穿过建筑），已跳过；请把树移到离建筑更远处", [x, g, z]); return false; }
      }
    }
    const placed: V3[] = [];
    const leaf = (p: V3) => { if (this.isEmpty(p)) { this.set(p, leaves); placed.push(p); } };
    // 去掉随机稀疏后与树冠断开的孤立叶子
    const prune = () => {
      for (const p of placed) {
        const lonely = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].every(([a, c, d]) => this.isEmpty([p[0] + a, p[1] + c, p[2] + d]));
        if (lonely) this.set(p, null);
      }
    };
    this.asTerrain(() => {
      if (conifer) {
        for (let y = 0; y < h; y++) {
          const layer = h - y;
          const rr = kind === "pine" ? (y > h * 0.55 ? Math.max(1, Math.round((layer / (h * 0.45)) * r)) : 0) : Math.max(0, Math.round((layer / h) * r + (y % 2 ? -0.6 : 0.2)));
          if (y >= 2 && rr > 0) for (let dx = -rr; dx <= rr; dx++) for (let dz = -rr; dz <= rr; dz++) {
            const d = Math.abs(dx) + Math.abs(dz);
            if (d > rr + 0.5 || (d >= rr && this.rand(x + dx, base + y, z + dz) < 0.35)) continue;
            leaf([x + dx, base + y, z + dz]);
          }
          this.set([x, base + y, z], log, { axis: "y" });
        }
        leaf([x, base + h, z]);
        prune();
        return;
      }
      // 主干（樱花、枫树略微倾斜），顶部分出 2–4 个团块
      const lean: V2 = kind === "cherry" || kind === "maple" ? [Math.round((r0(3) - 0.5) * 2), Math.round((r0(4) - 0.5) * 2)] : [0, 0];
      let tx = x, tz = z;
      for (let y = 0; y < h; y++) {
        if (y === Math.floor(h * 0.6) && (lean[0] || lean[1])) {
          // 先横移 x 再横移 z，保证原木面接触（斜向错位会被判为悬空）
          if (lean[0]) { tx += lean[0]; this.set([tx, base + y - 1, tz], log, { axis: "x" }); }
          if (lean[1]) { tz += lean[1]; this.set([tx, base + y - 1, tz], log, { axis: "z" }); }
        }
        this.set([tx, base + y, tz], log, { axis: "y" });
      }
      const top: V3 = [tx, base + h - 1, tz];
      // 团块沿水平方向均匀散开（避免上下叠成「糖葫芦」），树冠整体宽而扁
      const blobs = 3 + Math.floor(r0(5) * 3);
      const flat = kind === "cherry" ? 0.5 : kind === "birch" ? 0.9 : 0.62;
      const centers: V3[] = [[top[0], top[1], top[2]]];
      const a0 = r0(9) * Math.PI * 2;
      for (let i = 0; i < blobs; i++) {
        const a = a0 + (i / blobs) * Math.PI * 2 + (r0(10 + i) - 0.5) * 0.8, d = r * (0.55 + r0(20 + i) * 0.35);
        const c: V3 = [Math.round(top[0] + Math.cos(a) * d), top[1] - (r0(30 + i) < 0.4 ? 1 : 0), Math.round(top[2] + Math.sin(a) * d)];
        centers.push(c);
        this.beam([top[0], top[1] - 1, top[2]], [c[0], c[1] - 1, c[2]], log);
      }
      for (const [i, c] of centers.entries()) {
        const rr = r * (i === 0 ? 0.85 : 0.55 + r0(40 + i) * 0.25), ry = Math.max(1.4, rr * flat);
        for (let dx = -Math.ceil(rr); dx <= Math.ceil(rr); dx++) for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) for (let dz = -Math.ceil(rr); dz <= Math.ceil(rr); dz++) {
          const d = (dx / (rr + 0.4)) ** 2 + (dy / (ry + 0.4)) ** 2 + (dz / (rr + 0.4)) ** 2;
          if (d > 1 || (d > 0.55 && this.rand(c[0] + dx, c[1] + dy, c[2] + dz) < 0.4)) continue;
          leaf([c[0] + dx, c[1] + dy, c[2] + dz]);
        }
      }
      // 樱花/枫树的下垂枝
      if (kind === "cherry" || kind === "maple") for (const c of centers.slice(1)) {
        // 从团块中心所在列一直向下，保证与树冠相连
        const drop = 1 + Math.floor(r0(c[0] + c[2]) * 2), dx = Math.round(r * 0.5);
        for (let y = c[1]; y >= c[1] - Math.ceil(r * flat) - drop; y--) leaf([c[0] + dx, y, c[2]]);
      }
      prune();
    });
    return true;
  }

  /**
   * 在区域内自然地散布树木：按最小间距随机撒点，避开 avoid 矩形，树种按权重混合。
   * 返回种下的位置。
   */
  forest(o: {
    rect: Rect; count: number; kinds?: Record<string, number>; minDist?: number; avoid?: Rect[]; seed?: number;
    /** 疏密：(x,z) → 0..1 的接受概率。默认按平滑噪声成簇（林间留出空地），传 () => 1 为均匀撒点 */
    mask?: (x: number, z: number) => number;
  }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect), minD = o.minDist ?? 5, seed = o.seed ?? 0;
    const mask = o.mask ?? ((x: number, z: number) => this.smoothstep(0.3, 0.6, this.noise(x, z, 18, seed + 5)));
    const kinds = Object.entries(o.kinds ?? { oak: 1 }), total = kinds.reduce((a, k) => a + k[1], 0);
    const out: V2[] = [];
    for (let i = 0; i < o.count * 30 && out.length < o.count; i++) {
      const x = Math.round(x1 + this.rand(i, seed, 1) * (x2 - x1)), z = Math.round(z1 + this.rand(i, seed, 2) * (z2 - z1));
      if (o.avoid?.some(r => { const [[a, c], [bb, d]] = norm(r); return x >= a - 2 && x <= bb + 2 && z >= c - 2 && z <= d + 2; })) continue;
      if (out.some(p => Math.hypot(p[0] - x, p[1] - z) < minD)) continue;
      if (this.rand(i, seed, 4) > mask(x, z)) continue;
      let pick = this.rand(i, seed, 3) * total, kind = kinds[0][0];
      for (const [k, w] of kinds) { if ((pick -= w) < 0) { kind = k; break; } }
      if (this.treeBlocked(x, z)) continue; // 与建筑冲突的位置换一个点，不计入数量
      if (this.tree({ at: [x, z], kind: kind as any })) out.push([x, z]);
    }
    return out;
  }

  /**
   * 地被：在草方块地表上撒草丛、蕨、花、灌木（近景细节）。density 为每格概率，mask 控制疏密（默认成片）。
   * kinds 的键可以是任意植物方块，两格高的（tall_grass、large_fern、rose_bush…）自动放上下两半；"bush" 为一格树叶灌木。
   */
  groundCover(o: { rect: Rect; density?: number; kinds?: Record<string, number>; mask?: (x: number, z: number) => number; avoid?: Rect[]; seed?: number }) {
    const [[x1, z1], [x2, z2]] = norm(o.rect), seed = o.seed ?? 0, dens = o.density ?? 0.18;
    const kinds = Object.entries(o.kinds ?? { short_grass: 10, fern: 3, tall_grass: 2, bush: 1.2, dandelion: 0.4, poppy: 0.4, azure_bluet: 0.4, oxeye_daisy: 0.3 });
    const total = kinds.reduce((a, k) => a + k[1], 0);
    const mask = o.mask ?? ((x: number, z: number) => 0.25 + 0.75 * this.smoothstep(0.35, 0.7, this.noise(x, z, 9, seed + 17)));
    const TALL = new Set(["tall_grass", "large_fern", "rose_bush", "lilac", "peony", "sunflower"]);
    let n = 0;
    this.asTerrain(() => {
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        if (o.avoid?.some(r => { const [[a, c], [bb, d]] = norm(r); return x >= a && x <= bb && z >= c && z <= d; })) continue;
        if (this.rand(x, seed + 91, z) > dens * mask(x, z)) continue;
        const g = this.terrainY(x, z);
        if (g === null || !/grass_block|podzol|moss_block/.test(this.get([x, g, z]) ?? "") || !this.isEmpty([x, g + 1, z])) continue;
        let pick = this.rand(x, seed + 92, z) * total, kind = kinds[0][0];
        for (const [k, w] of kinds) { if ((pick -= w) < 0) { kind = k; break; } }
        if (kind === "bush") { this.set([x, g + 1, z], "oak_leaves", { persistent: "true" }); n++; continue; }
        if (TALL.has(kind)) {
          if (!this.isEmpty([x, g + 2, z])) continue;
          this.set([x, g + 1, z], kind, { half: "lower" }); this.set([x, g + 2, z], kind, { half: "upper" });
        } else this.set([x, g + 1, z], kind);
        n++;
      }
    });
    return n;
  }

  /** forest 撒点时的静默预检：该点附近（冠幅上限）是否有建筑构件 */
  private treeBlocked(x: number, z: number): boolean {
    const g = this.terrainY(x, z) ?? this.groundY(x, z);
    if (g === null) return true;
    const reach = 7;
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
      if (dx * dx + dz * dz > reach * reach) continue;
      for (let y = g + 1; y <= g + 16; y++) if (this.isBuilt([x + dx, y, z + dz])) return true;
    }
    return false;
  }

  /** 方向工具：把 (dx,dz) 转为 north/east/south/west */
  dir(dx: number, dz: number): Dir { return vecToDir(dx, dz); }
}

const axisY = (block: string) => (blockInfo(parseState(block).name).shape === "axis" ? { axis: "y" } : undefined);

function norm(r: Rect): Rect {
  return [[Math.min(r[0][0], r[1][0]), Math.min(r[0][1], r[1][1])], [Math.max(r[0][0], r[1][0]), Math.max(r[0][1], r[1][1])]];
}
