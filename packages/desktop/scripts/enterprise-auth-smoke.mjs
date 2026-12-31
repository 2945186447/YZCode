// 独立认证集成验收：真实 HTTP + OS keyring + 磁盘缓存，不访问用户的现有凭据命名空间。
// pnpm --filter @zcode/desktop exec tsx scripts/enterprise-auth-smoke.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { getBuildMetadata } from "./build-metadata.mjs";
import { EnterpriseSession } from "../src/enterprise-auth/session.ts";
import { createEnterpriseStorage } from "../src/enterprise-auth/storage.ts";

const { appVersion: desktopVersion } = getBuildMetadata();
const directory = await mkdtemp(join(tmpdir(), "yzcode-enterprise-auth-"));
const token = randomUUID();
const employee = {
  id: randomUUID(),
  username: "smoke",
  realName: "集成员工",
  status: "active",
  departmentId: null,
  departmentName: null,
  positionId: null,
  positionName: null,
};
let revision = 1;
let status = 200;
let blockBootstrap = null;
let bootstrapEntered = null;
const calls = [];
const server = createServer(async (request, response) => {
  calls.push(request.url);
  response.setHeader("content-type", "application/json");
  const send = (data) => response.end(JSON.stringify({ code: 0, msg: "ok", data }));
  if (!request.url.endsWith("auth/logout"))
    assert.equal(request.headers["x-yzcode-desktop-version"], desktopVersion);
  if (status !== 200) {
    response.statusCode = status;
    response.end(
      status === 401
        ? "unauthorized"
        : JSON.stringify({ code: status, msg: "unavailable", data: null }),
    );
    return;
  }
  if (request.url === "/api/desktop/auth/login") {
    let body = "";
    for await (const chunk of request) body += chunk;
    const value = JSON.parse(body);
    assert.ok(value.deviceName && value.platform && value.desktopVersion, "login device metadata");
    send({ tokenType: "Bearer", accessToken: token, employee });
    return;
  }
  if (request.headers.authorization !== `Bearer ${token}`) {
    response.writeHead(401).end("unauthorized");
    return;
  }
  if (request.url === "/api/desktop/auth/me") return send({ employee });
  if (request.url === "/api/desktop/config/version") return send({ configRevision: revision });
  if (request.url === "/api/desktop/auth/logout") return send(null);
  if (request.url === "/api/desktop/bootstrap") {
    bootstrapEntered?.();
    if (blockBootstrap) await blockBootstrap;
    assert.equal(request.headers["x-yzcode-bootstrap-schema"], undefined);
    return send({
      employee,
      configRevision: revision,
      mcpServices: [],
      agentProfiles: [],
      modelCapabilities: [],
      featureFlags: { smoke: true },
    });
  }
  response.writeHead(404).end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const storage = createEnterpriseStorage(baseUrl, directory);
const owners = [];
const owner = () => {
  const value = new EnterpriseSession({
    baseUrl,
    storage,
    device: {
      deviceName: "integration-smoke",
      platform: "Windows",
      desktopVersion,
    },
  });
  owners.push(value);
  return value;
};
let passed = false;
try {
  const first = owner();
  assert.equal((await first.getState()).status, "signed-out");
  assert.equal(
    (await first.login({ username: "smoke", password: "fixture-only" })).status,
    "ready",
  );
  assert.ok((await storage.readSession())?.token === token, "token persisted in OS keyring");
  const files = await readdir(directory);
  for (const file of files) {
    const text = await readFile(join(directory, file), "utf8");
    assert.ok(!text.includes(token), "token absent from ordinary files");
  }
  const bootstrapCount = calls.filter((path) => path === "/api/desktop/bootstrap").length;
  await first.retry();
  assert.equal(calls.filter((path) => path === "/api/desktop/bootstrap").length, bootstrapCount);
  revision = 2;
  assert.equal((await first.retry()).bootstrap.configRevision, 2);
  first.dispose();
  status = 500;
  const cold = owner();
  const offline = await cold.getState();
  assert.equal(offline.status, "offline");
  assert.equal(offline.bootstrap.configRevision, 2);
  assert.ok((await storage.readSession()) !== null, "500 preserves token");
  assert.ok((await storage.readCache("another-employee")) === null, "cache employee isolation");
  status = 401;
  assert.equal((await cold.retry()).status, "signed-out");
  assert.ok((await storage.readSession()) === null, "HTML 401 clears OS token");
  assert.ok((await storage.readCache(employee.id)) === null, "401 clears employee cache");
  status = 200;
  assert.equal((await cold.login({ username: "smoke", password: "fixture-only" })).status, "ready");
  status = 500;
  assert.equal((await cold.logout()).status, "signed-out");
  assert.ok((await storage.readSession()) === null, "logout offline clears OS token");
  status = 200;
  let releaseBootstrap;
  const entered = new Promise((resolve) => {
    bootstrapEntered = resolve;
  });
  blockBootstrap = new Promise((resolve) => {
    releaseBootstrap = resolve;
  });
  const login = cold.login({ username: "smoke", password: "fixture-only" });
  await entered;
  const logout = cold.logout();
  releaseBootstrap();
  await login;
  assert.equal((await logout).status, "signed-out");
  assert.ok((await storage.readSession()) === null, "late login cannot resurrect after logout");
  passed = true;
} finally {
  for (const value of owners) value.dispose();
  await storage.clearSession();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  // 只清理本脚本创建的绝对临时目录。
  await rm(directory, { recursive: true, force: true });
}
if (passed)
  process.stdout.write(
    "PASS: HTTP login/me/bootstrap/version, OS keyring, token-free cache, offline/401/logout, employee isolation, stale-result cancellation\n",
  );
