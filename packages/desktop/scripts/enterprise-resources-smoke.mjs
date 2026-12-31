// 隔离运行场景：只使用脚本生成的凭据与 MCP 进程，不访问真实企业账户。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import yazl from "yazl";
import { buffer } from "node:stream/consumers";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { startEnterpriseStdio } from "../src/enterprise-auth/stdioMcp.ts";
import { getBuildMetadata } from "./build-metadata.mjs";
import { EnterpriseSession } from "../src/enterprise-auth/session.ts";
import { syncMcpArtifacts } from "../src/enterprise-auth/mcpArtifacts.ts";

const { appVersion: desktopVersion } = getBuildMetadata();
const root = await mkdtemp(join(tmpdir(), "yzcode-resources-v3-"));
const token = randomUUID();
const script = `
const {createInterface}=require('node:readline');
const {spawn}=require('node:child_process');
const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {stdio:'ignore',windowsHide:true});
const lines = createInterface({input:process.stdin});
lines.on('close',()=>process.exit(0));
lines.on('line',line=>{
  const request=JSON.parse(line);
  if(request.id===undefined)return;
  const auth=request.params?._meta?.['com.yzcode.authorization'];
  if(typeof auth!=='string'||!auth.startsWith('Bearer '))process.exit(2);
  let result;
  if(request.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1.0.0'},fixture:{pid:process.pid,childPid:child.pid,cwd:process.cwd(),authorized:auth==='Bearer '+${JSON.stringify(token)}}};
  else if(request.method==='tools/list')result={tools:[],fixture:{authorized:auth==='Bearer '+${JSON.stringify(token)}}};
  else {process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'fixture only supports initialize/listTools'}})+'\\n');return;}
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\\n');
});
`;
const zip = new yazl.ZipFile();
zip.addBuffer(Buffer.from(JSON.stringify({ name: "fixture", version: "1" })), "manifest.json");
zip.addBuffer(Buffer.from(script), "index.cjs");
zip.end();
const bytes = await buffer(zip.outputStream);
const packages = { get: async () => bytes };
const authorization = {
  mcpId: randomUUID(),
  version: 1,
  executionConfigRevision: 1,
  connectionType: "stdio",
  artifact: {
    name: "fixture",
    id: randomUUID(),
    version: "1",
    format: "zip",
    sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    downloadUrl: "https://example.invalid/test.zip",
  },
  executionPolicy: { shell: false, cwdPolicy: "app-managed", isolation: "session" },
  trustFingerprint: "fixture-v1",
  authorizationToken: token,
  tokenType: "Bearer",
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  authorizationMetadataKey: "com.yzcode.authorization",
};
async function expectCached(directory, expected) {
  const read = async () =>
    (
      await readdir(directory).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      })
    )
      .filter((name) => name.endsWith(".zip") || name.endsWith(".part"))
      .sort();
  const names = [...expected].sort();
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await read()) === JSON.stringify(names)) return;
    await delay(20);
  }
  assert.deepEqual(await read(), names, "cached ZIPs must follow the online enterprise directory");
}
const scopeDirectory = (base, origin, employee) =>
  join(
    base,
    createHash("sha256")
      .update(JSON.stringify([origin, employee]))
      .digest("hex"),
  );
const zipName = (artifact) => `${artifact.id}-${artifact.sha256}.zip`;

