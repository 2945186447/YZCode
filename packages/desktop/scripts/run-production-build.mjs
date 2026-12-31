import { mkdir, open, readFile, rm } from "node:fs/promises";
import process from "node:process";
import { beginDesktopBuild, recordDesktopBuild } from "./desktop-build-stamp.mjs";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveSpawnRuntimeOptions } from "../../../scripts/spawn-command.mjs";

export function resolveDesktopBuildCwd() {
  // tsup / vite 配置里的入口路径都是相对 desktop 包根目录声明的。
  // 之前默认 cwd 落在 scripts 子目录，Windows CI 上会把 src/main/index.ts 解析成 scripts/src/... 直接报找不到入口。
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

export function resolveDesktopProductionCleanPaths(cwd) {
  return [
    resolve(cwd, "out/main"),
    resolve(cwd, "out/host"),
    resolve(cwd, "out/preinstalled-tools"),
    resolve(cwd, "out/preload"),
    resolve(cwd, "out/renderer"),
    resolve(cwd, "out/plugin-sandbox"),
    resolve(cwd, "out/extension-host"),
    resolve(cwd, "out/.main-build-ready"),
    resolve(cwd, "out/.host-build-ready"),
    resolve(cwd, "out/.preload-build-ready"),
    resolve(cwd, "out/.extension-host-build-ready"),
  ];
}

export async function cleanDesktopProductionOutput({ cwd }) {
  if (process.env.ZCODE_E2E_KEEP_BUILD_CACHE === "1") {
    console.log("[build] ZCODE_E2E_KEEP_BUILD_CACHE=1, skipping clean");
    return;
  }
  // 生产构建之前如果已有开发态/旧生产态 out，tsup 不会主动删除过期 chunk。
  // 这些旧文件会继续被 electron-builder 的 out/**/* 打进 app.asar，重新暴露未压缩 JS 和 sourcemap 尾注。
  await Promise.all(
    resolveDesktopProductionCleanPaths(cwd).map((targetPath) =>
      rm(targetPath, { force: true, recursive: true }),
    ),
  );
}

export function createDesktopProductionBuildPlan({ cwd, baseEnv = process.env }) {
  const env = {
    ...baseEnv,
    NODE_ENV: "production",
  };

  return [
    {
      label: "desktop production bundles",
      parallel: [
        {
          label: "tsup",
          command: "pnpm",
          args: ["exec", "tsup"],
          cwd,
          env,
        },
        {
          label: "vite",
          command: "pnpm",
          args: ["exec", "vite", "build"],
          cwd,
          env,
        },
      ],
    },
  ];
}

export async function runDesktopBuildCommand(step) {
  const label = step.label ?? "command";
  const logPath = resolve(step.cwd, "out/metadata/build-logs", `${label}.log`);
  await mkdir(dirname(logPath), { recursive: true });
  const log = await open(logPath, "w");
  const startedAt = Date.now();
  const elapsed = () => Math.round((Date.now() - startedAt) / 1000);
  console.log(`[build] ${label} started; log: ${logPath}`);
  const timer = setInterval(() => console.log(`[build] ${label} running (${elapsed()}s)`), 15_000);
  timer.unref();
  try {
    // Windows ConPTY 下并行继承 stdout 曾停在半行 ANSI 输出，两个编译器均不再推进。
    // 直接写普通文件，编译不再依赖终端消费日志；父进程只输出低频状态。
    const result = await new Promise((resolveRun, rejectRun) => {
      const child = spawn(step.command, step.args, {
        cwd: step.cwd,
        env: { ...step.env, FORCE_COLOR: "0" },
        stdio: ["ignore", log.fd, log.fd],
        ...resolveSpawnRuntimeOptions(step.command),
      });
      child.once("error", rejectRun);
      child.once("close", (code, signal) => resolveRun({ code, signal }));
    });
    if (result.code !== 0) {
      const reason = result.signal ? `signal ${result.signal}` : `code ${result.code}`;
      const tail = (await readFile(logPath, "utf8")).slice(-16_000);
      throw new Error(`${label} failed with ${reason}; log: ${logPath}\n${tail}`);
    }
    console.log(`[build] ${label} completed (${elapsed()}s)`);
  } finally {
    clearInterval(timer);
    await log.close();
  }
}

export async function runDesktopProductionBuild({ cwd = resolveDesktopBuildCwd() } = {}) {
  const digest = await beginDesktopBuild(cwd);
  await cleanDesktopProductionOutput({ cwd });
  for (const step of createDesktopProductionBuildPlan({ cwd })) {
    if (step.parallel) {
      // 之前串行跑 tsup 和 vite，但两者分别写 main/preload/host 与 renderer 目录。
      // 这里并行执行平台无关构建，缩短 CI 关键路径，同时保持各自 cwd/env 一致以兼容 macOS/Windows/Linux runner。
      const results = await Promise.allSettled(step.parallel.map(runDesktopBuildCommand));
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      continue;
    }

    await runDesktopBuildCommand(step);
  }
  await recordDesktopBuild(cwd, digest);
}

const isEntrypoint = process.argv[1] === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  await runDesktopProductionBuild();
}
