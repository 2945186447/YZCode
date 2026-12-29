import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 所有产品模块在环境隔离完成后才导入，绝不读真实用户目录。
const home = await mkdtemp(join(tmpdir(), "yzcode-new-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.APPDATA = join(home, "AppData", "Roaming");
process.env.LOCALAPPDATA = join(home, "AppData", "Local");
delete process.env.ZCODE_DATA_BASE_DIR;
delete process.env.ZCODE_CREDENTIALS_FILE;
delete process.env.ZCODE_STORAGE_DIR;
delete process.env.ZCODE_CONFIG_DIR;
const sentinel = '{"synthetic":"old-data-must-remain-unread","dataBaseDir":"old-custom-root","mcp":{"common":{"servers":{"old":{"command":"never-run"}}}}}';
const oldFiles = [join(home, ".zcode", "v2", "setting.json"), join(home, ".zcode", "cli", "config.json"), join(process.env.APPDATA, "ai.z.zcode", "store.json"), join(process.env.APPDATA, "ZCode", "Local Storage", "leveldb", "old.log")];
for (const file of oldFiles) { await mkdir(join(file, ".."), {recursive:true}); await writeFile(file,sentinel); }
const services = await import("../../packages/services/src/paths.js");
const {resolveStorageRoots} = await import("../../packages/services/src/storage/adapters/rootsResolver.js");
const {resolveBootstrapSettingsFile,applyEarlyDataBaseDirBootstrap} = await import("../../packages/desktop/src/main/desktopDataBaseDirBootstrap.js");
const {resolveApplicationLocaleBootstrapSettingsFile,readBootstrapApplicationLocale} = await import("../../packages/desktop/src/main/desktopApplicationLocaleBootstrap.js");
const {resolveChromiumHardwareAccelerationSettingsFile} = await import("../../packages/desktop/src/main/desktopChromiumHardwareAccelerationBootstrap.js");
const {migrateLegacyCommonMcp} = await import("../../packages/desktop/src/main/mcpUserDirectory/legacy.js");
const {loadFileConfig} = await import("../../apps/zcode-cli/packages/adapters/src/config/file-config.adapter.js");
const {getDefaultServerDataRoot,resolveServerLayout} = await import("../../packages/zcode-server-cli/src/runtime/paths.js");

assert.equal(services.getZCodeDataRootDir(),join(home,".yzcode"));
assert.equal(services.getAppConfigDir(),join(home,".yzcode","v2"));
assert.equal(services.getCredentialsFilePath(),join(home,".yzcode","v2","credentials.json"));
assert.equal(services.getAgentUserInstructionsFilePath(),join(home,".yzcode","AGENTS.md"));
assert.equal(applyEarlyDataBaseDirBootstrap(),null);
for (const settings of [resolveBootstrapSettingsFile(),resolveApplicationLocaleBootstrapSettingsFile(),resolveChromiumHardwareAccelerationSettingsFile()]) assert.equal(settings,join(home,".yzcode","v2","setting.json"));
assert.equal(readBootstrapApplicationLocale(),undefined);
assert.equal(loadFileConfig().loaded,false);
assert.equal(loadFileConfig().path,join(home,".yzcode","cli","config.json"));
assert.equal(getDefaultServerDataRoot(),join(home,".yzcode","server"));
assert.equal(resolveServerLayout().sharedCredentialsFile,services.getCredentialsFilePath());
assert.deepEqual(resolveStorageRoots({homeDir:home,dataBaseDir:home}).map(r=>r.path),[join(home,".yzcode")]);
assert.equal((await migrateLegacyCommonMcp()).totalCount,0);
assert.equal((await migrateLegacyCommonMcp({legacyStorageDir:oldFiles[2]})).totalCount,0);
for (const file of oldFiles) assert.equal(await readFile(file,"utf8"),sentinel);
assert.equal((await readdir(home)).includes(".yzcode"),false);
process.stdout.write("PASS: isolated Main settings, services/Host, Agent instructions, CLI, Server and storage roots use .yzcode; legacy MCP ignored, old files unchanged, no eager creation or fallback.\n");
