const fs=require('node:fs');const path=require('node:path');const root=path.resolve(__dirname,'../..');
const file=path.join(root,'packages/desktop/test/desktopProductIdentity.test.ts');
const old=fs.readFileSync(file,'utf8');
const start=old.indexOf('  it("根锁文件'); const end=old.indexOf('\n  it(',start+5);
fs.writeFileSync(file, `import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  desktopProductIdentities, isPreviewIdentityRequested, resolveDesktopArtifactSuffix,
  resolveDesktopProductFlavor, resolveWindowsAppUserModelId,
  resolveWindowsAppUserModelIdForFlavor, resolveDesktopProductIdentity,
} from "../scripts/desktop-product-identity.mjs";
import { normalizeZCodeProductFlavor } from "../../shared/src/env.js";

describe("YZCode product identity", () => {
${old.slice(start,end)}
  it("所有后端环境和历史 Preview 开关均使用唯一 YZCode 身份", () => {
    const expected = { flavor: "production", appId: "dev.yzcode.app", productName: "YZCode",
      linuxExecutableName: "yzcode", linuxPackageName: "yzcode", cuaHelperInstallVariant: null };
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
`);
const linux=path.join(root,'packages/desktop/test/electronBuilderLinuxPackageTargets.test.ts');
fs.writeFileSync(linux,fs.readFileSync(linux,'utf8').replace('rpm 与 deb 的 packageName 按 flavor 拆分且保持一致','rpm、deb 与 pacman 统一使用 yzcode 包名').replace(/    \/\/ 生产版与 Preview[^]*?    const identity/, '    // 各种分发格式属于同一个 YZCode 产品。\n    const identity'));