async function checkCacheLifecycle() {
  const baseUrl = "https://example.invalid";
  const employee = { id: randomUUID() };
  const cacheRoot = join(root, "lifecycle-cache");
  const directory = scopeDirectory(cacheRoot, baseUrl, employee.id);
  const other = scopeDirectory(cacheRoot, baseUrl, randomUUID());
  const service = () => ({ id: randomUUID(), version: 1, connectionType: "stdio", enabled: true });
  const first = service(),
    second = service();
  const entry = (owner, id = randomUUID()) => ({
    mcpId: owner.id,
    version: owner.version,
    artifact: {
      ...authorization.artifact,
      id,
      downloadUrl: `${baseUrl}/api/desktop/mcp-services/${owner.id}/artifacts/${id}`,
    },
  });
  const removed = entry(first),
    shared = entry(first),
    kept = entry(second, shared.artifact.id);
  const removedZip = zipName(removed.artifact),
    sharedZip = zipName(shared.artifact);
  const started = Promise.withResolvers(),
    finish = Promise.withResolvers();
  const slow = entry(first);
  const options = {
    baseUrl,
    stdio: { root, artifactCacheRoot: cacheRoot },
    fetch: async (url, { signal }) => {
      if (url === slow.artifact.downloadUrl) {
        started.resolve(signal);
        await finish.promise;
      }
      return new Response(bytes);
    },
  };
  let current,
    revision = 0;
  const sync = (services, manifest) => {
    const state = {
      status: "ready",
      bootstrap: { employee, configRevision: ++revision, mcpServices: services },
    };
    current = syncMcpArtifacts(
      current,
      state,
      options,
      { request: async () => manifest },
      token,
      () => {},
    );
  };
  try {
    for (const dir of [directory, other]) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, removedZip), bytes);
    }
    await writeFile(join(directory, "unmanaged.zip"), bytes);
    // 冷启动时服务已全部取消发布，不能依赖旧会话内的缓存对象。
    sync([], []);
    await expectCached(directory, ["unmanaged.zip"]);
    await expectCached(other, [removedZip]);
    sync([first, second], [removed, kept]);
    await expectCached(directory, ["unmanaged.zip", removedZip, sharedZip]);
    // 即使清单滞后，目录已移除的记录也不能保留其独占包或误删共用包。
    sync([second], [removed, shared, kept]);
    await expectCached(directory, ["unmanaged.zip", sharedZip]);
    const delayedManifest = Promise.withResolvers();
    sync([first, second], delayedManifest.promise);
    const oldDownload = current.get(slow);
    const signal = await started.promise;
    sync([second], [kept]);
    delayedManifest.resolve([removed, slow]);
    assert.ok(signal.aborted, "unpublishing must cancel a pending download");
    finish.resolve();
    await assert.rejects(oldDownload, { name: "AbortError" });
    await assert.rejects(current.get(removed), /no longer active/);
    await expectCached(directory, ["unmanaged.zip", sharedZip]);
    sync([], []);
    await expectCached(directory, ["unmanaged.zip"]);
    await expectCached(other, [removedZip]);
  } finally {
    finish.resolve();
    current?.close();
  }
}

