import { mkdirSync, writeFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dirname, "..");
const readyMarkerNames = {
  main: ".main-build-ready",
  host: ".host-build-ready",
  preload: ".preload-build-ready",
  // scheduler 已成为独立 tsup target，onSuccess 会调用同一 marker 脚本。
  // 旧白名单缺少该 target，导致 production build 在 bundle 成功后仍以 unknown target 失败。
  scheduler: ".scheduler-build-ready",
  // 扩展进程（docs/plugins/extension-host.md §12.1）：独立 tsup target，dev.mjs 等待它就绪。
  "extension-host": ".extension-host-build-ready",
};

export async function resetDevReadyMarkers(desktopRoot = root) {
  // 开发重启保留已有入口，仅撤销本轮就绪状态；dev.mjs 等待各目标重新构建后放行。
  await Promise.all(
    Object.values(readyMarkerNames).map(async (name) => {
      await unlink(resolve(desktopRoot, "out", name)).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (target === "--reset") {
    await resetDevReadyMarkers();
  } else {
    if (!Object.hasOwn(readyMarkerNames, target)) {
      throw new Error(`unknown ready marker target: ${target ?? "<empty>"}`);
    }
    const readyMarkerPath = resolve(root, "out", readyMarkerNames[target]);
    mkdirSync(dirname(readyMarkerPath), { recursive: true });
    // 每个目标成功后各自写 marker；dev.mjs 等待所有目标，不能由任一子构建提前放行。
    writeFileSync(readyMarkerPath, `${new Date().toISOString()}\n`, "utf8");
  }
}
