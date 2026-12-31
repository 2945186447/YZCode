import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { parseEnv } from "node:util";
import { loadConfigFromFile } from "vite";
import {
  desktopConfigDigest,
  recordDesktopBuild,
  verifyDesktopBuild,
} from "../scripts/desktop-build-stamp.mjs";
import { resolve } from "node:path";
import {
  desktopProductIdentities,
  resolveDesktopIconPath,
  resolveDesktopUserDataName,
  isPreviewIdentityRequested,
  resolveDesktopArtifactSuffix,
  resolveDesktopProductFlavor,
  resolveWindowsAppUserModelId,
  resolveWindowsAppUserModelIdForFlavor,
  resolveDesktopProductIdentity,
} from "../scripts/desktop-product-identity.mjs";
import { normalizeZCodeProductFlavor } from "../../shared/src/env.js";

const defaults = parseEnv(readFileSync(resolve(import.meta.dirname, "../../../.env.app"), "utf8"));

describe("YZCode product identity", () => {
  it("打包配置同步应用名、版本、作者、图标、输出路径与 Windows 身份", async () => {
    const env = {
      APP_NAME: "Demo Desktop",
      APP_ID: "dev.example.demo",
      APP_VERSION: "8.9.10",
      APP_AUTHOR: "Demo Team",
      APP_DESCRIPTION: "Demo Client",
      APP_DIST_DIR: "dist-demo",
      APP_ICON: "build/icon_installer.ico",
      APP_INSTALLER_ICON: "build/icon.ico",
      ZCODE_TARGET_OS: "win32",
    };
    try {
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      vi.resetModules();
      const { default: config } = await import("../electron-builder.config.js");
      expect(config).toMatchObject({
        appId: env.APP_ID,
        productName: env.APP_NAME,
        extraMetadata: {
          productName: env.APP_NAME,
          version: env.APP_VERSION,
          author: { name: env.APP_AUTHOR },
          description: env.APP_DESCRIPTION,
        },
        directories: { output: env.APP_DIST_DIR },
        win: { icon: env.APP_ICON },
        nsis: { installerIcon: env.APP_INSTALLER_ICON, uninstallerIcon: env.APP_INSTALLER_ICON },
      });
      expect(resolveWindowsAppUserModelId(env)).toBe(env.APP_ID);
      const { default: configs } = await import("../tsup.config");
      const defines = configs.find((config) => config.name === "main")?.define;
      expect(JSON.parse(defines.__ZCODE_DESKTOP_APP__)).toMatchObject({
        productName: env.APP_NAME,
        appId: env.APP_ID,
        author: env.APP_AUTHOR,
        icon: env.APP_ICON,
      });
      expect(JSON.parse(defines.__ZCODE_VERSION__)).toBe(env.APP_VERSION);
      const installer = readFileSync(
        resolve(import.meta.dirname, "../build/installer.nsh"),
        "utf8",
      );
      expect(installer).toContain("请关闭 ${PRODUCT_NAME} 后重试");
      expect(installer).not.toMatch(/(?:Abort|DetailPrint|NSD_CreateLabel).*YZCode/);
      const tray = config.extraResources.find((entry) => entry.to === "tray_icon.ico");
      expect(tray?.from).toBe(env.APP_ICON);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("主页面和辅助窗口用转义后的应用名，favicon 来自指定 ICO", async () => {
    const root = resolve(import.meta.dirname, "..");
    const dir = await mkdtemp(resolve(tmpdir(), "desktop-icon-"));
    try {
      const icon = resolve(dir, "custom.ico");
      const bytes = Buffer.from("custom icon fixture");
      await writeFile(icon, bytes);
      vi.stubEnv("APP_NAME", "Demo & Team");
      vi.stubEnv("APP_ICON", icon);
      vi.stubEnv("APP_VERSION", "8.9.10");
      const result = await loadConfigFromFile(
        { command: "build", mode: "production" },
        resolve(root, "vite.config.ts"),
        root,
        "silent",
      );
      expect(result?.config.define?.__ZCODE_VERSION__).toBe('"8.9.10"');
      const plugin = result?.config.plugins?.find((item) => item?.name === "yzcode:app-title");
      for (const page of ["index", "plugin-sandbox", "cua-permission-panel"]) {
        const source = readFileSync(resolve(root, "src/renderer", page + ".html"), "utf8");
        const html = plugin.transformIndexHtml(source);
        expect(html).toContain("<title>Demo &amp; Team");
        if (page === "index") {
          expect(html).toContain("data:image/x-icon;base64," + bytes.toString("base64"));
          expect(html).not.toContain(icon);
        }
      }
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("Windows 窗口与托盘共用 ICO，其他平台保留 PNG", () => {
    expect(resolveDesktopIconPath(false, "win32")).toBe(
      resolve(import.meta.dirname, "..", defaults.APP_ICON),
    );
    expect(resolveDesktopIconPath(false, "darwin")).toBe(
      resolve(import.meta.dirname, "../build/icon.png"),
    );
  });

  it("拒绝缺失、配置变更或被开发编译覆盖的旧产物，允许独立输出目录", async () => {
    const cwd = await mkdtemp(resolve(tmpdir(), "desktop-stamp-"));
    const env = {
      APP_NAME: "Demo",
      APP_VERSION: "8.9.10",
      APP_ICON: "test.ico",
      ENTERPRISE_API_BASE_URL: "https://example.com",
      ZCODE_AUTO_UPDATE: "1",
    };
    try {
      await mkdir(resolve(cwd, "out/main"), { recursive: true });
      await mkdir(resolve(cwd, "out/renderer"), { recursive: true });
      await writeFile(resolve(cwd, "out/main/index.js"), "main");
      await writeFile(resolve(cwd, "out/renderer/index.html"), "renderer");
      await writeFile(resolve(cwd, "test.ico"), "icon");
      await expect(verifyDesktopBuild(cwd, env)).rejects.toThrow("--skip-build");
      await recordDesktopBuild(cwd, await desktopConfigDigest(cwd, env));
      await verifyDesktopBuild(cwd, { ...env, APP_DIST_DIR: "dist-arm64" });
      for (const change of [
        { APP_NAME: "Renamed" },
        { APP_ID: "demo.changed.app" },
        { APP_VERSION: "8.9.11" },
        { ENTERPRISE_API_BASE_URL: "https://example.org" },
        { ZCODE_AUTO_UPDATE: "0" },
      ]) {
        await expect(verifyDesktopBuild(cwd, { ...env, ...change })).rejects.toThrow(
          "--skip-build",
        );
      }
      await writeFile(resolve(cwd, "test.ico"), "different icon");
      await expect(verifyDesktopBuild(cwd, env)).rejects.toThrow("--skip-build");
      await writeFile(resolve(cwd, "test.ico"), "icon");
      await writeFile(resolve(cwd, "out/main/index.js"), "dev");
      await expect(verifyDesktopBuild(cwd, env)).rejects.toThrow("--skip-build");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("根锁文件的发布版本与构建版本一致", () => {
    // 合并上游发布提交只对齐当前版本，不恢复上游旧版本，也不重算依赖锁。
    const readRootJson = (name: string) =>
      JSON.parse(readFileSync(resolve(import.meta.dirname, "../../..", name), "utf8"));
    const version = readRootJson("package.json").version;
    const lock = readRootJson("package-lock.json");
    expect(lock.version).toBe(version);
    expect(lock.packages[""].version).toBe(version);
  });

  it("所有后端环境和历史 Preview 开关均使用唯一 YZCode 身份", () => {
    const expected = {
      flavor: "production",
      appId: defaults.APP_ID,
      productName: defaults.APP_NAME,
      linuxExecutableName: "yzcode",
      linuxPackageName: "yzcode",
      cuaHelperInstallVariant: null,
    };
    for (const backend of [undefined, "test", "production", "staging"]) {
      for (const flag of [undefined, "0", "1", "true"]) {
        const env = { ZCODE_ENV: backend, ZCODE_PREVIEW_IDENTITY: flag };
        expect(resolveDesktopProductIdentity(env)).toEqual(expected);
        expect(resolveDesktopProductFlavor(env)).toBe("production");
        expect(isPreviewIdentityRequested(env)).toBe(false);
        expect(resolveWindowsAppUserModelId(env)).toBe(defaults.APP_ID);
        expect(resolveWindowsAppUserModelId(env, { isPackaged: false })).toBe(
          defaults.APP_ID + ".dev",
        );
      }
    }
    expect(desktopProductIdentities.preview).toBe(desktopProductIdentities.production);
    for (const flavor of ["production", "preview"] as const) {
      expect(resolveWindowsAppUserModelIdForFlavor(flavor)).toBe(defaults.APP_ID);
      expect(resolveWindowsAppUserModelIdForFlavor(flavor, { isPackaged: false })).toBe(
        defaults.APP_ID + ".dev",
      );
      expect(normalizeZCodeProductFlavor(flavor, "test")).toBe("production");
      expect(normalizeZCodeProductFlavor(flavor, "production")).toBe("production");
    }
  });
  it("Windows 开发进程的任务栏和单实例锁与安装版隔离", () => {
    expect(resolveWindowsAppUserModelId({ APP_ID: "example.desktop" }, { isPackaged: false })).toBe(
      "example.desktop.dev",
    );
    expect(resolveDesktopUserDataName(true, "win32")).toBe(defaults.APP_NAME);
    expect(resolveDesktopUserDataName(false, "win32")).toBe(defaults.APP_NAME + " Dev");
    expect(resolveDesktopUserDataName(false, "win32", "Demo")).toBe("Demo");
    expect(resolveDesktopUserDataName(false, "linux")).toBe(defaults.APP_NAME);
  });
  it("产物后缀只区分后端环境", () => {
    expect(resolveDesktopArtifactSuffix({ ZCODE_ENV: "production" })).toBe("");
    expect(resolveDesktopArtifactSuffix({ ZCODE_ENV: "test" })).toBe("_TEST");
  });
});
