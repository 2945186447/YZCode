// 隔离集成验收：真实 HTTP 流、版本 Header、独立 OS keyring；不访问员工账户。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { EnterpriseSession } from "../src/enterprise-auth/session.ts";
import { createEnterpriseStorage } from "../src/enterprise-auth/storage.ts";

const directory = await mkdtemp(join(tmpdir(), "yzcode-model-v2-"));
const employee = {
  id: randomUUID(),
  username: "fixture",
  realName: "验收账号",
  status: "active",
  departmentId: null,
  departmentName: null,
  positionId: null,
  positionName: null,
};
const token = randomUUID();
const key = randomUUID();
const modelId = randomUUID();
const config = {
  enabled: true,
  properties: {
    requiresMfjsToolSchema: false,
    contextWindow: 64000,
    inputFormat: {
      supportsText: true,
      supportsImage: false,
      supportsVideo: false,
      supportsAudio: false,
      supportsPdf: false,
    },
    outputFormat: { supportsText: true },
    supportsToolCall: true,
    supportsJsonSchemaOutput: false,
    supportsNativeWebSearch: false,
    supportsMidConversationSystem: true,
  },
  optionSpecs: {
    reasoningLevel: { values: ["disabled"], map: "{}" },
    maxOutputTokens: { max: 4096, map: "{}" },
  },
};
let mode = "ready",
  revision = 1,
  modelCalls = 0,
  credentialCalls = 0,
  mismatch = 0,
  model401 = 0;
let baseUrl;
const server = createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  const send = (data) => res.end(JSON.stringify({ code: 0, msg: "ok", data }));
  const failure = (status, errorCode) => {
    res.statusCode = status;
    res.end(
      JSON.stringify({
        code: status,
        msg: "fixture",
        data: { errorCode },
      }),
    );
  };
  if (req.url.startsWith("/v1/")) {
    modelCalls++;
    assert.equal(req.headers.authorization, `Bearer ${key}`);
    let body = "";
    for await (const part of req) body += part;
    assert.equal(JSON.parse(body).model, "fixture-model");
    if (model401-- > 0) return failure(401, "MODEL_KEY_REJECTED");
    res.setHeader("content-type", "text/event-stream");
    res.write("data: ");
    setTimeout(() => res.end("中文\n\n"), 5);
    return;
  }
  if (req.url.endsWith("logout")) return send(null);
  assert.equal(req.headers["x-yzcode-desktop-version"], "4.3.0");
  if (mode === "expired") return failure(401, "EMPLOYEE_SESSION_INVALID");
  if (req.url.endsWith("auth/login"))
    return send({ tokenType: "Bearer", accessToken: token, employee });
  assert.equal(req.headers.authorization, `Bearer ${token}`);
  if (req.url.endsWith("auth/me")) return send({ employee });
  if (req.url.endsWith("config/version")) return send({ configRevision: revision });
  if (req.url.endsWith("bootstrap")) {
    assert.equal(req.headers["x-yzcode-bootstrap-schema"], undefined);
    return send({
      employee,
      configRevision: revision,
      modelCapabilities:
        mode === "empty"
          ? []
          : [
              {
                id: modelId,
                provider: "fixture",
                model: "fixture-model",
                displayName: "验收模型",
                apiTypes: ["openai-responses", "openai-chat-completions"],
                sortOrder: 0,
                modelConfig: config,
                updatedAt: new Date().toISOString(),
              },
            ],
      mcpServices: [
        {
          id: randomUUID(),
          code: "fixture",
          name: "stdio directory",
          description: "directory only",
          version: 1,
          sortOrder: 0,
          enabled: true,
          updatedAt: new Date().toISOString(),
          connectionType: "stdio",
          executionLocation: "desktop",
          executionConfigRevision: 1,
          platformTargets: [{ platform: "win32", arch: "x64" }],
        },
      ],
      agentProfiles: [],
      featureFlags: {},
      desktopUpdate: { latestVersion: null },
    });
  }
  if (req.url.endsWith("model-credentials")) {
    credentialCalls++;
    if (mode === "unassigned") return failure(404, "MODEL_KEY_NOT_ASSIGNED");
    if (mode === "pending") return failure(503, "MODEL_KEY_SYNC_PENDING");
    return send({
      configRevision: mismatch-- > 0 ? revision + 1 : revision,
      baseUrl: `${baseUrl}/v1`,
      apiKey: key,
    });
  }
  res.writeHead(404).end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
baseUrl = `http://127.0.0.1:${server.address().port}`;
const storage = createEnterpriseStorage(baseUrl, directory);
const owner = new EnterpriseSession({
  baseUrl,
  storage,
  device: { deviceName: "model-smoke", platform: "Windows", desktopVersion: "4.3.0" },
});
const login = () => owner.login({ username: "fixture", password: "fixture-only" });
const open = () =>
  owner.openModelRequest({
    modelId,
    apiType: "openai-responses",
    generation: owner.getModelSnapshot().state.generation,
    body: JSON.stringify({ model: "fixture-model", stream: true }),
    signal: new AbortController().signal,
  });
try {
  let state = await login();
  assert.equal(state.status, "ready");
  assert.equal(state.models.status, "ready");
  assert.equal(state.bootstrap.mcpServices[0].connectionType, "stdio");
  assert.ok(!JSON.stringify(state).includes(key));
  assert.ok(!JSON.stringify(owner.getModelSnapshot()).includes(key));
  assert.equal(await (await open()).text(), "data: 中文\n\n");
  model401 = 1;
  let before = modelCalls;
  await (await open()).text();
  assert.equal(modelCalls - before, 2);
  mode = "unassigned";
  revision++;
  state = await owner.retry();
  assert.equal(state.status, "ready");
  assert.equal(state.models.status, "not-configured");
  await assert.rejects(open);
  mode = "pending";
  state = await owner.retry();
  assert.equal(state.status, "ready");
  assert.equal(state.models.status, "syncing");
  mode = "ready";
  before = credentialCalls;
  mismatch = 2;
  state = await owner.retry();
  assert.equal(state.models.status, "ready");
  assert.equal(credentialCalls - before, 3);
  mismatch = 9;
  revision++;
  state = await owner.retry();
  assert.equal(state.models.status, "syncing");
  mismatch = 0;
  mode = "empty";
  revision++;
  state = await owner.retry();
  assert.equal(state.status, "ready");
  assert.equal(state.models.status, "empty-catalog");
  mode = "ready";
  await owner.retry();
  const stale = owner.getModelSnapshot().state.generation;
  await owner.logout();
  await assert.rejects(() =>
    owner.openModelRequest({
      modelId,
      apiType: "openai-responses",
      generation: stale,
      body: "{}",
      signal: new AbortController().signal,
    }),
  );
  await login();
  mode = "expired";
  state = await owner.retry();
  assert.equal(state.status, "signed-out");
  for (const file of await readdir(directory)) {
    const content = await readFile(join(directory, file), "utf8");
    assert.ok(!content.includes(key) && !content.includes(token));
  }
  console.log(
    "Enterprise model integration passed: current bootstrap contract, MCP directory, key isolation, SSE, 401 retry, credential revision checks, empty catalog, logout/expiry.",
  );
} finally {
  owner.dispose();
  await storage.clearSession();
  await storage.clearModelCredential(employee.id);
  server.closeAllConnections();
  server.close();
  await rm(directory, { recursive: true, force: true });
}
