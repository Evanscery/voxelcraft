// 在独立子进程里运行脚本：超时强杀、限制堆内存，避免拖垮 MCP 服务。
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export interface RunResult { ok: boolean; report?: any; error?: string }

export function runScript(scriptPath: string, outDir: string, opts: { timeoutMs?: number; heapMb?: number; site?: string } = {}): Promise<RunResult> {
  const child = join(here, "child.js");
  const timeout = opts.timeoutMs ?? (opts.site ? 60000 : 30000);
  return new Promise(resolve => {
    const p = spawn(process.execPath, [`--max-old-space-size=${opts.heapMb ?? 1024}`, child, scriptPath, outDir], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...(opts.site ? { VC_SITE: opts.site } : {}) } });
    let stderr = "";
    p.stderr.on("data", d => { if (stderr.length < 8000) stderr += d; });
    const timer = setTimeout(() => p.kill("SIGKILL"), timeout);
    p.on("exit", (code, sig) => {
      clearTimeout(timer);
      const reportPath = join(outDir, "build.json");
      if (code === 0 && existsSync(reportPath)) return resolve({ ok: true, report: JSON.parse(readFileSync(reportPath, "utf8")) });
      const why = sig === "SIGKILL" ? `执行超时（${timeout / 1000}s）被终止` : /heap out of memory/i.test(stderr) ? "内存超限（1GB），请缩小规模" : `子进程退出码 ${code}`;
      resolve({ ok: false, error: `${why}\n${stderr.slice(-1500)}` });
    });
  });
}
