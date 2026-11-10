// 本机 HTTP 桥接：游戏 mod 拉起本进程，经 127.0.0.1 + token 提交任务、查询进度。文件都用本机路径交换（mod 与桥接同机）。
//   POST   /jobs            {kind:"design", scan, prompt, owner?} | {kind:"revise", parent, prompt, owner?} → Job
//   GET    /jobs            → Job[]（最近 50 个）
//   GET    /jobs/:id        → JobView（含轮次、预览图路径、评论员意见、结果路径）
//   DELETE /jobs/:id        → {cancelled}
//   GET    /health          → {ok, claude:{loggedIn, authMethod}, textures, busy}
import { createServer, type IncomingMessage, type Server } from "node:http";
import { execFile } from "node:child_process";
import { JobQueue, type QueueOpts } from "./jobs.js";

export interface ServeOpts extends QueueOpts { port?: number; token: string; host?: string }

async function body(req: IncomingMessage): Promise<any> {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 1 << 20) throw new Error("请求体过大"); }
  return s ? JSON.parse(s) : {};
}

let authCache: { at: number; v: any } | null = null;
function claudeAuth(bin: string): Promise<any> {
  if (authCache && Date.now() - authCache.at < 60_000) return Promise.resolve(authCache.v);
  return new Promise(res => execFile(bin, ["auth", "status"], { timeout: 20_000, shell: process.platform === "win32" }, (e, out) => {
    let v: any = { loggedIn: false, error: e?.message };
    try { const j = JSON.parse(out); v = { loggedIn: !!j.loggedIn, authMethod: j.authMethod }; } catch { /* 旧版本 claude 无 JSON 输出 */ }
    authCache = { at: Date.now(), v }; res(v);
  }));
}

export function serve(o: ServeOpts, extraHealth: () => Record<string, unknown> = () => ({})): Promise<{ server: Server; queue: JobQueue; port: number }> {
  const queue = new JobQueue(o);
  const server = createServer(async (req, res) => {
    const send = (code: number, v: unknown) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };
    if (req.headers.authorization !== `Bearer ${o.token}`) return send(401, { error: "unauthorized" });
    const url = new URL(req.url ?? "/", "http://x"), parts = url.pathname.split("/").filter(Boolean);
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        const claude = await claudeAuth(o.claude ?? process.env.VOXELCRAFT_CLAUDE ?? "claude");
        return send(200, { ok: claude.loggedIn, claude, busy: queue.jobs.some(j => j.status === "running"), ...extraHealth() });
      }
      if (parts[0] !== "jobs") return send(404, { error: "not found" });
      if (parts.length === 1 && req.method === "POST") return send(200, queue.submit(await body(req)));
      if (parts.length === 1 && req.method === "GET") return send(200, queue.jobs.slice(-50));
      const id = parts[1];
      if (req.method === "GET") { const j = queue.get(id); return j ? send(200, j) : send(404, { error: `没有任务 ${id}` }); }
      if (req.method === "DELETE") return send(200, { cancelled: queue.cancel(id) });
      return send(405, { error: "method not allowed" });
    } catch (e: any) { return send(400, { error: e.message }); }
  });
  return new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(o.port ?? 0, o.host ?? "127.0.0.1", () => {
      const a = server.address();
      res({ server, queue, port: typeof a === "object" && a ? a.port : 0 });
    });
  });
}
