// 室内可达性：从房间之外的可行走格出发泛洪（门、门洞可过，台阶可上下 1 格），检查 floorplan 登记的每个房间能否走进去。
import { blockInfo } from "../core/blocks.js";
import { key } from "../core/world.js";
import type { Builder } from "../dsl/builder.js";

export interface InteriorReport {
  rooms: { name: string; use: string; y: number; height: number; rect: [[number, number], [number, number]]; area: number; walkable: number; reachable: boolean }[];
  unreachable: string[];
}

/** 人能穿过的格子：空气、门、地毯、花草、火把、开着的活板门 */
function passable(b: Builder, x: number, y: number, z: number): boolean {
  const s = b.world.get(x, y, z);
  if (!s) return true;
  const sh = blockInfo(s.name).shape;
  return sh === "door" || sh === "carpet" || sh === "cross" || sh === "torch" || (sh === "trapdoor" && s.props.open === "true");
}

export function interior(b: Builder): InteriorReport | undefined {
  const rooms = b.meta.rooms;
  if (!rooms.length) return undefined;
  const pad = 4;
  const x0 = Math.min(...rooms.map(r => r.rect[0][0])) - pad, x1 = Math.max(...rooms.map(r => r.rect[1][0])) + pad;
  const z0 = Math.min(...rooms.map(r => r.rect[0][1])) - pad, z1 = Math.max(...rooms.map(r => r.rect[1][1])) + pad;
  const y0 = Math.min(...rooms.map(r => r.y)) - 3, y1 = Math.max(...rooms.map(r => r.y + r.height)) + 1;
  // 房间按层算：楼上甲板/露台不因为正下方有房间就不算「房间之外」
  const inRoom = (x: number, y: number, z: number) => rooms.some(r => x >= r.rect[0][0] && x <= r.rect[1][0] && z >= r.rect[0][1] && z <= r.rect[1][1] && y >= r.y - 1 && y < r.y + Math.max(2, r.height));
  const walk = (x: number, y: number, z: number) => {
    const below = b.world.get(x, y - 1, z);
    return passable(b, x, y, z) && passable(b, x, y + 1, z) && !!below && !passable(b, x, y - 1, z);
  };
  // 起点：房间范围之外的所有可行走格（回廊、平台、庭院、外面的地面）
  const seen = new Set<number>(), queue: [number, number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) if (!inRoom(x, y, z) && walk(x, y, z)) { seen.add(key(x, y, z)); queue.push([x, y, z]); }
  }
  for (let i = 0; i < queue.length; i++) {
    const [x, y, z] = queue[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      for (const dy of [0, 1, -1]) {
        const ny = y + dy;
        if (ny < y0 || ny > y1) continue;
        // 上一格需要头顶净空，下一格需要目标格上方可过
        if (dy === 1 && !passable(b, x, y + 2, z)) continue;
        if (dy === -1 && !passable(b, nx, ny + 2, nz)) continue;
        const k = key(nx, ny, nz);
        if (seen.has(k) || !walk(nx, ny, nz)) continue;
        seen.add(k); queue.push([nx, ny, nz]);
      }
    }
  }
  const out: InteriorReport["rooms"] = rooms.map(r => {
    let walkable = 0, reached = 0;
    for (let x = r.rect[0][0]; x <= r.rect[1][0]; x++) for (let z = r.rect[0][1]; z <= r.rect[1][1]; z++) for (let y = r.y - 1; y <= r.y + 1; y++) {
      if (!walk(x, y, z)) continue;
      walkable++;
      if (seen.has(key(x, y, z))) reached++;
    }
    const area = (r.rect[1][0] - r.rect[0][0] + 1) * (r.rect[1][1] - r.rect[0][1] + 1);
    return { name: r.name, use: r.use, y: r.y, height: r.height, rect: r.rect, area, walkable, reachable: reached > 0 };
  });
  return { rooms: out, unreachable: out.filter(r => !r.reachable).map(r => r.name) };
}
