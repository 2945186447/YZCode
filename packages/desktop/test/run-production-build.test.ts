import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as productionBuild from "../scripts/run-production-build.mjs";
import {
  createDesktopProductionBuildPlan,
  resolveDesktopBuildCwd,
  resolveDesktopProductionCleanPaths,
} from "../scripts/run-production-build.mjs";

// Windows 上 normalize会把 /repo/ 前缀转成 E:\repo\，导致路径匹配失败
const isWindows = process.platform === "win32";

describe("createDesktopProductionBuildPlan", () => {
  it("编译器的大量 stdout/stderr 写普通日志文件，保留失败输出", async () => {
    expect(typeof productionBuild.runDesktopBuildCommand).toBe("function");
    const cwd = await mkdtemp(join(tmpdir(), "zcode-production-build-log-"));
    try {
      const args = [
        "-e",
        `
        const fs = require('node:fs');
        if (!fs.fstatSync(1).isFile() || !fs.fstatSync(2).isFile()) process.exit(9);
        process.stdout.write('x'.repeat(1024 * 1024));
        process.stderr.write('compiler-detail');
        process.stdout.write(process.env.FORCE_COLOR === '0' ? 'no-color' : 'color');
      `,
      ];
      await productionBuild.runDesktopBuildCommand({
        label: "fixture",
        command: process.execPath,
        args,
        cwd,
        env: process.env,
      });
      const log = await readFile(join(cwd, "out/metadata/build-logs/fixture.log"), "utf8");
      expect(log).toContain("x".repeat(1024 * 1024));
      expect(log).toContain("compiler-detail");
      expect(log).toContain("no-color");
      await expect(
        productionBuild.runDesktopBuildCommand({
          label: "failure",
          command: process.execPath,
          args: ["-e", "console.error('compile-failed'); process.exit(7)"],
          cwd,
          env: process.env,
        }),
      ).rejects.toThrow(/code 7[\s\S]*compile-failed/);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("应通过显式环境变量在各平台统一开启 production 构建", () => {
    const plan = createDesktopProductionBuildPlan({
      cwd: "/repo/packages/desktop",
      baseEnv: { PATH: "/usr/bin" },
    });

    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      label: "desktop production bundles",
      parallel: [
        {
          command: "pnpm",
          args: ["exec", "tsup"],
          env: {
            PATH: "/usr/bin",
            NODE_ENV: "production",
          },
        },
        {
          command: "pnpm",
          args: ["exec", "vite", "build"],
          env: {
            PATH: "/usr/bin",
            NODE_ENV: "production",
          },
        },
      ],
    });
  });

  it("默认构建 cwd 应落在 desktop 包根目录，而不是 scripts 子目录", () => {
    expect(resolveDesktopBuildCwd()).toMatch(/packages[\\/]desktop$/);
  });

  (isWindows ? it.skip : it)("生产构建前应清理会进入 app.asar 的旧 out 产物但保留 metadata", () => {
    expect(resolveDesktopProductionCleanPaths("/repo/packages/desktop")).toEqual([
      "/repo/packages/desktop/out/main",
      "/repo/packages/desktop/out/host",
      "/repo/packages/desktop/out/preinstalled-tools",
      "/repo/packages/desktop/out/preload",
      "/repo/packages/desktop/out/renderer",
      "/repo/packages/desktop/out/plugin-sandbox",
      "/repo/packages/desktop/out/extension-host",
      "/repo/packages/desktop/out/.main-build-ready",
      "/repo/packages/desktop/out/.host-build-ready",
      "/repo/packages/desktop/out/.preload-build-ready",
      "/repo/packages/desktop/out/.extension-host-build-ready",
    ]);
  });
});
