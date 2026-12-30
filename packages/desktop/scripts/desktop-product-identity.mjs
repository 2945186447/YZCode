import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseEnv } from "node:util";

// 只有未编译的脚本和工程测试需要共享默认值。构建器会另外传入已合并的模式配置。
function sourceDefaults() {
  const root = resolve(
    import.meta.dirname,
    basename(import.meta.dirname) === "scripts" ? "../../.." : "../..",
  );
  const app = parseEnv(readFileSync(resolve(root, ".env.app"), "utf8"));
  return {
    appId: app.APP_ID,
    productName: app.APP_NAME,
    author: app.APP_AUTHOR,
    icon: app.APP_ICON,
  };
}

// 安装包只使用 Main 的构建常量，不读取外部文件或 APP_* 进程变量。
export const desktopApp =
  typeof __ZCODE_DESKTOP_APP__ === "undefined" ? sourceDefaults() : __ZCODE_DESKTOP_APP__;

// 保留旧构建接口；环境与 Preview 开关不再创建另一种产品身份。
export const ZCODE_PREVIEW_IDENTITY_ENV = "ZCODE_PREVIEW_IDENTITY";
const YZCODE_IDENTITY = Object.freeze({
  flavor: "production",
  appId: desktopApp.appId,
  productName: desktopApp.productName,
  linuxExecutableName: "yzcode",
  linuxPackageName: "yzcode",
  cuaHelperInstallVariant: null,
});
export const desktopProductIdentities = Object.freeze({
  production: YZCODE_IDENTITY,
  preview: YZCODE_IDENTITY,
});
// Main 在 out/main 中运行。安装后只读随包资源，不能依赖启动目录或构建机器的路径。
export function resolveDesktopIconPath(isPackaged, platform = process.platform) {
  const windows = platform === "win32";
  if (isPackaged) return resolve(process.resourcesPath, windows ? "tray_icon.ico" : "icon.png");
  const desktopRoot = resolve(
    import.meta.dirname,
    basename(import.meta.dirname) === "scripts" ? ".." : "../..",
  );
  return resolve(desktopRoot, windows ? desktopApp.icon : "build/icon.png");
}
export function isPreviewIdentityRequested(_env = process.env) {
  return false;
}
export function resolveDesktopProductFlavor(_env = process.env) {
  return "production";
}
export function resolveDesktopProductIdentity(env = process.env) {
  return {
    ...YZCODE_IDENTITY,
    appId: env.APP_ID?.trim() || YZCODE_IDENTITY.appId,
    productName: env.APP_NAME?.trim() || YZCODE_IDENTITY.productName,
  };
}
// 后缀只标记后端环境，不改变产品标识或数据目录。
export function resolveDesktopArtifactSuffix(env = process.env) {
  return env.ZCODE_ENV?.trim().toLowerCase() === "production" ? "" : "_TEST";
}
export function resolveWindowsAppUserModelIdForFlavor(_flavor, _runtime = { isPackaged: true }) {
  return desktopApp.appId;
}
export function resolveWindowsAppUserModelId(env = process.env, _runtime = { isPackaged: true }) {
  return resolveDesktopProductIdentity(env).appId;
}
