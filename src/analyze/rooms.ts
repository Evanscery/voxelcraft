// 把室内检查（analyze/interior.ts）的结果变成给 builder 的 issues：先走不进的房间，再看不出用途、黑房间、动线被堵、过空、过挤，最后分区提示。
import type { InteriorReport } from "./interior.js";
import type { BuildIssue } from "../dsl/builder.js";

/** 每类最多报几条（几十间房的大建筑不要淹没其他问题） */
const CAP = 6;

export function roomIssues(rep: InteriorReport): BuildIssue[] {
  const out: BuildIssue[] = [];
  const push = (type: string, msgs: string[]) => {
    if (!msgs.length) return;
    out.push(...msgs.slice(0, CAP).map(message => ({ type, message })));
    if (msgs.length > CAP) out.push({ type, message: `……另有 ${msgs.length - CAP} 个房间同样的问题` });
  };
  const rooms = rep.rooms, real = rooms.filter(r => r.use !== "corridor");
  push("room_unreachable", rooms.filter(r => !r.reachable).map(r => `房间 ${r.name}（${r.use}）从外面走不进去：检查外墙门（facade 的 door 开间）或房间之间的共用墙（floorplan 自动开门洞需共用墙段 ≥ 3 格）`));
  push("room_unfurnished", real.filter(r => r.missing.length).map(r => `房间 ${r.name}（${r.use}）看不出用途，缺少：${r.missing.join("、")}`));
  push("room_dark", real.filter(r => r.walkable >= 4 && r.light.dark >= 3 && r.light.dark / r.walkable > 0.1).map(r =>
    `房间 ${r.name} 有 ${r.light.dark}/${r.walkable} 格完全没有方块光（夜里会刷怪），最暗处 ${JSON.stringify(r.light.darkest)}：加灯（吊灯 / 壁灯间距 ≤ 12 格，或 decorate 的 light）`));
  push("room_blocked", rooms.filter(r => r.reachable && r.walkable >= 6 && r.reached / r.walkable < 0.6).map(r =>
    `房间 ${r.name} 只有 ${r.reached}/${r.walkable} 格站立位置从门口走得到：家具把房间隔断了，在门与房间之间留一条 1 格宽的通道`));
  push("room_sparse", real.filter(r => r.area >= 12 && r.items / r.area < 0.08 && r.use !== "observation").map(r =>
    `房间 ${r.name}（${r.use}）${r.area} 格地面只有 ${r.items} 件陈设，显得空：用 furnish 的 use 或 decorate 补充`));
  push("room_cramped", real.filter(r => r.height < 3 || Math.min(r.rect[1][0] - r.rect[0][0], r.rect[1][1] - r.rect[0][1]) + 1 < 2).map(r =>
    `房间 ${r.name} 太${r.height < 3 ? `矮（净高 ${r.height}，人站不直）` : "窄（可用宽度 < 2 格）"}`));
  push("zoning", rep.zoning);
  return out;
}
