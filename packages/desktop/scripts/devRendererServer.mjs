import { request } from "node:http";

// Windows 上 Node 探测 localhost 可能命中 ::1，而 Chromium 首次导航却访问 127.0.0.1。
// 监听、探测和窗口地址共用同一组常量，避免探测成功后窗口仍报 ERR_CONNECTION_REFUSED。
export const rendererServer = { host: "127.0.0.1", port: 5174, strictPort: true };
export const rendererUrl = `http://${rendererServer.host}:${rendererServer.port}`;

export function probeHttpUrl(url) {
  return new Promise((resolveProbe) => {
    const req = request(url, { method: "HEAD", timeout: 1_000 }, (res) => {
      res.resume();
      const type = res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      if (res.statusCode === 200 && type === "text/html") {
        resolveProbe({ ok: true });
      } else {
        resolveProbe({ ok: false, reason: `HTTP ${res.statusCode} (${type ?? "unknown"})` });
      }
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => {
      resolveProbe({ ok: false, reason: error.message });
    });
    req.end();
  });
}
