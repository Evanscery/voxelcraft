// 浏览器端渲染：three.js 场景 + 多视图合图（带坐标刻度），供无头 Chromium 和交互式 viewer 共用。
import { brief } from "./brief.js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { PageSpec, TileRect } from "../spec.js";
import { mesh, type MeshBuffers } from "./mesher.js";

export interface Payload {
  xyz: string; pal: string; specs: PageSpec[]; tiles: TileRect[]; atlas: string; atlasSize: [number, number];
  bounds: { min: number[]; max: number[] };
}
export type View = "front" | "back" | "east" | "west" | "top" | "iso" | "iso_nw";
export interface Section { axis: "x" | "y" | "z"; at: number }
export interface Job {
  kind: "sheet" | "single" | "beauty" | "plans";
  /** plans：每层一张俯视剖切平面（at = 只画 y<=at），并排成一张图 */
  levels?: { at: number; title?: string }[];
  views?: View[]; panel?: number; width?: number; height?: number; title?: string; section?: Section; quality?: number;
  yaw?: number; pitch?: number;
  /** 透视取景的主体包围盒（通常为不含地形的建筑本体）；透视图只取景主体及其周边 margin */
  focus?: { min: number[]; max: number[]; margin?: number };
  /** 在 3D 位置处绘制的文字标签（beauty、single、plans；plans 只画 y 落在该层的） */
  labels?: { at: number[]; text: string; alt?: string; size?: number }[];
  /** 只绘制 [min,max] 范围内的方块：场地很大时裁掉远处和深处的地形，避免遮挡建筑 */
  clip?: { min: number[]; max: number[] };
}

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export class SceneBuilder {
  scene = new THREE.Scene();
  group = new THREE.Group();
  sun!: THREE.DirectionalLight;
  hemi!: THREE.HemisphereLight;
  min = new THREE.Vector3(); max = new THREE.Vector3(); center = new THREE.Vector3(); size = new THREE.Vector3();
  radius = 1;
  /** 抽样的顶点坐标（透视取景用：按真实几何而不是包围盒取景） */
  samples: THREE.Vector3[] = [];

  async load(p: Payload, section?: Section, clip?: Job["clip"]) {
    const xyz = new Int16Array(b64ToBytes(p.xyz).buffer), pal = new Uint16Array(b64ToBytes(p.pal).buffer);
    let filter: ((x: number, y: number, z: number) => boolean) | undefined;
    if (section) filter = section.axis === "y" ? (_x, y) => y <= section.at : section.axis === "x" ? x => x >= section.at : (_x, _y, z) => z <= section.at;
    if (clip) {
      const inner = filter, [x0, y0, z0] = clip.min, [x1, y1, z1] = clip.max;
      filter = (x, y, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && y >= y0 && y <= y1 && (!inner || inner(x, y, z));
    }
    const m = mesh({ xyz, pal, specs: p.specs, tiles: p.tiles, atlasSize: p.atlasSize, filter });
    const tex = await new THREE.TextureLoader().loadAsync(p.atlas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 8;
    const mats = {
      opaque: new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }),
      // polygonOffset：草方块侧面叠加层等与底面共面的四边形不闪烁
      cutout: new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      translucent: new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.85 }),
      // 发光方块：不受光照（阴影里、室内也是亮的）
      glow: new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.35, side: THREE.DoubleSide }),
    };
    for (const layer of ["opaque", "cutout", "translucent", "glow"] as const) {
      const g = geometry(m[layer]);
      if (!g) continue;
      const pos = m[layer].position, stride = Math.max(1, Math.floor(pos.length / 3 / 4000)) * 3;
      for (let i = 0; i < pos.length; i += stride) this.samples.push(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2]));
      const me = new THREE.Mesh(g, mats[layer]);
      me.castShadow = layer !== "translucent" && layer !== "glow"; me.receiveShadow = layer !== "glow";
      if (layer === "translucent") me.renderOrder = 2;
      this.group.add(me);
    }
    this.addLights(m.lights);
    this.scene.add(this.group);
    this.min.set(p.bounds.min[0], p.bounds.min[1], p.bounds.min[2]);
    this.max.set(p.bounds.max[0] + 1, p.bounds.max[1] + 1, p.bounds.max[2] + 1);
    if (clip) {
      // 裁剪后按实际保留的几何取包围盒，正交视图才会放大到裁剪区域
      this.min.set(Infinity, Infinity, Infinity); this.max.set(-Infinity, -Infinity, -Infinity);
      for (const layer of ["opaque", "cutout", "translucent", "glow"] as const) {
        const pos = m[layer].position;
        for (let i = 0; i < pos.length; i += 3) { this.min.min(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2])); this.max.max(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2])); }
      }
      if (!Number.isFinite(this.min.x)) { this.min.set(0, 0, 0); this.max.set(1, 1, 1); }
    }
    this.center.addVectors(this.min, this.max).multiplyScalar(0.5);
    this.size.subVectors(this.max, this.min);
    this.radius = this.size.length() / 2;
    this.lights();
  }

  /** 发光方块附近的暖色点光：按 6 格网格聚类，最多 16 盏（室内剖切、檐下灯笼才有光感） */
  private addLights(ls: Float32Array) {
    const cells = new Map<string, { x: number; y: number; z: number; w: number }>();
    for (let i = 0; i < ls.length; i += 4) {
      const k = `${Math.floor(ls[i] / 6)},${Math.floor(ls[i + 1] / 6)},${Math.floor(ls[i + 2] / 6)}`, w = ls[i + 3];
      const c = cells.get(k) ?? { x: 0, y: 0, z: 0, w: 0 };
      c.x += ls[i] * w; c.y += ls[i + 1] * w; c.z += ls[i + 2] * w; c.w += w; cells.set(k, c);
    }
    const top = [...cells.values()].sort((a, c) => c.w - a.w).slice(0, 16);
    for (const c of top) {
      const l = new THREE.PointLight(0xffc98a, 6 + 5 * Math.sqrt(c.w), 11, 1.6);
      l.position.set(c.x / c.w, c.y / c.w, c.z / c.w);
      this.group.add(l);
    }
  }

  private lights() {
    const s = this.scene;
    // 对比度偏高的日光：让深色材质（dark_oak 等）保持深沉，阴影清晰
    this.hemi = new THREE.HemisphereLight(0xdde8ff, 0x6a5a48, 0.95);
    s.add(this.hemi);
    s.add(new THREE.AmbientLight(0xffffff, 0.12));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    // 太阳高度角约 60°：梁下阴影较短，格构不会被斜向长影切成「箭头」花纹
    const dir = new THREE.Vector3(0.45, 1.5, 0.6).normalize();
    sun.position.copy(this.center).addScaledVector(dir, this.radius * 2);
    sun.target.position.copy(this.center);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const r = this.radius * 1.05, cam = sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.1; cam.far = this.radius * 4;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.06;
    // 阴影不压到全黑：保留体积感，但格构的斜向投影不会太刺眼
    sun.shadow.intensity = 0.72;
    s.add(sun, sun.target);
    this.sun = sun;
  }
}