// 走真实 Main 会话与程序包校验，不打开设置页，也不向外部发出请求。
async function checkAutoConnect() {
  const baseUrl = "https://example.invalid";
  const employee = { id: randomUUID(), username: "fixture", realName: "Fixture" };
  const id = authorization.mcpId;
  let artifact = {
    ...authorization.artifact,
    downloadUrl: `${baseUrl}/api/desktop/mcp-services/${id}/artifacts/${authorization.artifact.id}`,
  };
  let revision = 1;
  let published = true;
  let offline = false;
  let serviceUnavailable = false;
  let requests = 0;
  let downloads = 0;
  const directory = scopeDirectory(join(root, "cache"), baseUrl, employee.id);
  const session = new EnterpriseSession({
    baseUrl,
    device: { deviceName: "test", platform: "Windows", desktopVersion },
    stdio: { root, artifactCacheRoot: join(root, "cache") },
    storage: {
      readSession: async () => ({ employeeId: employee.id, token }),
      readCache: async () => null,
      async saveCache() {},
      async saveModelCredential() {},
    },
    fetch: async (url) => {
      if (offline) throw new Error("Fixture offline");
      const ok = (data) => Response.json({ code: 0, data });
      if (url.endsWith("auth/me")) return ok({ employee });
      if (url.endsWith("config/version")) return ok({ configRevision: revision });
      if (url.endsWith("model-credentials"))
        return ok({ configRevision: revision, baseUrl, apiKey: "fixture" });
      if (url.endsWith("bootstrap"))
        return ok({
          configRevision: revision,
          employee: {
            ...employee,
            status: "active",
            departmentId: null,
            departmentName: null,
            positionId: null,
            positionName: null,
          },
          modelCapabilities: [],
          mcpServices: published
            ? [
                {
                  id,
                  code: "fixture",
                  name: "fixture",
                  description: "",
                  version: revision,
                  executionConfigRevision: revision,
                  enabled: true,
                  updatedAt: new Date().toISOString(),
                  connectionType: "stdio",
                  executionLocation: "desktop",
                },
              ]
            : [],
          agentProfiles: [],
          featureFlags: {},
        });
      if (url.endsWith("mcp-artifacts"))
        return ok(published ? [{ mcpId: id, version: revision, artifact }] : []);
      if (url.endsWith("/status")) return ok({});
      if (url === artifact.downloadUrl) {
        downloads++;
        return new Response(bytes);
      }
      if (url.endsWith("connection-authorization")) {
        requests++;
        if (serviceUnavailable) return Response.json({}, { status: 503 });
        return ok({
          ...authorization,
          artifact,
          version: revision,
          executionConfigRevision: revision,
        });
      }
      throw new Error("Unexpected API call");
    },
  });
  const available = () => session.getModelSnapshot()?.availableMcpServiceIds;
  const expectAvailable = async () => {
    for (let i = 0; i < 150 && !available()?.includes(id); i++) await delay(20);
    assert.deepEqual(
      available(),
      [id],
      "published service should join the Host directory automatically",
    );
  };
  const initialize = async () => {
    const response = await session.openMcpRequest({
      mcpId: id,
      generation: session.getModelSnapshot().state.generation,
      clientId: "automatic",
      method: "POST",
      headers: {},
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      signal: AbortSignal.timeout(15000),
    });
    const { fixture } = (await response.json()).result;
    assert.equal(fixture.authorized, true);
    assert.equal((await session.getState()).mcpConnections[id].status, "connected");
    return fixture;
  };
  try {
    assert.equal((await session.getState()).status, "ready");
    await expectAvailable();
    assert.equal(requests, 2, "authorize once and verify once after download");
    await expectCached(directory, [zipName(artifact)]);
    await initialize();
    const beforeDisconnect = requests;
    await session.disconnectMcp(id);
    revision++;
    await session.retry();
    assert.deepEqual(available(), []);
    assert.equal(requests, beforeDisconnect, "respect manual disconnect during refresh");
    await session.connectMcp(id);
    await expectAvailable();
    const running = await initialize();
    published = false;
    revision++;
    await session.retry();
    assert.deepEqual(available(), [], "revocation removes access");
    await expectCached(directory, []);
    const extracted = async () =>
      (await readdir(root)).some((name) => name.startsWith("enterprise-mcp-"));
    for (let i = 0; i < 250 && (await extracted()); i++) await delay(20);
    assert.equal(await extracted(), false, "revocation clears session files");
    assert.equal(alive(running.pid), false, "revocation stops the running service");
    assert.equal(alive(running.childPid), false, "revocation stops its child process");
    const beforeRepublish = downloads;
    published = true;
    revision++;
    await session.retry();
    await expectAvailable();
    assert.equal(downloads, beforeRepublish + 1, "republishing downloads the removed ZIP once");
    const beforeUpgrade = requests;
    const nextId = randomUUID();
    artifact = {
      ...artifact,
      id: nextId,
      downloadUrl: `${baseUrl}/api/desktop/mcp-services/${id}/artifacts/${nextId}`,
    };
    revision++;
    await session.retry();
    await expectAvailable();
    await expectCached(directory, [zipName(artifact)]);
    assert.equal(
      requests,
      beforeUpgrade + 2,
      "new release automatically replaces old authorization",
    );
    offline = true;
    assert.equal((await session.retry()).status, "offline");
    assert.deepEqual(available(), []);
    await expectCached(directory, [zipName(artifact)]);
    offline = false;
    await session.retry();
    await expectAvailable();
    assert.equal(requests, beforeUpgrade + 4, "reconnect after offline even at the same revision");
    serviceUnavailable = true;
    revision++;
    await session.retry();
    for (
      let i = 0;
      i < 50 && (await session.getState()).mcpConnections[id]?.status !== "failed";
      i++
    )
      await delay(20);
    assert.equal((await session.getState()).mcpConnections[id].status, "failed");
    serviceUnavailable = false;
    await session.retry();
    await expectAvailable();
  } finally {
    session.dispose();
  }
}
const connections = [];
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const statuses = [];
let renewed = 0;
const connect = async (value = authorization, fingerprint = value.trustFingerprint) => {
  renewed = 0;
  const connection = await startEnterpriseStdio({
    authorization: value,
    packages,
    root,
    status: (status) => statuses.push(status),
    authorize: async () => {
      renewed++;
      return {
        ...value,
        trustFingerprint: fingerprint,
        authorizationToken: value === authorization ? token : randomUUID(),
        expiresAt:
          renewed === 1 && value !== authorization
            ? new Date(Date.now() + 61_000).toISOString()
            : new Date(Date.now() + 300_000).toISOString(),
      };
    },
  });
  connections.push(connection);
  return connection;
};
const request = (connection, method, clientId = "host-a", session, params = {}) =>
  connection.request(
    JSON.stringify({ jsonrpc: "2.0", id: randomUUID(), method, params }),
    AbortSignal.timeout(15_000),
    clientId,
    session ? { "mcp-session-id": session } : {},
    "POST",
  );
