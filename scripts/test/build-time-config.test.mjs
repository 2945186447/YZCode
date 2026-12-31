import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import {
  createBuildTimeConfigDefines,
  resolveBuildTimeConfig,
  resolveDesktopAppConfig,
  resolveDesktopMainBuildConfig,
} from "../build-time-config.mjs";

const dir = await mkdtemp(join(tmpdir(), "zcode-build-time-config-"));
after(() => rm(dir, { recursive: true, force: true }));

async function writeDefaults(name, content) {
  const path = join(dir, name);
  await writeFile(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

test("桌面打包读取共享应用配置，隔离开发覆盖，并保留 CI 输出目录", async () => {
  const root = await mkdtemp(join(dir, "app-"));
  await writeFile(
    join(root, ".env.app"),
    [
      "APP_NAME=Demo Desktop",
      "APP_ID=dev.example.demo",
      "APP_VERSION=7.2.1",
      "APP_AUTHOR=Example",
      "APP_DESCRIPTION=Example Desktop",
      "APP_ICON=build/demo.ico",
      "APP_INSTALLER_ICON=build/setup.ico",
      "APP_DIST_DIR=release",
      "UNRELATED=value",
    ].join("\n"),
  );
  await writeFile(join(root, ".env.development.local"), "APP_NAME=Local");
  await writeFile(join(root, ".env.production.local"), "APP_VERSION=7.2.2");
  const load = (env = {}, production = false) => resolveDesktopAppConfig({ root, env, production });
  assert.equal((await load()).APP_NAME, "Local");
  const app = await load({ APP_AUTHOR: "CI" }, true);
  assert.deepEqual(app, {
    APP_NAME: "Demo Desktop",
    APP_ID: "dev.example.demo",
    APP_VERSION: "7.2.2",
    APP_AUTHOR: "CI",
    APP_DESCRIPTION: "Example Desktop",
    APP_ICON: "build/demo.ico",
    APP_INSTALLER_ICON: "build/setup.ico",
    APP_DIST_DIR: "release",
  });
  assert.equal((await load({ ZCODE_DESKTOP_DIST_DIR: "ci" })).APP_DIST_DIR, "ci");
  assert.equal((await load({ APP_VERSION: "" })).APP_VERSION, "");
  for (const [key, value] of Object.entries({
    APP_NAME: "../other",
    APP_ID: "bad id",
    APP_VERSION: "1.2",
    APP_ICON: "icon.txt",
    APP_INSTALLER_ICON: "folder/*",
    APP_DIST_DIR: ".",
  })) {
    await assert.rejects(load({ [key]: value }), new RegExp(key));
  }
});

test("企业构建隔离开发与生产文件，模式本地文件和进程变量优先", async () => {
  const root = await mkdtemp(join(dir, "desktop-"));
  const load = (env = {}) => resolveDesktopMainBuildConfig({ root, env });
  await writeFile(
    join(root, ".env.development"),
    [
      'ENTERPRISE_API_BASE_URL="http://localhost:8000/" # dev',
      "ENTERPRISE_API_TIMEOUT_MS=10000",
      "ENTERPRISE_SYNC_INTERVAL_MS=300000",
      "ENTERPRISE_SYNC_RETRY_MS=30000",
      "UNRELATED=value",
    ].join("\n"),
  );
  const production = { NODE_ENV: "production" };
  const dev = await load({ ZCODE_ENV: "production" });
  assert.deepEqual(dev.enterprise, {
    baseUrl: "http://localhost:8000",
    timeoutMs: 10000,
    pollMs: 300000,
    retryMs: 30000,
  });
  await writeFile(join(root, ".env.local"), "ENTERPRISE_API_BASE_URL=http://localhost:8001");
  assert.equal((await load()).enterprise.baseUrl, "http://localhost:8001");
  await writeFile(
    join(root, ".env.development.local"),
    "ENTERPRISE_API_BASE_URL=http://localhost:8002",
  );
  assert.equal((await load()).enterprise.baseUrl, "http://localhost:8002");
  await writeFile(
    join(root, ".env.production"),
    "ENTERPRISE_API_BASE_URL=\nENTERPRISE_SYNC_RETRY_MS=20000",
  );
  await assert.rejects(load(production), /ENTERPRISE_API_BASE_URL/);
  await writeFile(join(root, ".env"), "ENTERPRISE_API_BASE_URL=https://common.example");
  assert.equal((await load(production)).enterprise.baseUrl, "https://common.example");
  await writeFile(
    join(root, ".env.production.local"),
    "ENTERPRISE_API_BASE_URL=https://local.example",
  );
  assert.equal((await load(production)).enterprise.baseUrl, "https://local.example");
  const ci = await load({
    ...production,
    ENTERPRISE_API_BASE_URL: "https://ci.example",
    ENTERPRISE_API_TIMEOUT_MS: "5000",
  });
  assert.equal(ci.enterprise.baseUrl, "https://ci.example");
  assert.equal(ci.enterprise.timeoutMs, 5000);
  assert.equal(ci.enterprise.retryMs, 20000);
  assert.equal(ci.enterprise.pollMs, undefined);
});

test("企业配置拒绝含凭据、路径或参数的地址和无效的计时器值", async () => {
  const root = await mkdtemp(join(dir, "invalid-"));
  const load = (env) => resolveDesktopMainBuildConfig({ root, env });
  for (const baseUrl of [
    "",
    "bad",
    "file:///tmp",
    "https://user@host",
    "https://host/api",
    "https://host?q",
    "https://host/#hash",
  ]) {
    await assert.rejects(load({ ENTERPRISE_API_BASE_URL: baseUrl }), /ENTERPRISE_API_BASE_URL/);
  }
  for (const key of [
    "ENTERPRISE_API_TIMEOUT_MS",
    "ENTERPRISE_SYNC_INTERVAL_MS",
    "ENTERPRISE_SYNC_RETRY_MS",
  ]) {
    for (const value of ["0", "-1", "1.5", "100ms", "2147483648"]) {
      await assert.rejects(
        load({ ENTERPRISE_API_BASE_URL: "https://api.example", [key]: value }),
        new RegExp(key),
      );
    }
  }
});

test("没有私有默认配置也没有环境变量时三项能力都关闭", async () => {
  const config = await resolveBuildTimeConfig(
    {},
    { root: dir, defaultsPath: join(dir, "missing.json") },
  );
  assert.deepEqual(config, {
    armsRumEndpoint: "",
    telemetryReportEndpoint: "",
    autoUpdateEnabled: false,
  });
});

test("自动更新跟随桌面构建模式，本地与进程配置可显式关闭", async () => {
  const root = await mkdtemp(join(dir, "updates-"));
  const load = async (env = {}) =>
    (await resolveBuildTimeConfig(env, { root, defaultsPath: join(root, "missing.json") }))
      .autoUpdateEnabled;
  const production = { NODE_ENV: "production" };
  await writeFile(join(root, ".env.production"), "ZCODE_AUTO_UPDATE=1");
  await writeFile(join(root, ".env.development"), "ZCODE_AUTO_UPDATE=0");
  assert.equal(await load(), false);
  assert.equal(await load(production), true);
  await writeFile(join(root, ".env.local"), "ZCODE_AUTO_UPDATE=0");
  assert.equal(await load(production), true);
  await writeFile(join(root, ".env"), "ZCODE_AUTO_UPDATE=0");
  assert.equal(await load(production), false);
  await writeFile(join(root, ".env.production.local"), "ZCODE_AUTO_UPDATE=yes");
  assert.equal(await load(production), true);
  assert.equal(await load({ ...production, ZCODE_AUTO_UPDATE: "" }), false);
  assert.equal(await load({ ...production, ZCODE_AUTO_UPDATE: "0" }), false);
  assert.equal(await load({ ZCODE_AUTO_UPDATE: "TRUE" }), true);
});

test("私有默认配置只控制上报，不覆盖桌面更新开关", async () => {
  const defaultsPath = await writeDefaults("defaults.json", {
    ZCODE_ARMS_RUM_ENDPOINT: " https://rum.example.com/x ",
    ZCODE_TELEMETRY_REPORT_ENDPOINT: "https://report.example.com/event",
    ZCODE_AUTO_UPDATE: "1",
  });
  assert.deepEqual(await resolveBuildTimeConfig({}, { root: dir, defaultsPath }), {
    armsRumEndpoint: "https://rum.example.com/x",
    telemetryReportEndpoint: "https://report.example.com/event",
    autoUpdateEnabled: false,
  });
});

test("环境变量优先于私有默认配置，显式空字符串关闭单项能力", async () => {
  const defaultsPath = await writeDefaults("override.json", {
    ZCODE_ARMS_RUM_ENDPOINT: "https://rum.example.com/x",
    ZCODE_TELEMETRY_REPORT_ENDPOINT: "https://report.example.com/event",
    ZCODE_AUTO_UPDATE: "true",
  });
  const config = await resolveBuildTimeConfig(
    {
      ZCODE_ARMS_RUM_ENDPOINT: "",
      ZCODE_TELEMETRY_REPORT_ENDPOINT: "https://other.example.com/event",
      ZCODE_AUTO_UPDATE: "0",
    },
    { defaultsPath },
  );
  assert.deepEqual(config, {
    armsRumEndpoint: "",
    telemetryReportEndpoint: "https://other.example.com/event",
    autoUpdateEnabled: false,
  });
});

test("私有默认配置格式错误时直接报错，不静默关闭", async () => {
  const defaultsPath = await writeDefaults("broken.json", "[1]");
  await assert.rejects(resolveBuildTimeConfig({}, { defaultsPath }), /必须是 JSON 对象/);
});

test("define 以 JSON 字面量注入", () => {
  assert.deepEqual(
    createBuildTimeConfigDefines({
      armsRumEndpoint: "https://rum.example.com/x",
      telemetryReportEndpoint: "",
      autoUpdateEnabled: true,
    }),
    {
      __ZCODE_ARMS_RUM_ENDPOINT__: '"https://rum.example.com/x"',
      __ZCODE_TELEMETRY_REPORT_ENDPOINT__: '""',
      __ZCODE_AUTO_UPDATE_ENABLED__: "true",
    },
  );
});
