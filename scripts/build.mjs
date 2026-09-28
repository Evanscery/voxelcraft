// 打包：page.js（浏览器 IIFE）+ child/server/cli（Node ESM）。playwright-core 保持外部依赖。
import { build } from "esbuild";
const node = { bundle: true, platform: "node", format: "esm", target: "node20", external: ["playwright-core"], logLevel: "warning",
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } };
await Promise.all([
  build({ entryPoints: ["src/render/page/main.ts"], bundle: true, format: "iife", minify: true, outfile: "dist/page.js", logLevel: "warning" }),
  build({ ...node, entryPoints: ["src/runner/child.ts"], outfile: "dist/child.js" }),
  build({ ...node, entryPoints: ["src/cli.ts"], outfile: "dist/cli.js" }),
  build({ ...node, entryPoints: ["src/server.ts"], outfile: "dist/server.js" }),
  build({ ...node, entryPoints: ["src/report.ts"], outfile: "dist/report.js" }),
]);
console.log("✓ built dist/");