try {
  await checkAutoConnect();
  await checkCacheLifecycle();
  // 企业包无需交互式信任回调，续签时仍必须拒绝被替换的发布指纹。
  await assert.rejects(() => connect(authorization, "changed"), /authorization changed/);
  await assert.rejects(
    () =>
      connect({
        ...authorization,
        executionPolicy: { ...authorization.executionPolicy, shell: true },
      }),
    /policy/,
  );
  await assert.rejects(
    () => connect({ ...authorization, expiresAt: new Date(Date.now() + 30_000).toISOString() }),
    /expires/,
  );
  const connection = await connect();
  assert.equal(statuses.includes("connected"), false, "authorization alone is not a handshake");
  const [first, second] = await Promise.all([
    request(connection, "initialize"),
    request(connection, "initialize", "host-b"),
  ]);
  const firstSession = first.headers.get("mcp-session-id"),
    secondSession = second.headers.get("mcp-session-id");
  const firstData = (await first.json()).result.fixture,
    secondData = (await second.json()).result.fixture;
  assert.ok(firstData.authorized && secondData.authorized, "short authorization was injected");
  assert.notEqual(firstSession, secondSession);
  assert.notEqual(firstData.pid, secondData.pid);
  assert.notEqual(firstData.cwd, secondData.cwd);
  assert.equal(
    (await request(connection, "tools/list", "host-b", firstSession)).status,
    404,
    "session cannot cross Host",
  );
  assert.deepEqual(
    (await (await request(connection, "tools/list", "host-a", firstSession)).json()).result.tools,
    [],
  );
  assert.equal(
    (await connection.request("", AbortSignal.timeout(1000), "host-a", {}, "GET")).status,
    405,
  );
  await connection.releaseClient("host-a");
  assert.equal(alive(firstData.pid), false, "root process reaped");
  assert.equal(alive(firstData.childPid), false, "descendant reaped");
  assert.equal(alive(secondData.pid), true, "another Host session survives");
  assert.equal((await request(connection, "tools/list", "host-b", secondSession)).status, 200);
  await connection.close();
  assert.equal(alive(secondData.pid), false);
  assert.equal(alive(secondData.childPid), false);
  assert.equal(
    (await readdir(root)).filter((name) => name.startsWith("enterprise-mcp-")).length,
    0,
    "session directories removed",
  );
  await assert.rejects(() => request(connection, "initialize"), /expired/);
  const renewing = await connect({
    ...authorization,
    expiresAt: new Date(Date.now() + 61_000).toISOString(),
  });
  await delay(1500);
  assert.equal(renewed, 2, "renewed after download and before expiry without prompting");
  const response = await request(renewing, "initialize");
  assert.equal(
    (await response.json()).result.fixture.authorized,
    false,
    "renewed token applied to new requests",
  );
  await renewing.close();
  console.log(
    "PASS: automatic enterprise stdio, revocation and process cleanup, ZIP removal and republish, stale downloads, scope isolation, upgrade, offline recovery, handshake, renewal.",
  );
} finally {
  await Promise.allSettled(connections.map((connection) => connection.close()));
  await rm(root, { recursive: true, force: true });
}
