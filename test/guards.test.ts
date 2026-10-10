import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const files = (dir: string, ext: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name), ext) : e.name.endsWith(ext) ? [join(dir, e.name)] : []));

describe("防回潮守卫", () => {
  it("skills 文档里没有某个 bench 任务专属的数字或词", () => {
    // 这些是上一阶段对 T1（清水寺·山地）过拟合时写进文档的推荐尺寸、占地比例和任务名
    const banned = [/52\s*,\s*24/, /34\s*,\s*28/, /13\.5\s*%/, /kiyomizu/i, /清水/, /舞台/, /cands\[0\]/, /楽舎/, /评委/, /mountain-1/];
    const hits: string[] = [];
    for (const f of files("skills", ".md")) {
      const text = readFileSync(f, "utf8");
      for (const re of banned) if (re.test(text)) hits.push(`${f}: ${re}`);
    }
    expect(hits).toEqual([]);
  });
  it("DSL（src/dsl 及其传递依赖）不依赖 node 内置模块（将来可在 mod 内嵌 JS 引擎里运行）", () => {
    // 从 dsl 的每个文件沿相对 import 走完传递闭包；textures/catalog 这类读资源的宿主模块不应被 DSL 引到
    const seen = new Set<string>(), bad: string[] = [];
    const visit = (f: string) => {
      if (seen.has(f)) return; seen.add(f);
      const text = readFileSync(f, "utf8");
      if (/from\s+["'](node:|fs["']|path["']|child_process)|require\(/.test(text)) bad.push(f);
      for (const m of text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["'](\.{1,2}\/[^"']+)\.js["']/gm)) visit(join(f, "..", m[1] + ".ts"));
    };
    files("src/dsl", ".ts").forEach(visit);
    expect(bad).toEqual([]);
    expect(seen.size).toBeGreaterThan(15);
  });
});
