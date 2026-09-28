// 生成自包含的交互式 viewer.html（内嵌渲染包、模型与贴图图集），可直接用浏览器打开。
import { writeFileSync } from "node:fs";
import type { ModelData } from "../core/world.js";
import { pageBundle, payloadFor } from "../render/headless.js";

export function writeViewer(model: ModelData, out: string, title: string) {
  const payload = JSON.stringify(payloadFor(model)).replace(/</g, "\\u003c");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, "")} — VoxelCraft</title>
<style>html,body{margin:0;height:100%;overflow:hidden;font:13px sans-serif}#hud{position:fixed;left:12px;top:10px;background:#fffc;padding:6px 10px;border-radius:6px}</style></head>
<body><div id="hud"><b>${title.replace(/</g, "")}</b> · ${model.count} blocks · 拖拽旋转 / 滚轮缩放 / 右键平移 · 剖切 y <input id="cut" type="range" step="1"></div>
<div id="root" style="width:100vw;height:100vh"></div>
<script>${pageBundle()}</script>
<script>VC.viewer(${payload}, document.getElementById("root"));</script></body></html>`;
  writeFileSync(out, html);
}
