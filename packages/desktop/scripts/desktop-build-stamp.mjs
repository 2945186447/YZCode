import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  resolveBuildTimeConfig,
  resolveDesktopAppConfig,
  resolveDesktopMainBuildConfig,
} from "../../../scripts/build-time-config.mjs";
import { getBuildMetadata } from "./build-metadata.mjs";

const stampPath = (cwd) => resolve(cwd, "out/metadata/desktop-config.sha256");

// 仅存摘要。输出目录由每个打包任务独立决定，不属于编译输入。
export async function desktopConfigDigest(cwd, env = process.env) {
  // 打包进程不一定设置 NODE_ENV。必须与正式编译使用同一更新开关，防止复用旧包。
  const productionEnv = { ...env, NODE_ENV: "production" };
  const [app, { enterprise }, { autoUpdateEnabled }] = await Promise.all([
    resolveDesktopAppConfig({ env: productionEnv }),
    resolveDesktopMainBuildConfig({ env: productionEnv }),
    resolveBuildTimeConfig(productionEnv),
  ]);
  const version = getBuildMetadata(app.APP_VERSION).appVersion;
  const hash = createHash("sha256").update(
    JSON.stringify({
      ...app,
      APP_VERSION: version,
      APP_DIST_DIR: undefined,
      enterprise,
      autoUpdateEnabled,
    }),
  );
  hash.update(await readFile(resolve(cwd, app.APP_ICON)));
  return hash.digest("hex");
}

// dev 启动会覆盖 out，不能只比较 env 而忽略已被替换的入口文件。
async function outputDigest(cwd, digest) {
  const hash = createHash("sha256").update(digest);
  for (const entry of ["main/index.js", "renderer/index.html"]) {
    hash.update(await readFile(resolve(cwd, "out", entry)));
  }
  return hash.digest("hex");
}

export async function beginDesktopBuild(cwd) {
  await rm(stampPath(cwd), { force: true });
  return desktopConfigDigest(cwd);
}

export async function recordDesktopBuild(cwd, digest) {
  const stamp = await outputDigest(cwd, digest);
  await mkdir(resolve(cwd, "out/metadata"), { recursive: true });
  await writeFile(stampPath(cwd), stamp);
}

export async function verifyDesktopBuild(cwd, env = process.env) {
  const digest = await desktopConfigDigest(cwd, env);
  try {
    const stamp = await readFile(stampPath(cwd), "utf8");
    if (stamp === (await outputDigest(cwd, digest))) return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  throw new Error("桌面构建缺失或与当前配置不一致，请去掉 --skip-build 后重新构建。");
}
