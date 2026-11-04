// 成品图取景的小工具（不依赖渲染器，单测可直接引用）
import { CW, DIR_VEC, type Dir } from "../core/state.js";

/** 载具的两张成品视角：yaw 的相机方位 = (sin, cos)（+x 东、+z 南）。给了 yaw 但落在船尾一侧时沿船长方向翻到船首一侧；第二张取对角 */
export function craftYaws(facing: Dir, yaw?: number): [number, number] {
  const [fx, fz] = DIR_VEC[facing], [rx, rz] = DIR_VEC[CW[facing]];
  let cx = fx + rx, cz = fz + rz;
  if (yaw !== undefined) {
    cx = Math.sin((yaw * Math.PI) / 180); cz = Math.cos((yaw * Math.PI) / 180);
    const d = cx * fx + cz * fz;
    if (d < 0) { cx -= 2 * d * fx; cz -= 2 * d * fz; }
  }
  const y0 = Math.round((Math.atan2(cx, cz) * 180) / Math.PI);
  return [y0, y0 > 0 ? y0 - 180 : y0 + 180];
}
