// 场地简报图（浏览器端 canvas）：高程着色 + 山体阴影 + 等高线 + 水体 + 树冠 + 坐标网格 + 平缓候选区。
export interface BriefData {
  size: [number, number]; ground: number[]; water: number[]; trees: number[];
  flat?: { rect: [[number, number], [number, number]]; y: [number, number] }[];
  title?: string;
}

const RAMP: [number, number[]][] = [[0, [70, 110, 60]], [0.35, [120, 150, 80]], [0.6, [175, 165, 110]], [0.8, [165, 130, 100]], [1, [235, 230, 225]]];
function ramp(t: number): number[] {
  for (let i = 1; i < RAMP.length; i++) if (t <= RAMP[i][0]) {
    const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], k = (t - a) / (b - a);
    return ca.map((c, j) => c + (cb[j] - c) * k);
  }
  return RAMP[RAMP.length - 1][1];
}

export function brief(d: BriefData): string {
  const [W, D] = d.size, S = 6, M = 34; // 每格 6px，四周留 34px 给坐标
  const cv = document.createElement("canvas");
  cv.width = W * S + M * 2 + 150; cv.height = D * S + M * 2;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#f4f4f2"; g.fillRect(0, 0, cv.width, cv.height);
  const G = (x: number, z: number) => d.ground[Math.max(0, Math.min(D - 1, z)) * W + Math.max(0, Math.min(W - 1, x))];
  // 色带只按陆地范围（湖底、河床会把陆地的颜色挤到一头）
  const land = d.ground.filter((_, i) => d.water[i] <= -999);
  const lo = Math.min(...(land.length ? land : d.ground)), hi = Math.max(...d.ground);
  const img = g.createImageData(W * S, D * S);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const h = G(x, z), wet = d.water[z * W + x] > -999;
    // 西北光源的山体阴影
    const shade = Math.max(0.55, Math.min(1.25, 1 + ((G(x - 1, z) - G(x + 1, z)) + (G(x, z - 1) - G(x, z + 1))) * 0.07));
    let c = wet ? [70, 120, 200] : ramp(Math.max(0, (h - lo) / Math.max(1, hi - lo))).map(v => v * shade);
    if (!wet && d.trees[z * W + x]) c = c.map((v, j) => v * 0.55 + [30, 80, 35][j] * 0.45);
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const i = ((z * S + py) * W * S + x * S + px) * 4;
      img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, M, M);
  // 等高线：每 4 格一条，每 16 格加粗
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const h = G(x, z);
    if (d.water[z * W + x] > -999) continue;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (x + dx >= W || z + dz >= D || d.water[(z + dz) * W + x + dx] > -999) continue;
      const n = G(x + dx, z + dz), a = Math.min(h, n), b = Math.max(h, n);
      for (let lvl = Math.ceil((a + 0.5) / 4) * 4; lvl <= b; lvl += 4) {
        if (lvl <= a) continue;
        g.strokeStyle = lvl % 16 === 0 ? "rgba(60,40,20,0.75)" : "rgba(60,40,20,0.35)";
        g.lineWidth = lvl % 16 === 0 ? 1.4 : 0.8;
        g.beginPath();
        if (dx) { g.moveTo(M + (x + 1) * S, M + z * S); g.lineTo(M + (x + 1) * S, M + (z + 1) * S); }
        else { g.moveTo(M + x * S, M + (z + 1) * S); g.lineTo(M + (x + 1) * S, M + (z + 1) * S); }
        g.stroke();
      }
    }
  }
  // 网格与坐标
  g.font = "11px sans-serif"; g.fillStyle = "#333"; g.textAlign = "center";
  for (let v = 0; v <= Math.max(W, D); v += 16) {
    g.strokeStyle = "rgba(255,255,255,0.45)"; g.lineWidth = 1;
    if (v <= W) { g.beginPath(); g.moveTo(M + v * S, M); g.lineTo(M + v * S, M + D * S); g.stroke(); g.fillText(String(v), M + v * S, M - 6); g.fillText(String(v), M + v * S, M + D * S + 14); }
    if (v <= D) { g.beginPath(); g.moveTo(M, M + v * S); g.lineTo(M + W * S, M + v * S); g.stroke(); g.textAlign = "right"; g.fillText(String(v), M - 4, M + v * S + 4); g.textAlign = "center"; }
  }
  g.fillText("x →", M + W * S / 2, 12);
  g.save(); g.translate(10, M + D * S / 2); g.rotate(-Math.PI / 2); g.fillText("z → (south)", 0, 0); g.restore();
  // 平缓候选区
  (d.flat ?? []).forEach((f, i) => {
    const [[x0, z0], [x1, z1]] = f.rect;
    g.strokeStyle = "#d02020"; g.lineWidth = 2; g.setLineDash([6, 4]);
    g.strokeRect(M + x0 * S, M + z0 * S, (x1 - x0 + 1) * S, (z1 - z0 + 1) * S); g.setLineDash([]);
    g.fillStyle = "#d02020"; g.font = "bold 13px sans-serif"; g.fillText(`F${i + 1} y${f.y[0]}–${f.y[1]}`, M + ((x0 + x1 + 1) / 2) * S, M + z0 * S + 16);
  });
  // 图例：高程色带
  const lx = M * 2 + W * S, ly = M;
  g.textAlign = "left"; g.font = "12px sans-serif"; g.fillStyle = "#222";
  g.fillText(d.title ?? "site", lx, ly - 12);
  for (let i = 0; i <= 100; i++) { const c = ramp(1 - i / 100); g.fillStyle = `rgb(${c.map(Math.round).join(",")})`; g.fillRect(lx, ly + i * 3, 24, 3); }
  g.fillStyle = "#222"; g.fillText(`y ${hi}`, lx + 30, ly + 8); g.fillText(`y ${lo}`, lx + 30, ly + 300);
  g.fillText("等高线 4 格", lx, ly + 330); g.fillText("粗线 16 格", lx, ly + 346);
  g.fillStyle = "rgb(70,120,200)"; g.fillRect(lx, ly + 360, 14, 14); g.fillStyle = "#222"; g.fillText("水体", lx + 20, ly + 372);
  g.fillStyle = "rgb(60,95,50)"; g.fillRect(lx, ly + 382, 14, 14); g.fillStyle = "#222"; g.fillText("树木", lx + 20, ly + 394);
  g.strokeStyle = "#d02020"; g.setLineDash([4, 3]); g.strokeRect(lx, ly + 404, 14, 14); g.setLineDash([]); g.fillText("平缓候选", lx + 20, ly + 416);
  return cv.toDataURL("image/jpeg", 0.9);
}
