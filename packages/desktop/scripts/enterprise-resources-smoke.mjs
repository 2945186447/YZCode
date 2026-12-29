// 隔离运行场景：只使用脚本生成的凭据与 MCP 进程，不访问真实企业账户。
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { startEnterpriseStdio } from "../src/enterprise-auth/stdioMcp.ts";

const root = await mkdtemp(join(tmpdir(), "yzcode-resources-v3-"));
const script = join(root, "fixture.mjs");
await writeFile(
  script,
  `
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {stdio:'ignore',windowsHide:true});
const lines = createInterface({input:process.stdin});
lines.on('close',()=>process.exit(0));
lines.on('line',line=>{
  const request=JSON.parse(line);
  if(request.id===undefined)return;
  const auth=request.params?._meta?.['com.yzcode.authorization'];
  if(typeof auth!=='string'||!auth.startsWith('Bearer '))process.exit(2);
  let result;
  if(request.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1.0.0'},fixture:{pid:process.pid,childPid:child.pid,cwd:process.cwd(),authorized:auth==='Bearer '+process.env.FIXTURE_AUTH}};
  else if(request.method==='tools/list')result={tools:[],fixture:{authorized:auth==='Bearer '+process.env.FIXTURE_AUTH}};
  else {process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'fixture only supports initialize/listTools'}})+'\\n');return;}
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\\n');
});
`,
);
const token = randomUUID();
const authorization = {
  mcpId: randomUUID(),
  version: 1,
  executionConfigRevision: 1,
  platformConfigId: randomUUID(),
  platform: process.platform,
  arch: process.arch,
  connectionType: "stdio",
  connection: {
    command: process.execPath,
    args: [script],
    env: { FIXTURE_AUTH: token },
    runtimeRequirements: [{ executable: "node", minimumVersion: "20.0.0" }],
  },
  executionPolicy: { shell: false, cwdPolicy: "app-managed", isolation: "session" },
  trustFingerprint: "fixture-v1",
  authorizationToken: token,
  tokenType: "Bearer",
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  authorizationMetadataKey: "com.yzcode.authorization",
};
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
let trusted = 0;
let renewed = 0;
const connect = async (
  value = authorization,
  trust = async () => {
    trusted++;
    return true;
  },
) => {
  const connection = await startEnterpriseStdio({
    authorization: value,
    root,
    trust,
    status: (status) => statuses.push(status),
    authorize: async () => {
      renewed++;
      return {
        ...value,
        authorizationToken: randomUUID(),
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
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
  await assert.rejects(() => connect(authorization, async () => false), /trust declined/);
  await assert.rejects(
    () =>
      connect({
        ...authorization,
        connection: { ...authorization.connection, env: { "BAD=KEY": "value" } },
      }),
    /invalid/,
  );
  await assert.rejects(
    () => connect({ ...authorization, expiresAt: new Date(Date.now() + 30_000).toISOString() }),
    /expires/,
  );
  const connection = await connect();
  assert.equal(statuses.includes("connected"), false, "trust alone is not a handshake");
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
  assert.equal(renewed, 1, "renewed before expiry without repeated trust");
  const response = await request(renewing, "initialize");
  assert.equal(
    (await response.json()).result.fixture.authorized,
    false,
    "renewed token applied to new requests",
  );
  await renewing.close();
  assert.equal(trusted, 2);
  console.log(
    "PASS: stdio trust, validation, initialize/listTools, Host/cwd/process isolation, process-tree cleanup, renewal, closed admission.",
  );
} finally {
  await Promise.allSettled(connections.map((connection) => connection.close()));
  await rm(root, { recursive: true, force: true });
}
