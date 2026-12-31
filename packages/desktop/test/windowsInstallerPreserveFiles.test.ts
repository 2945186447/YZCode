import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const desktopDir = resolve(import.meta.dirname, "..");

describe.skipIf(process.platform !== "win32")("Windows installer file ownership", () => {
  // 冷启动需编译原生辅助程序，多个恢复场景还会逐个编译和运行 NSIS。
  // 并行检查时实测整组超过两分钟，单次卸载仍由脚本独立限时。
  it("preserves files that are absent from the ownership manifest", () => {
    const output = execFileSync(
      process.execPath,
      [resolve(desktopDir, "scripts/test-installer-preserve-files.mjs")],
      { cwd: desktopDir, encoding: "utf-8" },
    );
    expect(output).toContain("[installer-preserve-files] passed");
  }, 240_000);
});