function geometry(b: MeshBuffers): THREE.BufferGeometry | null {
  if (!b.index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(b.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(b.normal, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(b.uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(b.color, 3));
  g.setIndex(new THREE.BufferAttribute(b.index, 1));
  return g;
}

// --------------------------------------------------------------------------- 相机与视图
interface ViewDef { cam: THREE.Camera; title: string; axes?: { h: "x" | "z"; hSign: number; v: "y" | "z" } }

function viewCamera(sb: SceneBuilder, v: View, aspect = 1, yaw?: number, pitch?: number, focus?: Job["focus"]): ViewDef {
  const { center: c, size: s } = sb;
  const D = sb.radius * 3 + 10;
  const ortho = (w: number, h: number) => {
    let hw = w / 2, hh = h / 2;
    if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
    return new THREE.OrthographicCamera(-hw * 1.08, hw * 1.08, hh * 1.08, -hh * 1.08, 0.1, D * 3);
  };
  if (v === "front" || v === "back") {
    const cam = ortho(s.x, s.y), sg = v === "front" ? 1 : -1;
    cam.position.set(c.x, c.y, c.z + sg * D); cam.lookAt(c);
    return { cam, title: v === "front" ? "FRONT (from south, looking north)" : "BACK (from north, looking south)", axes: { h: "x", hSign: sg, v: "y" } };
  }
  if (v === "east" || v === "west") {
    const cam = ortho(s.z, s.y), sg = v === "east" ? 1 : -1;
    cam.position.set(c.x + sg * D, c.y, c.z); cam.lookAt(c);
    return { cam, title: v === "east" ? "SIDE (from east, looking west)" : "SIDE (from west, looking east)", axes: { h: "z", hSign: -sg, v: "y" } };
  }
  if (v === "top") {
    const cam = ortho(s.x, s.z);
    cam.up.set(0, 0, -1); cam.position.set(c.x, c.y + D, c.z); cam.lookAt(c);
    return { cam, title: "TOP (north is up)", axes: { h: "x", hSign: 1, v: "z" } };
  }
  const cam = new THREE.PerspectiveCamera(30, aspect, 0.5, D * 4);
  const yw = ((yaw ?? (v === "iso_nw" ? -135 : 45)) * Math.PI) / 180, pt = ((pitch ?? 30) * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt));
  // 按包围盒 8 个角点的投影迭代收紧距离，让模型填满画面
  let dist = sb.radius * 4;
  const target = c.clone();
  for (let i = 0; i < 8; i++) {
    cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    // 同时把画面中心移到几何投影的中心
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const pts = focusSamples(sb, focus);
    for (const q of pts) { const p = q.clone().project(cam); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const ext = Math.max((x1 - x0) / 2, (y1 - y0) / 2);
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const halfH = Math.tan((cam.fov * Math.PI) / 360) * dist, halfW = halfH * aspect;
    target.addScaledVector(right, ((x0 + x1) / 2) * halfW).addScaledVector(up, ((y0 + y1) / 2) * halfH);
    dist *= 0.35 + 0.65 * (ext / 0.9);
  }
  return { cam, title: v === "iso_nw" ? "PERSPECTIVE (from north-west)" : "PERSPECTIVE (from south-east)" };
}

/** 取景采样点：有 focus 时只保留主体包围盒（水平外扩 margin 比例、向下多留 4 格）内的顶点 */
function focusSamples(sb: SceneBuilder, focus?: Job["focus"]): THREE.Vector3[] {
  const all = sb.samples.length ? sb.samples : [sb.min, sb.max];
  if (!focus) return all;
  const m = focus.margin ?? 0.2, sx = focus.max[0] - focus.min[0] + 1, sz = focus.max[2] - focus.min[2] + 1;
  const lo = new THREE.Vector3(focus.min[0] - sx * m, focus.min[1] - 4, focus.min[2] - sz * m);
  const hi = new THREE.Vector3(focus.max[0] + 1 + sx * m, focus.max[1] + 2, focus.max[2] + 1 + sz * m);
  const pts = all.filter(p => p.x >= lo.x && p.x <= hi.x && p.y >= lo.y && p.y <= hi.y && p.z >= lo.z && p.z <= hi.z);
  return pts.length > 20 ? pts : all;
}

// --------------------------------------------------------------------------- 渲染
export class Renderer {
  gl: THREE.WebGLRenderer;
  focus?: Job["focus"];
  /** 场地模式：正交立面图裁掉「镜头与建筑之间」的地形（建筑包围盒外侧 2 格以外），否则前方山体会挡住建筑 */
  cutFront = false;
  constructor(private sb: SceneBuilder) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
  }

  private draw(v: ViewDef, w: number, h: number, sky: boolean) {
    this.gl.setSize(w, h, false);
    this.sb.scene.background = sky ? skyTexture() : null;
    this.sb.scene.fog = null;
    this.gl.setClearColor(0x000000, 0);
    this.gl.render(this.sb.scene, v.cam);
    return this.gl.domElement;
  }

  /** 一张视图；aspect > 1 时画成宽 size、高 size/aspect 的横条（细长平面的分层平面图） */
  panel(v: View, size: number, section?: Section, labels?: Job["labels"], aspect = 1): HTMLCanvasElement {
    const def = viewCamera(this.sb, v, aspect, undefined, undefined, this.focus);
    const W = size, Hh = Math.round(size / aspect);
    const out = canvas(W, Hh), ctx = out.getContext("2d")!;
    const ortho = !!def.axes;
    if (ortho) {
      ctx.fillStyle = "#eef1f4"; ctx.fillRect(0, 0, W, Hh);
      grid(ctx, def, this.sb, W, Hh, false);
    }
    const f = this.focus;
    if (ortho && this.cutFront && f && v !== "top") {
      const P = (n: [number, number, number], c: number) => new THREE.Plane(new THREE.Vector3(...n), c);
      this.gl.clippingPlanes = [v === "front" ? P([0, 0, -1], f.max[2] + 3) : v === "back" ? P([0, 0, 1], -(f.min[2] - 2))
        : v === "east" ? P([-1, 0, 0], f.max[0] + 3) : P([1, 0, 0], -(f.min[0] - 2))];
    }
    // 俯视图用近乎正上方的光：斜射的阳光会把山墙的影子投在一侧的四坡上，俯视时像一块不对称的黑斑
    const sunAt = this.sb.sun.position.clone();
    if (v === "top") this.sb.sun.position.copy(this.sb.center).addScaledVector(new THREE.Vector3(0, 1, 0.04).normalize(), this.sb.radius * 2);
    ctx.drawImage(this.draw(def, W, Hh, !ortho), 0, 0);
    this.sb.sun.position.copy(sunAt);
    this.gl.clippingPlanes = [];
    if (ortho) grid(ctx, def, this.sb, W, Hh, true);
    // 房间名标签互相避让：与已放的标签重叠时上下错开（最多错开 3 个标签高）
    const placed: [number, number, number, number][] = [];
    for (const l of labels ?? []) {
      const p = new THREE.Vector3(l.at[0] + 0.5, l.at[1], l.at[2] + 0.5).project(def.cam);
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
      const px = l.size ?? 14, x = ((p.x + 1) / 2) * W, y0 = ((1 - p.y) / 2) * Hh;
      ctx.font = `700 ${px}px sans-serif`;
      const w = ctx.measureText(l.text).width + 10, h = px + 8;
      const hit = (y: number) => placed.some(([a, c, bw, bh]) => Math.abs(a - x) * 2 < bw + w && Math.abs(c - y) * 2 < bh + h);
      const y = [0, 1, -1, 2, -2, 3, -3].map(k => y0 + k * (h + 2)).find(v => !hit(v) && v > h / 2 && v < Hh - h / 2) ?? y0;
      placed.push([x, y, w, h]);
      tag(ctx, shown(l.text, l.alt), x, y, px);
    }
    label(ctx, section ? `${def.title} | SECTION ${section.axis}${section.axis === "y" ? "<=" : section.axis === "x" ? ">=" : "<="}${section.at}` : def.title, 8, 18, 13, "left");
    ctx.strokeStyle = "#9aa4ae"; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, W - 1, Hh - 1);
    return out;
  }

  sheet(job: Job): HTMLCanvasElement {
    const views = job.views ?? ["front", "east", "top", "iso"];
    const P = job.panel ?? 600, cols = views.length > 1 ? 2 : 1, rows = Math.ceil(views.length / cols), head = 30;
    const out = canvas(P * cols, P * rows + head), ctx = out.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, out.width, out.height);
    views.forEach((v, i) => ctx.drawImage(this.panel(v, P, job.section), (i % cols) * P, head + Math.floor(i / cols) * P));
    label(ctx, job.title ?? "", 10, 21, 15, "left");
    const s = this.sb.size;
    label(ctx, `bbox ${s.x}x${s.y}x${s.z} (x*y*z) | +x=east +z=south`, out.width - 10, 21, 13, "right");
    return out;
  }

  beauty(job: Job): HTMLCanvasElement {
    const W = job.width ?? 1600, H = job.height ?? 1000;
    const def = viewCamera(this.sb, "iso", W / H, job.yaw, job.pitch ?? 22, job.focus);
    (def.cam as THREE.PerspectiveCamera).fov = 30;
    // 成品图的主光跟着机位：从相机一侧偏 20°、高度角约 35° 打过来。
    // 正面朝北时也不会整面落在阴影里；太阳低，深出檐的影子只盖住墙顶几格（高度角 60° 时整面墙都在檐影里，墙显得又矮又灰）；
    // 光线接近视线方向，柱子投在相邻柱面上的斜向楔形影子基本被挡住
    if (job.yaw !== undefined) {
      const a = ((job.yaw + 20) * Math.PI) / 180, dir = new THREE.Vector3(0.82 * Math.sin(a), 0.57, 0.82 * Math.cos(a)).normalize();
      this.sb.sun.position.copy(this.sb.center).addScaledVector(dir, this.sb.radius * 2);
      // 阴影再淡一些：低太阳下屋面每一级半格台阶都投下一条影子，远看是一道道横纹
      this.sb.sun.shadow.intensity = 0.55;
      // 地面反光：檐下、斗栱、椽子这些朝下的面在真实照片里被地面照亮；只有暗褐的半球地色时它们是一片死黑，读不出层次
      this.sb.hemi.groundColor.set(0xa89880);
    }
    this.sb.scene.fog = new THREE.Fog(0xd8e6f3, this.sb.radius * 3, this.sb.radius * 8);
    const out = canvas(W, H), ctx = out.getContext("2d")!;
    this.gl.setSize(W, H, false);
    this.sb.scene.background = skyTexture();
    this.gl.render(this.sb.scene, def.cam);
    ctx.drawImage(this.gl.domElement, 0, 0);
    // 3D 位置标签（色板、标注用）
    for (const l of job.labels ?? []) {
      const v = new THREE.Vector3(l.at[0] + 0.5, l.at[1], l.at[2] + 0.5).project(def.cam);
      if (v.z < 1) label(ctx, shown(l.text, l.alt), ((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H, l.size ?? 13, "center");
    }
    if (job.title) label(ctx, job.title, 14, H - 16, 16, "left");
    return out;
  }
}

/** 房间名标签：半透明白底圆角框，平面图上压在家具上也读得清 */
function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number) {
  text = shown(text); if (!text) return;
  ctx.font = `700 ${px}px sans-serif`; ctx.textAlign = "center";
  const w = ctx.measureText(text).width + 10, h = px + 8;
  ctx.fillStyle = "rgba(255,255,255,0.82)"; ctx.strokeStyle = "rgba(29,39,51,0.6)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#1d2733"; ctx.fillText(text, x, y + px * 0.36);
}

function canvas(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

let sky: THREE.Texture | null = null;
function skyTexture() {
  if (sky) return sky;
  const c = canvas(2, 256), ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#7fb2e6"); g.addColorStop(0.6, "#c4dcf2"); g.addColorStop(1, "#eef3f7");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 2, 256);
  sky = new THREE.CanvasTexture(c); sky.colorSpace = THREE.SRGBColorSpace;
  return sky;
}

/** 系统里有没有 CJK 字体：把一个汉字和一个必然无字形的码位画出来比像素，相同就是都成了豆腐块 */
let cjk: boolean | undefined;
function cjkFont() {
  if (cjk !== undefined) return cjk;
  const draw = (ch: string) => { const c = canvas(24, 24), ctx = c.getContext("2d")!; ctx.font = "20px sans-serif"; ctx.fillText(ch, 2, 20); return ctx.getImageData(0, 0, 24, 24).data.join(","); };
  return (cjk = draw("\u5385") !== draw("\u{10FFFD}"));
}
/** 没有 CJK 字体时：有 alt 用 alt，否则去掉画不出的字（不画豆腐块） */
function shown(text: string, alt?: string) {
  if (!/[^\x00-\u024f\u2000-\u22ff]/u.test(text) || cjkFont()) return text;
  if (alt) return alt;
  return text.replace(/[^\x00-\u024f\u2000-\u22ff]+/gu, " ").replace(/^[\s\u2014|-]+/, "").replace(/\s{2,}/g, " ").trim();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, align: CanvasTextAlign) {
  text = shown(text); if (!text) return;
  ctx.font = `600 ${px}px sans-serif`; ctx.textAlign = align;
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.strokeText(text, x, y);
  ctx.fillStyle = "#1d2733"; ctx.fillText(text, x, y);
}

/** 正交视图的坐标网格（每 step 格一条线，标注方块坐标） */
function grid(ctx: CanvasRenderingContext2D, def: ViewDef, sb: SceneBuilder, W: number, H: number, labels: boolean) {
  const ax = def.axes!, cam = def.cam;
  const span = Math.max(sb.size.x, sb.size.y, sb.size.z);
  const step = [2, 4, 8, 16, 32, 64].find(s => span / s <= 14) ?? 64;
  const toPx = (p: THREE.Vector3) => { const v = p.clone().project(cam); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
  const coord = (a: "x" | "y" | "z") => ({ lo: Math.ceil(sb.min[a] / step) * step, hi: sb.max[a] - 1 });
  ctx.save();
  ctx.lineWidth = 1;
  const hAxis = coord(ax.h), vAxis = coord(ax.v);
  for (let t = hAxis.lo; t <= hAxis.hi; t += step) {
    const p = sb.center.clone(); p[ax.h] = t + 0.5;
    const [px] = toPx(p);
    if (!labels) { ctx.strokeStyle = t === 0 ? "#b8c2cc" : "#dde3e8"; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke(); }
    else label(ctx, String(t), px, H - 6, 11, "center");
  }
  for (let t = vAxis.lo; t <= vAxis.hi; t += step) {
    const p = sb.center.clone(); p[ax.v] = t + 0.5;
    const [, py] = toPx(p);
    if (!labels) { ctx.strokeStyle = t === 0 ? "#b8c2cc" : "#dde3e8"; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke(); }
    else label(ctx, String(t), 4, py + 4, 11, "left");
  }
  if (labels) {
    const dirTxt = ax.h === "x" ? (ax.hSign > 0 ? "x ->" : "<- x") : ax.hSign > 0 ? "z ->" : "<- z";
    label(ctx, `${dirTxt}   ${ax.v === "y" ? "y up" : "z down"}`, W - 8, H - 22, 11, "right");
  }
  ctx.restore();
}

// --------------------------------------------------------------------------- 对外入口
async function run(p: Payload, job: Job): Promise<string> {
  if (job.kind === "plans") return plans(p, job);
  const sb = new SceneBuilder();
  await sb.load(p, job.section, job.clip);
  const r = new Renderer(sb);
  r.focus = job.focus;
  r.cutFront = !!job.clip;
  const c = job.kind === "beauty" ? r.beauty(job) : job.kind === "single" ? r.panel(job.views?.[0] ?? "iso", job.panel ?? 1000, job.section, job.labels) : r.sheet(job);
  r.gl.dispose();
  return c.toDataURL("image/jpeg", job.quality ?? 0.9);
}

/** 分层平面：每层单独剖切重建网格（剖面处的墙顶要补面），俯视并排，房间名标在房间中心 */
async function plans(p: Payload, job: Job): Promise<string> {
  // 细长平面（长宽比 ≥ 2：船、飞艇、长廊）每层画成一条横幅、竖着叠；否则两列方格；最多 6 层
  const f = job.clip ?? job.focus, ar = f ? Math.max(f.max[0] - f.min[0], f.max[2] - f.min[2]) / Math.max(1, Math.min(f.max[0] - f.min[0], f.max[2] - f.min[2])) : 1;
  const strip = ar >= 2, aspect = strip ? Math.min(4, ar * 0.9) : 1;
  const levels = (job.levels ?? []).slice(0, 6), P = strip ? Math.max(1200, job.panel ?? 800) : job.panel ?? 800, PH = Math.round(P / aspect), head = 30;
  const cols = strip ? 1 : levels.length <= 2 ? levels.length : 2, rows = Math.ceil(levels.length / cols);
  const out = canvas(P * cols, PH * rows + head), ctx = out.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, out.width, out.height);
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i], next = levels[i + 1]?.at ?? Infinity;
    const sb = new SceneBuilder();
    await sb.load(p, { axis: "y", at: lv.at }, job.clip);
    const r = new Renderer(sb);
    r.focus = job.focus;
    const labels = (job.labels ?? []).filter(l => l.at[1] <= lv.at + 1 && l.at[1] > lv.at - 4 && l.at[1] < next);
    const c = r.panel("top", P, { axis: "y", at: lv.at }, labels, aspect);
    r.gl.dispose();
    ctx.drawImage(c, (i % cols) * P, head + Math.floor(i / cols) * PH);
    if (lv.title) label(ctx, lv.title, (i % cols) * P + P - 10, head + Math.floor(i / cols) * PH + 18, 14, "right");
  }
  label(ctx, job.title ?? "", 10, 21, 15, "left");
  return out.toDataURL("image/jpeg", job.quality ?? 0.9);
}

