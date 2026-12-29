// 保留旧构建接口；环境与 Preview 开关不再创建另一种产品身份。
export const ZCODE_PREVIEW_IDENTITY_ENV = "ZCODE_PREVIEW_IDENTITY";
const YZCODE_IDENTITY = Object.freeze({
  flavor: "production",
  appId: "dev.yzcode.app",
  productName: "YZCode",
  linuxExecutableName: "yzcode",
  linuxPackageName: "yzcode",
  cuaHelperInstallVariant: null,
});
export const desktopProductIdentities = Object.freeze({
  production: YZCODE_IDENTITY,
  preview: YZCODE_IDENTITY,
});
export function isPreviewIdentityRequested(_env = process.env) {
  return false;
}
export function resolveDesktopProductFlavor(_env = process.env) {
  return "production";
}
export function resolveDesktopProductIdentity(_env = process.env) {
  return YZCODE_IDENTITY;
}
// 后缀只标记后端环境，不改变产品标识或数据目录。
export function resolveDesktopArtifactSuffix(env = process.env) {
  return env.ZCODE_ENV?.trim().toLowerCase() === "production" ? "" : "_TEST";
}
export function resolveWindowsAppUserModelIdForFlavor(_flavor, _runtime = { isPackaged: true }) {
  return YZCODE_IDENTITY.appId;
}
export function resolveWindowsAppUserModelId(_env = process.env, _runtime = { isPackaged: true }) {
  return YZCODE_IDENTITY.appId;
}
