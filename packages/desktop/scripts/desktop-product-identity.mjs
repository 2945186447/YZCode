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
// Windows 按 AUMID 关联快捷方式和任务栏图标，开发态 Electron 不能占用安装版的分组。
function windowsAppId(appId, runtime) {
  return runtime?.isPackaged === false ? `${appId}.dev` : appId;
}
export function resolveWindowsAppUserModelIdForFlavor(_flavor, runtime) {
  return windowsAppId(desktopApp.appId, runtime);
}
export function resolveWindowsAppUserModelId(env = process.env, runtime) {
  return windowsAppId(resolveDesktopProductIdentity(env).appId, runtime);
}

// Windows 的单实例锁和 Chromium 会话跟随 userData。测试提供的显式名称优先。
export function resolveDesktopUserDataName(
  isPackaged,
  platform = process.platform,
  applicationName,
) {
  return (
    applicationName ??
    (!isPackaged && platform === "win32" ? `${desktopApp.productName} Dev` : desktopApp.productName)
  );
}
