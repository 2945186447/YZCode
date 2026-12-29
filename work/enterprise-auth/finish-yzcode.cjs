const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
function edit(file, fn) { const p=path.join(root,file); const s=fs.readFileSync(p,'utf8'); fs.writeFileSync(p,fn(s)); }
edit('packages/desktop/scripts/desktop-product-identity.mjs', () => `// 保留旧构建接口；环境与 Preview 开关不再创建另一种产品身份。
export const ZCODE_PREVIEW_IDENTITY_ENV = "ZCODE_PREVIEW_IDENTITY";
const YZCODE_IDENTITY = Object.freeze({
  flavor: "production",
  appId: "dev.yzcode.app",
  productName: "YZCode",
  linuxExecutableName: "yzcode",
  linuxPackageName: "yzcode",
  cuaHelperInstallVariant: null,
});
export const desktopProductIdentities = Object.freeze({ production: YZCODE_IDENTITY, preview: YZCODE_IDENTITY });
export function isPreviewIdentityRequested(_env = process.env) { return false; }
export function resolveDesktopProductFlavor(_env = process.env) { return "production"; }
export function resolveDesktopProductIdentity(_env = process.env) { return YZCODE_IDENTITY; }
// 后缀只标记后端环境，不改变产品标识或数据目录。
export function resolveDesktopArtifactSuffix(env = process.env) {
  return env.ZCODE_ENV?.trim().toLowerCase() === "production" ? "" : "_TEST";
}
export function resolveWindowsAppUserModelIdForFlavor(_flavor, _runtime = { isPackaged: true }) { return YZCODE_IDENTITY.appId; }
export function resolveWindowsAppUserModelId(_env = process.env, _runtime = { isPackaged: true }) { return YZCODE_IDENTITY.appId; }
`);
edit('packages/shared/src/env.ts', s => s.replace(/\/\*\*\n \* 身份缺省[\s\S]*?\n}\n/, `/** 只有 YZCode 一种产品身份；保留参数以兼容已有调用方。 */
export function normalizeZCodeProductFlavor(
  _value: string | undefined,
  _zcodeEnv: ZCodeEnv,
): ZCodeProductFlavor {
  return "production";
}
`));
edit('packages/desktop/src/main/desktopRuntimeEnv.ts', s => s.replace('  ZCODE_PRODUCT_FLAVOR,\n','').replace(/\/\/ 身份看编译期 flavor[\s\S]*?ZCODE_PRODUCT_FLAVOR === "preview";/, '// 开发、测试和打包均使用 YZCode 单一产品身份。\nexport const isPreviewPackagedRuntime = false;').replace(/\(isLocalDevelopmentRuntime \? "YZCode" : isPreviewPackagedRuntime \? "YZCode" : "YZCode"\)/, '"YZCode"'));
edit('packages/desktop/src/main/mcpUserDirectory/legacy.ts', () => `import type { MigrateLegacyCommonMcpRequest, MigrateLegacyCommonMcpResult } from "@zcode/shared";

export async function migrateLegacyCommonMcp(
  _request?: MigrateLegacyCommonMcpRequest,
): Promise<MigrateLegacyCommonMcpResult> {
  // YZCode 使用全新目录；兼容旧 IPC，但不扫描或读取历史产品数据。
  return { servers: {}, totalCount: 0, importedCount: 0, skippedCount: 0 };
}
`);
edit('packages/desktop/scripts/devElectronAppBundle.mjs', s => s.replace('dev.zcode.app.development','dev.yzcode.app'));
edit('packages/desktop/src/main/desktopFinderOpenFolderWorkflow.ts', s => s.replace('dev.zcode.app.finder-open-workflow','dev.yzcode.app.finder-open-workflow'));
edit('mise.toml', s => s.replace('Start the desktop app in an isolated local test environment.', 'Start YZCode against the test backend environment.').replace(/^env = \{ ZCODE_DATA_BASE_DIR = .*\r?\n/m,''));
