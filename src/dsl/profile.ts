// 分段曲线（举折）：把屋面（或任何「由缓到陡」的剖面）拆成六种基本屋段，按三个区域递进，
// 相邻屋段只允许相差一级（防止坡度「骨折」），逐格输出半格精度的高度。
//
// 六种屋段（每水平 1 格升高多少格）：
//   ① 最平 0    ② 缓 0.25（每 2 格升半格）  ③ 较缓 0.5（每格升半格）
//   ④ 较陡 0.75（半砖、整砖交替）  ⑤ 陡 1（楼梯，45°）  ⑥ 非常陡 2（整砖叠高）
// 三个区域：起步区（檐口→外柱）用 ①②；缓冲区（外柱→内柱）用 ③④；冲刺区（内柱→脊）用 ⑤⑥。

export type Seg = 1 | 2 | 3 | 4 | 5 | 6;
/** 每格升高的半格数 */
export const SEG_RATE: Record<Seg, number> = { 1: 0, 2: 0.5, 3: 1, 4: 1.5, 5: 2, 6: 4 };

export type RoofStyle = "tang" | "song" | "japanese" | "ming" | "qing" | "auto";

interface StyleDef { ranges: [Seg, Seg][]; sprintFrac: number; pitch: number }
/** 各风格：三区允许的屋段范围、冲刺区占比、默认坡度（总高 / 水平半跨） */
export const STYLES: Record<RoofStyle, StyleDef> = {
  tang: { ranges: [[1, 2], [2, 4], [3, 5]], sprintFrac: 0.18, pitch: 0.45 },
  song: { ranges: [[1, 2], [2, 4], [4, 5]], sprintFrac: 0.22, pitch: 0.55 },
  // 和式：起步区不用 ① 平段（出檐一大圈平的会读成「裳階」双重檐）；0.25 → 0.5 → 0.75 → 1 四档大致均分（如 5/7/5/3 格），
  // 整条坡都在逐渐变陡，是一条完整、柔和的凹曲线（只在檐口弯一下、屋身是直坡，评委读成折线）
  japanese: { ranges: [[2, 3], [3, 4], [4, 5]], sprintFrac: 0.2, pitch: 0.56 },
  ming: { ranges: [[2, 2], [3, 4], [4, 6]], sprintFrac: 0.33, pitch: 0.75 },
  qing: { ranges: [[2, 3], [3, 5], [5, 6]], sprintFrac: 0.38, pitch: 0.85 },
  auto: { ranges: [[1, 2], [2, 4], [3, 6]], sprintFrac: 0.25, pitch: 0.7 },
};

export interface ProfileOptions {
  /** 从檐口（0）到屋脊的格数 */
  cells: number;
  /** 目标总升高（格）；默认按风格坡度 × cells */
  rise?: number;
  /** 三区长度（格）：起步区、缓冲区；冲刺区为剩余。默认起步区 = overhang，冲刺区按风格占比 */
  zones?: { start: number; buffer?: number };
  style?: RoofStyle;
  /** 直接指定每格的屋段（长度 = cells），跳过自动分配，但仍会检查相邻约束 */
  segs?: Seg[];
}

export interface Profile {
  segs: Seg[];
  /** 每格相对上一格升高的半格数（第 0 格为 0） */
  rises: number[];
  /** 每格的高度（格，半格精度），heights[0] = 0 */
  heights: number[];
  /** 总升高（格） */
  total: number;
  /** 违反「相邻只差一级 / 单调不降」的位置（自定义 segs 时报告） */
  violations: number[];
}

/** 按屋段把逐格升高落到半格网格上：累加器保证 ②④ 这类分数坡度均匀交替 */
function realize(segs: Seg[]): number[] {
  const rises: number[] = [];
  let acc = 0;
  segs.forEach((s, i) => {
    if (i === 0) { rises.push(0); return; }
    const before = Math.floor(acc + 1e-9);
    acc += SEG_RATE[s];
    rises.push(Math.floor(acc + 1e-9) - before);
  });
  return rises;
}

