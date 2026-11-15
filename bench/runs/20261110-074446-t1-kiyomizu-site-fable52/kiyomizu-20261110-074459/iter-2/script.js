// 清水寺本堂 + 舞台（懸造），mountain-1，下坡朝北
b.style("japanese");
const ACC = "red_terracotta";

// ---- 选址：本堂在坡上，舞台朝北（下坡）伸出，前沿净空 ~26 ----
const MAIN = [46, 28], STAGE = [34, 16];
const cands = b.scanSite({ main: MAIN, front: STAGE, terrain: "slope", drop: [22, 30], facing: "north", water: "avoid", top: 4 });
const c = cands[0];
log("site", JSON.stringify({ main: c.main, front: c.front, y: c.y, drop: c.drop, buried: c.buried, hover: c.hover, view: c.view, water: c.water }));

b.clearVegetation({ rect: c.bounds, margin: 6 });

const [[mx1, mz1], [mx2, mz2]] = c.main;
let [[sx1, sz1], [sx2, sz2]] = c.front;
const Y = c.y;
// 舞台前沿向下坡再伸出几格，直到净空 ≈ 26
{ const cx = (sx1 + sx2) >> 1, lim = sz1 - 6; while (sz1 > lim && Y - 1 - siteY(cx, sz1) < 26) sz1--; }
const STAGE_RECT = [[sx1, sz1], [sx2, sz2]];

// ---- 本堂 ----
const h = b.hall({
  rect: c.main, y: Y, height: 9, front: "north", bay: 4, accent: ACC,
  open: ["north"],
  infill: { front: (i, n) => (Math.abs(i - (n - 1) / 2) <= 1.5 ? "door" : "shitomi") },
  roof: { overhang: 5, cornerLift: 2, rafters: true, pitch: 0.75 },
});
b.floorplan({
  rect: c.main, y: Y, height: 9,
  rooms: [
    { name: "外阵", use: "corridor", rect: [[mx1, mz1], [mx2, mz1 + 8]], door: "north" },
    { name: "内阵", use: "worship", rect: [[mx1, mz1 + 8], [mx2, mz2]], back: "south" },
  ],
});
log("hall", JSON.stringify({ stilts: h.stilts, roof: h.roof, veranda: h.veranda, grid: h.grid }));

// ---- 舞台（懸造）----
const st = b.stilts({
  rect: STAGE_RECT, top: Y - 1, every: 6, align: h.grid, size: 2, base: "stone",
  nuki: 5, deck: { open: ["south"], accent: ACC },
});
log("stage", JSON.stringify({ legs: st.legs, levels: st.levels, xs: st.xs, zs: st.zs, frontDrop: Y - 1 - siteY((sx1 + sx2) >> 1, sz1) }));

// 舞台前角石灯笼
for (const x of [sx1 + 2, sx2 - 2]) {
  b.set([x, Y, sz1 + 2], "cobblestone_wall");
  b.set([x, Y + 1, sz1 + 2], "lantern");
}
// 本堂正面檐下吊灯

// ---- 环境：两侧与背后补几簇樱/枫，近景地被 ----
const [[bx1, bz1], [bx2, bz2]] = c.bounds;
const avoid = [[[bx1 - 6, bz1 - 6], [bx2 + 6, bz2 + 6]]];
b.forest({ rect: [[Math.max(2, bx1 - 22), Math.max(2, bz1)], [Math.min(125, bx2 + 22), Math.min(125, bz2 + 16)]], count: 10, kinds: { cherry: 2, maple: 2, pine: 1 }, minDist: 7, avoid, seed: 3 });
b.groundCover({ rect: [[Math.max(0, bx1 - 14), Math.max(0, bz1 - 8)], [Math.min(127, bx2 + 14), Math.min(127, bz2 + 12)]], density: 0.2, seed: 5 });
