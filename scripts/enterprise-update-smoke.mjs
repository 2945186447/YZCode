// Windows 跨仓联调。仅连接本次启动的 loopback 演示源，使用独立的用户目录及缓存。
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { getBuildMetadata } from "../packages/desktop/scripts/build-metadata.mjs";
import { resolveDesktopAppConfig } from "./build-time-config.mjs";

const desktop = resolve(import.meta.dirname, "../packages/desktop");
const backend = resolve(process.argv[2] ?? resolve(import.meta.dirname, "../../enterprise-server"));
const require = createRequire(resolve(desktop, "package.json"));
const app = await resolveDesktopAppConfig({ production: false });
const { appVersion } = getBuildMetadata(app.APP_VERSION);
const nextVersion = require("semver").inc(appVersion, "patch");
assert.ok(nextVersion);
const cache = resolve(desktop, ".e2e-artifacts");
await mkdir(cache, { recursive: true });
const dir = await mkdtemp(resolve(cache, "enterprise-update-"));
const entry = resolve(dir, "main.cjs");
await build({
  stdin: {
    resolveDir: desktop,
    sourcefile: "enterprise-update-fixture.mjs",
    contents: `
 import {app} from "electron";
 import pkg from "electron-updater";
 import {join,basename} from "node:path";
 import {writeFileSync} from "node:fs";
 import {initAutoUpdater,getAutoUpdaterState} from "./src/main/autoUpdater.ts";
 import {resolveDesktopForceUpdateRequirement} from "./src/main/forceUpdateGuard.ts";
 const root=process.env.UPDATE_ROOT, origin=process.env.UPDATE_ORIGIN;
 app.setPath("userData",root);
 const packaged=process.env.TRIAL_PACKAGED==="1";
 if(packaged) Object.defineProperty(app,"isPackaged",{value:true});
 const updater=pkg.autoUpdater;
 if(packaged) Object.defineProperty(updater,"currentVersion",{value:require("semver").parse(__ZCODE_VERSION__)});
 const config=join(root,"dev-app-update.yml");
 writeFileSync(config,"provider: generic\\nurl: "+origin+"\\nupdaterCacheDirName: "+basename(root)+"\\n");
 updater.updateConfigPath=config;
 (async()=>{
 await app.whenReady();
 const requirement=await resolveDesktopForceUpdateRequirement({endpointOrigin:origin,logger:console});
 const settings={autoDownloadAndInstallUpdates:true};
 const complete=(result)=>{
  writeFileSync(join(root,"result.json"),JSON.stringify({result,local:updater.currentVersion.version,minimum:requirement?.minimalVersion,state:getAutoUpdaterState().kind}));
  app.exit(0);
 };
 updater.once("error",error=>{
   if(error.code!=="ERR_CHECKSUM_MISMATCH") return complete(error.message);
   updater.once("update-available",()=>setImmediate(()=>complete(error.code)));
 });
 updater.once("update-not-available",()=>setImmediate(()=>complete(process.env.TRIAL_WITHDRAW?"withdrawn":"current")));
 // 上游 downloaded 先于缓存写入；等 Main 确认成功并持久化版本说明才读取状态。
 await initAutoUpdater({enterpriseOrigin:origin,
   updateFeedSource:packaged?{url:"http://127.0.0.1:1/untrusted"}:undefined,
   settingService:{get:async()=>settings,update:async patch=>{
     Object.assign(settings,patch);
     if(patch.pendingPostUpdateReleaseNotes && !process.env.TRIAL_WITHDRAW) complete("downloaded");
   }}});
 })().catch(e=>{console.error(e);app.exit(1)});
 `,
  },
  outfile: entry,
  platform: "node",
  bundle: true,
  format: "cjs",
  external: ["electron", "electron-updater", "semver"],
  define: {
    __ZCODE_DESKTOP_APP__: JSON.stringify({ productName: "YZCode" }),
    __ZCODE_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    {
      name: "fixture-log",
      setup(api) {
        api.onResolve({ filter: /^\.\/logger\.js$/ }, (args) =>
          args.importer.endsWith("autoUpdater.ts")
            ? { namespace: "fixture", path: "logger" }
            : undefined,
        );
        api.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const logger=console;",
        }));
      },
    },
  ],
});
for (const [flags, expected, packaged = false] of [
  [["--mandatory"], "downloaded", true],
  [[], "current"],
  [["--mandatory"], "downloaded"],
  [["--corrupt"], "ERR_CHECKSUM_MISMATCH"],
  [["--withdraw-after-download"], "withdrawn"],
]) {
  const service = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/desktop-update-demo.mjs",
      "--port",
      "0",
      "--version",
      expected === "current" ? appVersion : nextVersion,
      ...flags,
    ],
    { cwd: backend, stdio: ["ignore", "pipe", "inherit"], windowsHide: true },
  );
  try {
    const lines = createInterface({ input: service.stdout });
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(20000) }),
      once(service, "exit").then(() => {
        throw Error("Demo exited before ready");
      }),
    ]);
    const origin = line.match(/http:\/\/127\.0\.0\.1:\d+$/)?.[0];
    assert.ok(origin);
    const root = await mkdtemp(
      resolve(dir, "profile-" + dir.split("enterprise-update-").at(-1) + "-"),
    );
    const env = {
      ...process.env,
      UPDATE_ROOT: root,
      UPDATE_ORIGIN: origin,
      TRIAL_PACKAGED: packaged ? "1" : "0",
      ZCODE_AUTO_UPDATE_DEV: "1",
      LOCALAPPDATA: root,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ZCODE_AUTO_UPDATE_DEV_VERSION;
    if (expected === "withdrawn") env.TRIAL_WITHDRAW = "1";
    await promisify(execFile)(require("electron"), [entry], {
      env,
      timeout: 30000,
      windowsHide: true,
    });
    const observed = JSON.parse(await readFile(resolve(root, "result.json"), "utf8"));
    console.log({ packaged, ...observed });
    assert.equal(observed.local, appVersion);
    assert.equal(observed.result, expected);
    assert.equal(observed.minimum, flags.includes("--mandatory") ? nextVersion : undefined);
    if (expected === "downloaded") assert.equal(observed.state, "update-downloaded");
    if (expected === "ERR_CHECKSUM_MISMATCH") assert.equal(observed.state, "update-available");
    if (expected === "current" || expected === "withdrawn") assert.equal(observed.state, "idle");
  } finally {
    service.kill();
  }
}