export function profile(o: ProfileOptions): Profile {
  const n = Math.max(1, Math.round(o.cells));
  const st = STYLES[o.style ?? "auto"];
  let segs: Seg[];
  if (o.segs) {
    segs = o.segs.slice(0, n) as Seg[];
    while (segs.length < n) segs.push(segs[segs.length - 1] ?? 1);
  } else {
    const start = Math.min(n, Math.max(0, Math.round(o.zones?.start ?? Math.max(1, n * 0.2))));
    const sprint = Math.min(n - start, Math.max(1, Math.round(n * st.sprintFrac)));
    const buffer = o.zones?.buffer !== undefined ? Math.min(n - start, Math.max(0, Math.round(o.zones.buffer))) : n - start - sprint;
    const zoneOf = (i: number) => (i < start ? 0 : i < start + buffer ? 1 : 2);
    // 起步区：只有檐口最外约 1/3（至少 1 格）是 ① 平段，其余用 ②，避免出现一条宽平的「帽檐」
    const flat = st.ranges[0][0] === 1 ? Math.max(1, Math.round(start / 3)) : 0;
    // 起步区含 ① 的风格：平段之外固定用 ②；不含 ① 的风格（和式）起步区可在 ②③ 间渐变，凹曲线从檐口就开始，而不是一整段直坡加一顶陡帽
    const lo = (i: number): Seg => (zoneOf(i) === 0 ? (flat ? (i < flat ? 1 : st.ranges[0][1]) : st.ranges[0][0]) : st.ranges[zoneOf(i)][0]);
    const hi = (i: number): Seg => (zoneOf(i) === 0 && i < flat ? 1 : st.ranges[zoneOf(i)][1]);
    // 理想曲线：屋段从檐口到屋脊按 (i/(n-1))^γ 递增（γ 越大，陡段越集中在脊侧），
    // 再夹到各区允许范围、修正为「单调不降且相邻只差一级」。搜索 γ 使总高最接近目标。
    const target = Math.round((o.rise ?? st.pitch * n) * 2);
    const s0 = lo(0), s1 = hi(n - 1);
    const shape = (g: number): Seg[] => {
      const r = Array.from({ length: n }, (_, i) => {
        const t = n === 1 ? 1 : i / (n - 1);
        return Math.min(hi(i), Math.max(lo(i), Math.round(s0 + (s1 - s0) * Math.pow(t, g)))) as Seg;
      });
      for (let i = 1; i < n; i++) if (r[i] < r[i - 1]) r[i] = r[i - 1];
      for (let i = n - 2; i >= 0; i--) if (r[i + 1] - r[i] > 1) r[i] = (r[i + 1] - 1) as Seg;
      return r;
    };
    const sumOf = (r: Seg[]) => realize(r).reduce((a, b) => a + b, 0);
    let best = shape(1), bestErr = Infinity;
    for (let k = 0; k <= 80; k++) {
      const g = Math.pow(2, -2 + k * 0.075); // γ ∈ [0.25, 16]
      const r = shape(g), err = Math.abs(sumOf(r) - target);
      if (err < bestErr - 1e-9) { best = r; bestErr = err; }
    }
    segs = best;
    // 微调：仍偏低时从脊侧加陡、偏高时从檐侧放缓，一次一级，保持约束
    let sum = sumOf(segs);
    for (let guard = 0; guard < n * 6 && sum < target; guard++) {
      let done = false;
      for (let i = n - 1; i >= 1 && !done; i--) {
        const next = (segs[i] + 1) as Seg;
        if (next > hi(i) || next - segs[i - 1] > 1 || (i < n - 1 && segs[i + 1] < next)) continue;
        segs[i] = next; done = true;
      }
      if (!done) break;
      sum = sumOf(segs);
    }
    for (let guard = 0; guard < n * 6 && sum > target + 1; guard++) {
      let done = false;
      for (let i = 1; i < n && !done; i++) {
        const prev = (segs[i] - 1) as Seg;
        if (prev < lo(i) || prev < segs[i - 1] || (i < n - 1 && segs[i + 1] - prev > 1)) continue;
        segs[i] = prev; done = true;
      }
      if (!done) break;
      sum = sumOf(segs);
    }
  }
  const violations: number[] = [];
  for (let i = 1; i < segs.length; i++) if (segs[i] - segs[i - 1] > 1 || segs[i] < segs[i - 1]) violations.push(i);
  const rises = realize(segs);
  const heights: number[] = [];
  rises.reduce((acc, r, i) => { heights[i] = (acc + r) / 2; return acc + r; }, 0);
  return { segs, rises, heights, total: heights[heights.length - 1] ?? 0, violations };
}
