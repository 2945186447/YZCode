import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, access, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import tsupConfig from "../tsup.config";
import { resetDevReadyMarkers } from "../scripts/write-dev-ready-marker.mjs";
import { probeHttpUrl, rendererUrl } from "../scripts/devRendererServer.mjs";

const desktopPackageJsonPath = resolve(import.meta.dirname, "../package.json");
const devScriptPath = resolve(import.meta.dirname, "../scripts/dev.mjs");

const desktopPackageJson = JSON.parse(readFileSync(desktopPackageJsonPath, "utf8")) as {
  scripts: Record<string, string | undefined>;
};
const devScriptSource = readFileSync(devScriptPath, "utf8");
const configs = Array.isArray(tsupConfig) ? tsupConfig : [tsupConfig];

function getConfig(name: string) {
  const target = configs.find((config) => config.name === name);
  expect(target).toBeDefined();
  return target;
}

describe("desktop dev startup ready state", () => {
  it("探测与 Electron 首次导航使用同一个固定回环地址", () => {
    expect(rendererUrl).toBe("http://127.0.0.1:5174");
    expect(devScriptSource).toContain("probeHttpUrl(rendererUrl)");
    expect(devScriptSource).toContain("ELECTRON_RENDERER_URL: rendererUrl");
    expect(devScriptSource).not.toContain("http://localhost:5174");
  });

  it("仅在入口返回 HTML 且状态为 200 时放行", async () => {
    const server = createServer((req, res) => {
      res.writeHead(req.url === "/error" ? 503 : 200, {
        "Content-Type": req.url === "/json" ? "application/json" : "text/html; charset=utf-8",
      });
      res.end();
    });
    await new Promise<void>((ready, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", ready);
    });
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test port");
      const base = `http://127.0.0.1:${address.port}`;
      expect(await probeHttpUrl(base)).toMatchObject({ ok: true });
      expect(await probeHttpUrl(`${base}/error`)).toMatchObject({ ok: false });
      expect(await probeHttpUrl(`${base}/json`)).toMatchObject({ ok: false });
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("开发准备只重置 marker，保留现有入口且可重复执行", async () => {
    const root = await mkdtemp(join(tmpdir(), "yzcode-dev-markers-"));
    try {
      await resetDevReadyMarkers(root);
      const main = join(root, "out/main/index.js");
      const host = join(root, "out/host/index.js");
      for (const file of [main, host]) {
        await mkdir(resolve(file, ".."), { recursive: true });
        await writeFile(file, "synthetic-existing-entry");
      }
      const markers = ["main", "host", "preload", "scheduler", "extension-host"].map((name) =>
        join(root, "out", `.${name}-build-ready`),
      );
      for (const marker of markers) await writeFile(marker, "old-build");
      await resetDevReadyMarkers(root);
      await resetDevReadyMarkers(root);
      for (const file of [main, host])
        expect(await readFile(file, "utf8")).toBe("synthetic-existing-entry");
      for (const marker of markers)
        await expect(access(marker)).rejects.toMatchObject({ code: "ENOENT" });
      for (const name of ["pre-dev", "pre-dev:local-cli"]) {
        expect(desktopPackageJson.scripts[name]).toContain("write-dev-ready-marker.mjs --reset");
        expect(desktopPackageJson.scripts[name]).not.toContain("rmSync");
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it("dev 命令不应再使用 CLI 级 onSuccess，避免 preload 成功时过早放行", () => {
    expect(desktopPackageJson.scripts.dev).not.toContain("--onSuccess");
  });

  it("每个 tsup config 都应在自身成功后写入独立 ready 标记", () => {
    expect(getConfig("main").onSuccess).toBe("node scripts/write-dev-ready-marker.mjs main");
    expect(getConfig("host").onSuccess).toBe("node scripts/write-dev-ready-marker.mjs host");
    expect(getConfig("preload").onSuccess).toBe("node scripts/write-dev-ready-marker.mjs preload");
    // 扩展进程是独立 tsup target（docs/plugins/extension-host.md §12.1），不复制 scheduler 未接 ready 标记的遗漏。
    expect(getConfig("extension-host").onSuccess).toBe(
      "node scripts/write-dev-ready-marker.mjs extension-host",
    );
  });

  it("启动 Electron 前应等待 main/host/preload 全部 ready 标记，而不是只看单个文件", () => {
    expect(devScriptSource).toContain("const buildReadyMarkers = [");
    expect(devScriptSource).toContain('resolve(root, "out/.main-build-ready")');
    expect(devScriptSource).toContain('resolve(root, "out/.host-build-ready")');
    expect(devScriptSource).toContain('resolve(root, "out/.preload-build-ready")');
    expect(devScriptSource).toContain('resolve(root, "out/.extension-host-build-ready")');
    expect(devScriptSource).not.toContain("while (!existsSync(mainBundle))");
  });
});
