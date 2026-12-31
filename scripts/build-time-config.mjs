import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { parseEnv } from "node:util";

async function readEnvFile(root, name) {
  try {
    return parseEnv(await readFile(resolve(root, name), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

function timerMs(values, key) {
  const value = values[key]?.trim();
  if (value === undefined) return undefined;
  // Node 会把越界时长改为 1ms，导致主进程持续发起同步请求。
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 2_147_483_647) {
    throw new Error(`${key} must be an integer from 1 to 2147483647 ms`);
  }
  return Number(value);
}

async function readDesktopEnv(root, env, production) {
  const mode = production ? ".env.production" : ".env.development";
  const [defaults, common, local, modeLocal] = await Promise.all([
    readEnvFile(root, mode),
    readEnvFile(root, ".env"),
    production ? {} : readEnvFile(root, ".env.local"),
    readEnvFile(root, mode + ".local"),
  ]);
  // 保留已有 .env 中的企业地址覆盖，生产构建不继承本机开发文件。
  const values = { ...defaults, ...common, ...local, ...modeLocal, ...env };
  // CDN 沿用原有的模式文件优先级。
  return { values, cdn: { ...common, ...defaults, ...modeLocal } };
}

/** APP_* 只在构建时解析。打包脚本本身不会自动设置 NODE_ENV。 */
export async function resolveDesktopAppConfig({
  root = resolve(import.meta.dirname, ".."),
  env = process.env,
  production = env.NODE_ENV === "production",
} = {}) {
  const [shared, { values }] = await Promise.all([
    readEnvFile(root, ".env.app"),
    readDesktopEnv(root, env, production),
  ]);
  const get = (key) => (values[key] ?? shared[key] ?? "").trim();
  const app = {
    APP_NAME: get("APP_NAME"),
    APP_ID: get("APP_ID"),
    APP_VERSION: get("APP_VERSION"),
    APP_AUTHOR: get("APP_AUTHOR"),
    APP_DESCRIPTION: get("APP_DESCRIPTION"),
    APP_ICON: get("APP_ICON"),
    APP_INSTALLER_ICON: get("APP_INSTALLER_ICON"),
    APP_DIST_DIR:
      env.APP_DIST_DIR?.trim() || env.ZCODE_DESKTOP_DIST_DIR?.trim() || get("APP_DIST_DIR"),
  };
  for (const [key, value] of Object.entries(app)) {
    if ((!value && key !== "APP_VERSION") || /[\r\n]/.test(value)) {
      throw new Error(`Invalid ${key} in desktop configuration`);
    }
  }
  if (/[<>:"/\\|?*]|[.]$|\$\{/.test(app.APP_NAME)) throw new Error("Invalid APP_NAME");
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(app.APP_ID)) throw new Error("Invalid APP_ID");
  if (app.APP_VERSION && !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(app.APP_VERSION)) {
    throw new Error("APP_VERSION must have the form 1.2.3");
  }
  for (const key of ["APP_ICON", "APP_INSTALLER_ICON"]) {
    if (!/\.ico$/i.test(app[key]) || /[*?]/.test(app[key])) throw new Error(`Invalid ${key}`);
  }
  // Builder 清理输出目录时不能指向工程本身、上级目录或磁盘根。
  const desktopRoot = resolve(root, "packages/desktop");
  const output = resolve(desktopRoot, app.APP_DIST_DIR);
  const toDesktop = relative(output, desktopRoot);
  if (!isAbsolute(toDesktop) && toDesktop !== ".." && !toDesktop.startsWith(".." + sep)) {
    throw new Error("Invalid APP_DIST_DIR");
  }
  return app;
}

/** 仅返回构建需要的公开字段，不把整份 .env 注入 bundle。 */
export async function resolveDesktopMainBuildConfig({
  root = resolve(import.meta.dirname, ".."),
  env = process.env,
} = {}) {
  const { values, cdn } = await readDesktopEnv(root, env, env.NODE_ENV === "production");
  const raw = values.ENTERPRISE_API_BASE_URL?.trim();
  const url = raw && URL.parse(raw);
  if (!url || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(raw)) {
    throw new Error(
      "ENTERPRISE_API_BASE_URL must be an HTTP(S) origin without credentials or path",
    );
  }
  return {
    enterprise: {
      baseUrl: url.origin,
      timeoutMs: timerMs(values, "ENTERPRISE_API_TIMEOUT_MS"),
      pollMs: timerMs(values, "ENTERPRISE_SYNC_INTERVAL_MS"),
      retryMs: timerMs(values, "ENTERPRISE_SYNC_RETRY_MS"),
    },
    cdn: {
      CDN_DOMAIN: env.CDN_DOMAIN || cdn.CDN_DOMAIN,
      OSS_PATH_PREFIX: env.OSS_PATH_PREFIX || cdn.OSS_PATH_PREFIX,
    },
  };
}

/**
 * 私有默认配置只用于 ARMS RUM 和事件上报。自动更新与企业地址共用桌面环境文件。
 * 规则见 docs/desktop/build-time-optional-capabilities.md。
 */
export const PRIVATE_BUILD_DEFAULTS_PATH = resolve(
  import.meta.dirname,
  "../config/private/build-defaults.json",
);

const ENABLED_VALUES = new Set(["1", "true", "yes"]);

async function readPrivateDefaults(path) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`构建期私有默认配置必须是 JSON 对象：${path}`);
    }
    return parsed;
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

function pickValue(env, defaults, key) {
  // 环境变量显式设置（包括空字符串）时优先，空字符串表示关闭该项能力
  if (typeof env[key] === "string") return env[key].trim();
  const value = defaults[key];
  return typeof value === "string" ? value.trim() : "";
}

export async function resolveBuildTimeConfig(
  env = process.env,
  { root = resolve(import.meta.dirname, ".."), defaultsPath = PRIVATE_BUILD_DEFAULTS_PATH } = {},
) {
  const [defaults, { values }] = await Promise.all([
    readPrivateDefaults(defaultsPath),
    readDesktopEnv(root, env, env.NODE_ENV === "production"),
  ]);
  return {
    armsRumEndpoint: pickValue(env, defaults, "ZCODE_ARMS_RUM_ENDPOINT"),
    telemetryReportEndpoint: pickValue(env, defaults, "ZCODE_TELEMETRY_REPORT_ENDPOINT"),
    autoUpdateEnabled: ENABLED_VALUES.has(values.ZCODE_AUTO_UPDATE?.trim().toLowerCase()),
  };
}

export function createBuildTimeConfigDefines(config) {
  return {
    __ZCODE_ARMS_RUM_ENDPOINT__: JSON.stringify(config.armsRumEndpoint),
    __ZCODE_TELEMETRY_REPORT_ENDPOINT__: JSON.stringify(config.telemetryReportEndpoint),
    __ZCODE_AUTO_UPDATE_ENABLED__: JSON.stringify(config.autoUpdateEnabled),
  };
}
