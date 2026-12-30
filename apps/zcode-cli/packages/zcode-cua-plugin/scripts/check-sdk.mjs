import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

await access(resolve(import.meta.dirname, "computer-use-client.mjs"));

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(resolve(root, ".zcode-plugin/plugin.json"), "utf8"));
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
assert.equal(manifest.version, pkg.version);
// Windows 启动能力依赖原生 MCP 子进程的环境，开发机上已有的环境变量不能掩盖漏配。
assert.equal(manifest.mcpServers.ocu.env?.OPEN_COMPUTER_USE_WINDOWS_ALLOW_APP_LAUNCH, "1");
