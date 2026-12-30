import {
  ZCODE_APP_NAME,
  ZCODE_VERSION,
  resolveForceUpdateRequirement,
  type ForceUpdateRequirement,
  type Locale,
} from "@zcode/shared";
import { requestForceAutoUpdate, type ForceAutoUpdateState } from "./autoUpdater.js";
import { showForceUpdatePrompt } from "./forceUpdatePrompt.js";

import { desktopDownloadPath } from "@zcode/shared/enterprise-auth";
import { fetchDesktopManifest, getElectronReleasePlatform } from "./manifestUpdateProvider.js";

export interface ForceUpdateDialogText {
  title: string;
  message: string;
  detail: string;
  autoUpdateButton: string;
  manualUpdateButton: string;
  quitButton: string;
}

export interface ForceUpdateGuardLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
}

export interface ForceUpdateGuardResult {
  blocked: boolean;
  requirement?: ForceUpdateRequirement;
}

export interface ForceUpdateGuardOptions {
  locale: Locale;
  logger: ForceUpdateGuardLogger;
  endpointOrigin: string;
  requestAutoUpdate?: (
    onStateChange?: (state: ForceAutoUpdateState) => void,
  ) => (() => void) | void;
  onBlocked?: (requirement: ForceUpdateRequirement) => void;
}

export async function resolveDesktopForceUpdateRequirement(
  options: Pick<ForceUpdateGuardOptions, "logger" | "endpointOrigin">,
): Promise<ForceUpdateRequirement | null> {
  try {
    const { minimumVersion } = await fetchDesktopManifest(options.endpointOrigin, "stable");
    if (!minimumVersion) return null;
    return resolveForceUpdateRequirement({
      currentVersion: ZCODE_VERSION,
      forceUpdate: { minimalVersion: minimumVersion },
    });
  } catch (error) {
    options.logger.warn("[force-update] 企业清单不可用，跳过启动强更校验", { error });
    return null;
  }
}

export function formatForceUpdateDialogText(
  requirement: ForceUpdateRequirement,
  locale: Locale,
): ForceUpdateDialogText {
  if (locale === "zh-CN") {
    return {
      title: `需要升级 ${ZCODE_APP_NAME}`,
      message: "当前版本无法继续使用",
      detail: `当前版本：v${requirement.currentVersion}\n最低可用版本：v${requirement.minimalVersion}`,
      autoUpdateButton: "自动升级",
      manualUpdateButton: "手动升级",
      quitButton: "退出",
    };
  }

  return {
    title: `Update ${ZCODE_APP_NAME}`,
    message: "The current version can no longer be used",
    detail: `Current version: v${requirement.currentVersion}\nMinimum supported version: v${requirement.minimalVersion}`,
    autoUpdateButton: "Auto update",
    manualUpdateButton: "Manual update",
    quitButton: "Quit",
  };
}

export async function maybeBlockStartupForForceUpdate(
  options: ForceUpdateGuardOptions,
): Promise<ForceUpdateGuardResult> {
  const requirement = await resolveDesktopForceUpdateRequirement(options);
  if (!requirement) {
    return { blocked: false };
  }

  options.logger.warn("[force-update] 远端配置要求强制升级，阻止创建主窗口", requirement);
  options.onBlocked?.(requirement);
  const { app, shell } = await import("electron");
  const action = await showForceUpdatePrompt(
    formatForceUpdateDialogText(requirement, options.locale),
    options.locale,
    options.logger,
    {
      startAutoUpdate: (onStateChange) =>
        options.requestAutoUpdate?.(onStateChange) ??
        requestForceAutoUpdate(onStateChange, "force-update", requirement.minimalVersion),
    },
  );
  if (action === "auto") {
    return { blocked: true, requirement };
  }

  if (action === "manual") {
    const url = new URL(desktopDownloadPath, options.endpointOrigin);
    url.searchParams.set("platform", getElectronReleasePlatform());
    await shell.openExternal(url.href);
  }

  // 强制升级命中后不能进入主界面；非自动升级路径处理完弹窗后退出，避免露出旧客户端功能。
  app.quit();
  return { blocked: true, requirement };
}
