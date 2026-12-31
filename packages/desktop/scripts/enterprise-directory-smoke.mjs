// 真实 HTTP、本地临时 keyring 命名空间；只测标准 MCP 握手/目录，不调用业务工具。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import { hostResponseMessageSchema } from "@zcode/shared";
import { getBuildMetadata } from "./build-metadata.mjs";
import { EnterpriseSession } from "../src/enterprise-auth/session.ts";
import { createEnterpriseStorage } from "../src/enterprise-auth/storage.ts";
import { createEnterpriseModelGateway } from "../src/enterprise-auth/modelGateway.ts";
import { createEnterpriseModelHostBridge } from "../src/enterprise-auth/hostBridge.ts";
import { createAppMcpConfigurationSource } from "../../../apps/zcode-cli/packages/bootstrap/src/app/dynamic-mcp-config.ts";
import { createMcpAdapter } from "../../../apps/zcode-cli/packages/adapters/src/mcp/index.ts";

// 推进虚拟时钟，验证长任务不会被 Host 的普通请求时限提前截断。
{
  const bridge = createEnterpriseModelHostBridge(() => {});
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const snapshot = assert.rejects(bridge.port({ operation: "snapshot" }), /bridge timeout/);
    const opening = bridge.port({
      operation: "mcp-open",
      handle: randomUUID(),
      mcpId: randomUUID(),
      generation: 1,
      headers: {},
      method: "POST",
    });
    mock.timers.tick(120_000);
    await snapshot;
    mock.timers.tick(179_999);
    assert.equal(await Promise.race([opening, Promise.resolve("pending")]), "pending");
    mock.timers.tick(1);
    await assert.rejects(opening, /bridge timeout/);
  } finally {
    bridge.dispose();
    mock.timers.reset();
  }
}

const { appVersion: desktopVersion } = getBuildMetadata();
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
  assert.equal(req.headers["x-yzcode-desktop-version"], desktopVersion);
  if (req.url.endsWith("auth/login"))
    return send({ employee, accessToken: token, tokenType: "Bearer" });
  assert.equal(req.headers.authorization, `Bearer ${token}`);
  if (mode === "expired") return fail(401, "EMPLOYEE_SESSION_INVALID");
  if (req.url.endsWith("auth/me")) return send({ employee });
  if (req.url.endsWith("config/version")) return send({ configRevision: revision });
  if (req.url.endsWith("model-credentials"))
    return send({ configRevision: revision, baseUrl: `${baseUrl}/v1`, apiKey: "fixture-key" });
  if (req.url.endsWith("bootstrap")) {
    assert.equal(req.headers["x-yzcode-bootstrap-schema"], undefined);
    const mcp = {
      id: mcpId,
      code: "FIXTURE-MCP",
      name: "测试 MCP",
      description: "目录验收",
      version: 1,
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
    });
  }
  if (req.url === `/api/desktop/mcp-services/${mcpId}/mcp`) {
    calls++;
    if (req.method === "GET") {
      res.writeHead(405).end();
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(204).end();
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
    if (input.method === "server/discover") {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: input.id,
          error: { code: -32601, message: "Method not found" },
        }),
      );
      return;
    }
    if (input.method === "notifications/initialized") {
      res.writeHead(202).end();
      return;
    }
    if (input.method === "ping" || input.method === "logging/setLevel") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id: input.id, result: {} }));
      return;
    }
    assert.ok(
      ["initialize", "tools/list"].includes(input.method),
      `Unexpected fixture MCP method: ${input.method}`,
    );
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: input.id,
        result:
          input.method === "tools/list"
            ? {
                tools: [
                  {
                    name: "fixture_finance_probe",
                    inputSchema: { type: "object", properties: {} },
                  },
                ],
              }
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
  device: { deviceName: "directory-fixture", platform: "Windows", desktopVersion },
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
  assert.deepEqual(owner.getModelSnapshot().availableMcpServiceIds, [mcpId]);
  assert.equal((await (await open()).json()).result.tools.length, 1);
  // 无 Renderer 显式 mcpServers 的聊天路径：Main 快照 -> 动态源 -> 真实 MCP 握手/目录。
  const gateway = createEnterpriseModelGateway(owner);
  // 广播和任务总线也会收到这些消息，必须识别合法请求并继续拒绝异常输入。
  const bridge = createEnterpriseModelHostBridge((message) => {
    assert.equal(hostResponseMessageSchema.safeParse(message).success, true);
    gateway.receive(message, (reply) => bridge.receive(reply));
  });
  const request = { type: "enterprise-model-request", input: { operation: "snapshot" } };
  assert.equal(hostResponseMessageSchema.safeParse(request).success, false);
  assert.equal(
    hostResponseMessageSchema.safeParse({ ...request, type: "unknown", requestId: randomUUID() })
      .success,
    false,
  );
  const adapter = createMcpAdapter({ enterpriseModelPort: bridge.port });
  let source;
  try {
    source = await createAppMcpConfigurationSource({
      options: {
        skipUserConfig: true,
        enterpriseModelPort: bridge.port,
        mcpConfigSourceRegistry: {
          acquire: async () => ({
            getSnapshot: () => ({ enabled: true, servers: {} }),
            subscribe: () => () => {},
            close() {},
          }),
        },
      },
      configResult: { sources: {} },
      runtimeFeatures: {},
      pluginOutcome: { plugins: [] },
      builtInMcpServers: {},
      cliStorageRoot: root,
      workingDirectory: root,
      logger: { warn() {}, debug() {} },
    });
    const result = await adapter.connectConfiguredServers(source.getSnapshot().servers);
    const name = `enterprise:${mcpId}:测试 MCP`;
    assert.equal(result.statuses[name]?.status, "connected");
    assert.equal(result.statuses[name]?.toolCount, 1);
    assert.equal(result.tools[0]?.toolName, "fixture_finance_probe");
  } finally {
    source?.close();
    await adapter.close();
    gateway.dispose();
    bridge.dispose();
  }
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
  assert.deepEqual(owner.getModelSnapshot().availableMcpServiceIds, []);
  assert.deepEqual(state.bootstrap.agentProfiles, []);
  await assert.rejects(() => open(), /not authorized/);
  mode = "ready";
  revision++;
  await owner.retry();
  mode = "huge";
  await assert.rejects(() => open(), /too large/);
  assert.equal((await owner.getState()).status, "offline");
  assert.deepEqual(owner.getModelSnapshot().availableMcpServiceIds, []);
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
