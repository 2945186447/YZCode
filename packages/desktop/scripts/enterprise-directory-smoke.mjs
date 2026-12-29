// 真实 HTTP、本地临时 keyring 命名空间；只测标准 MCP 握手/目录，不调用业务工具。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { EnterpriseSession } from "../src/enterprise-auth/session.ts";
import { createEnterpriseStorage } from "../src/enterprise-auth/storage.ts";

const root = await mkdtemp(join(tmpdir(), "yzcode-directory-v3-"));
const token = randomUUID(),
  mcpId = randomUUID(),
  agentId = randomUUID();
const employee = { id: randomUUID(), username: "fixture", realName: "测试员工" };
const fullEmployee = {
  ...employee,
  status: "active",
  departmentId: null,
  departmentName: null,
  positionId: null,
  positionName: null,
};
let revision = 1,
  mode = "ready",
  calls = 0,
  baseUrl;
const agent = {
  id: agentId,
  code: "FIXTURE-AGENT",
  name: "测试智能体",
  runtimeName: "fixture-agent",
  description: "目录验收",
  executionType: "desktop-profile",
  systemPrompt: "fixture",
  modelPolicy: { mode: "inherit" },
  toolPolicy: { mode: "none" },
  mcpPolicy: {
    mode: "references",
    references: [{ mcpServiceId: mcpId, toolAccess: { mode: "all" } }],
  },
  permissionPolicy: "inherit",
  injectAgentsMd: false,
  maxTurns: null,
  background: false,
  color: "blue",
  version: 1,
  sortOrder: 0,
  enabled: true,
  updatedAt: "2026-12-29T00:00:00.000Z",
};
const server = createServer(async (req, res) => {
  const send = (data) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ code: 0, msg: "ok", data }));
  };
  const fail = (status, errorCode) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ code: status, msg: "fixture", data: { errorCode } }));
  };
  assert.equal(req.headers["x-yzcode-desktop-version"], "4.3.0");
  if (req.url.endsWith("auth/login"))
    return send({ employee, accessToken: token, tokenType: "Bearer" });
  assert.equal(req.headers.authorization, `Bearer ${token}`);
  if (mode === "expired") return fail(401, "EMPLOYEE_SESSION_INVALID");
  if (req.url.endsWith("auth/me")) return send({ employee });
  if (req.url.endsWith("config/version")) return send({ configRevision: revision });
  if (req.url.endsWith("bootstrap")) {
    assert.equal(req.headers["x-yzcode-bootstrap-schema"], undefined);
    const mcp = {
      id: mcpId,
      code: "FIXTURE-MCP",
      name: "测试 MCP",
      description: "目录验收",
      version: 1,
      sortOrder: 0,
      enabled: true,
      updatedAt: "2026-12-29T00:00:00.000Z",
      connectionType: "http",
      executionLocation: "backend",
      gatewayUrl: `${mode === "bad-url" ? "http://127.0.0.1:9" : baseUrl}/api/desktop/mcp-services/${mcpId}/mcp`,
      clientOptions: { connectTimeoutMs: 10000 },
    };
    return send({
      configRevision: revision,
      employee: fullEmployee,
      modelCapabilities: [],
      mcpServices: mode === "empty" ? [] : [mcp],
      agentProfiles: mode === "empty" ? [] : [agent],
      featureFlags: {},
      desktopUpdate: { latestVersion: null },
    });
  }
  if (req.url === `/api/desktop/mcp-services/${mcpId}/mcp`) {
    calls++;
    if (req.method === "GET") {
      res.writeHead(405).end();
      return;
    }
    if (mode === "huge") {
      res.setHeader("content-type", "application/json");
      res.end("x".repeat(10 * 1024 * 1024 + 1));
      return;
    }
    let body = "";
    for await (const part of req) body += part;
    const input = JSON.parse(body);
    assert.ok(["initialize", "tools/list"].includes(input.method));
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: input.id,
        result:
          input.method === "tools/list"
            ? { tools: [] }
            : {
                protocolVersion: "2025-11-25",
                serverInfo: { name: "fixture", version: "1" },
                capabilities: { tools: {} },
              },
      }),
    );
    return;
  }
  res.writeHead(404).end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
baseUrl = `http://127.0.0.1:${server.address().port}`;
const storage = createEnterpriseStorage(baseUrl, root);
const owner = new EnterpriseSession({
  baseUrl,
  storage,
  device: { deviceName: "directory-fixture", platform: "Windows", desktopVersion: "4.3.0" },
});
const open = (
  method = "POST",
  body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
) =>
  owner.openMcpRequest({
    clientId: "fixture-host",
    mcpId,
    generation: owner.getModelSnapshot().state.generation,
    method,
    body: method === "POST" ? body : undefined,
    headers: { Authorization: "Bearer untrusted-host-value", "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15000),
  });
try {
  let state = await owner.login({ username: "fixture", password: "fixture-only" });
  assert.equal(state.status, "ready");
  assert.equal(state.bootstrap.agentProfiles[0].id, agentId);
  assert.equal(state.bootstrap.mcpServices[0].id, mcpId);
  assert.equal(state.models.status, "empty-catalog");
  assert.equal((await (await open()).json()).result.tools.length, 0);
  assert.equal((await open("GET")).status, 405);
  assert.equal((await owner.getState()).status, "ready");
  const before = calls;
  await assert.rejects(() => open("POST", "x".repeat(10 * 1024 * 1024 + 1)), /too large/);
  assert.equal(calls, before);
  mode = "bad-url";
  revision++;
  await owner.retry();
  await assert.rejects(() => open(), /gateway URL is invalid/);
  assert.equal(calls, before);
  mode = "empty";
  revision++;
  state = await owner.retry();
  assert.deepEqual(state.bootstrap.mcpServices, []);
  assert.deepEqual(state.bootstrap.agentProfiles, []);
  await assert.rejects(() => open(), /not authorized/);
  mode = "ready";
  revision++;
  await owner.retry();
  mode = "huge";
  await assert.rejects(() => open(), /too large/);
  assert.equal((await owner.getState()).status, "offline");
  assert.equal((await owner.getState()).bootstrap.mcpServices.length, 1);
  mode = "ready";
  await owner.retry();
  mode = "expired";
  state = await owner.retry();
  assert.equal(state.status, "signed-out");
  assert.equal(await storage.readSession(), null);
  console.log(
    "PASS: current bootstrap contract, separate empty directories, summary identity, Main-only MCP auth, GET405, published gateway URL, payload limits, offline display, 401 revocation.",
  );
} finally {
  owner.dispose();
  await storage.clearSession();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
