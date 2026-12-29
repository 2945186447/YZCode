import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  desktopProductIdentities,
  isPreviewIdentityRequested,
  resolveDesktopArtifactSuffix,
  resolveDesktopProductFlavor,
  resolveWindowsAppUserModelId,
  resolveWindowsAppUserModelIdForFlavor,
  resolveDesktopProductIdentity,
} from "../scripts/desktop-product-identity.mjs";
import { normalizeZCodeProductFlavor } from "../../shared/src/env.js";

describe("YZCode product identity", () => {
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
      appId: "dev.yzcode.app",
      productName: "YZCode",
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
        expect(resolveWindowsAppUserModelId(env)).toBe("dev.yzcode.app");
        expect(resolveWindowsAppUserModelId(env, { isPackaged: false })).toBe("dev.yzcode.app");
      }
    }
    expect(desktopProductIdentities.preview).toBe(desktopProductIdentities.production);
    for (const flavor of ["production", "preview"] as const) {
      expect(resolveWindowsAppUserModelIdForFlavor(flavor)).toBe("dev.yzcode.app");
      expect(normalizeZCodeProductFlavor(flavor, "test")).toBe("production");
      expect(normalizeZCodeProductFlavor(flavor, "production")).toBe("production");
    }
  });
  it("产物后缀只区分后端环境", () => {
    expect(resolveDesktopArtifactSuffix({ ZCODE_ENV: "production" })).toBe("");
    expect(resolveDesktopArtifactSuffix({ ZCODE_ENV: "test" })).toBe("_TEST");
  });
});