/** 交互式查看器：拖拽旋转、滚轮缩放、右键平移；滑块做水平剖切。按需渲染（只在交互时重绘），静态阴影只算一次 */
async function viewer(p: Payload, root: HTMLElement) {
  let sb = new SceneBuilder();
  await sb.load(p);
  const gl = new THREE.WebGLRenderer({ antialias: true });
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true;
  gl.setPixelRatio(Math.min(devicePixelRatio, 2));
  root.appendChild(gl.domElement);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.5, sb.radius * 20);
  cam.position.copy(sb.center).add(new THREE.Vector3(1, 0.7, 1).normalize().multiplyScalar(sb.radius * 2.2));
  const ctl = new OrbitControls(cam, gl.domElement);
  ctl.target.copy(sb.center);
  const sky = skyTexture();
  let queued = false;
  const draw = () => { queued = false; sb.scene.background = sky; gl.render(sb.scene, cam); };
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  ctl.addEventListener("change", request);
  const slider = (root.querySelector("input.cut") ?? document.getElementById("cut")) as HTMLInputElement | null;
  if (slider) {
    slider.min = String(p.bounds.min[1]); slider.max = String(p.bounds.max[1]); slider.value = slider.max;
    slider.onchange = async () => {
      const at = Number(slider.value), next = new SceneBuilder();
      await next.load(p, at >= p.bounds.max[1] ? undefined : { axis: "y", at });
      sb = next; gl.shadowMap.needsUpdate = true; request();
    };
  }
  // 按容器尺寸渲染（可嵌入报告页面，也可全屏）
  const resize = () => {
    const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
    gl.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); request();
  };
  addEventListener("resize", resize); resize();
}

(window as any).VC = { run, viewer, brief, SceneBuilder, Renderer, THREE };
