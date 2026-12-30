import { spawn } from "node:child_process";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { EnterpriseSession } from "../../packages/desktop/src/enterprise-auth/session.ts";
import { createEnterpriseStorage } from "../../packages/desktop/src/enterprise-auth/storage.ts";
import { createEnterpriseModelGateway } from "../../packages/desktop/src/enterprise-auth/modelGateway.ts";
import { createEnterpriseModelHostBridge } from "../../packages/desktop/src/enterprise-auth/hostBridge.ts";
import {
  serializeZCodeBuiltinRelease,
  encodeProviderConfigFile,
} from "../../packages/provider-node/src/index.ts";
import {
  ProviderConfigMap,
  ProviderTemplateMap,
  ModelConfigRules,
} from "../../packages/provider/src/index.ts";
const root = await mkdtemp(join(tmpdir(), "yzcode-staged-mcp-"));
const origin = "http://127.0.0.1:8787";
const owner = new EnterpriseSession({
  baseUrl: origin,
  storage: createEnterpriseStorage(origin, join(process.env.APPDATA, "YZCode")),
  device: {
    deviceName: "staged-agent-mcp-verification",
    platform: "Windows",
    desktopVersion: "4.3.0",
  },
});
const gateway = createEnterpriseModelGateway(owner);
const bridge = createEnterpriseModelHostBridge((message) =>
  gateway.receive(message, (reply) => bridge.receive(reply)),
);
let child;
try {
  const state = await owner.getState();
  const mcp = state.bootstrap?.mcpAgents.find(
    (i) => "connectionType" in i && i.connectionType === "http",
  );
  if (!mcp) throw new Error("No enterprise MCP");
  const home = join(root, "home");
  await mkdir(home, { recursive: true });
  const builtin = join(root, "builtin.json"),
    personal = join(root, "personal.json");
  await writeFile(
    builtin,
    serializeZCodeBuiltinRelease({
      schemaVersion: 1,
      revision: 0,
      config: {
        providers: ProviderConfigMap.empty(),
        providerTemplates: ProviderTemplateMap.empty(),
        modelConfigRules: ModelConfigRules.empty(),
      },
    }),
  );
  await writeFile(
    personal,
    JSON.stringify(
      encodeProviderConfigFile({
        providers: ProviderConfigMap.empty(),
        models: ModelConfigRules.empty(),
      }),
    ),
  );
  const name = `enterprise:${mcp.id}:${mcp.name}`;
  const errors = [];
  let done;
  const result = new Promise((yes, no) => {
    done = { yes, no };
  });
  child = spawn(
    process.execPath,
    [
      resolve("packages/desktop/bundled-agents/win32-x64/glm/zcode.cjs"),
      "app-server",
      "--stdio",
      "--surface",
      "desktop",
    ],
    {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        ZCODE_STORAGE_DIR: join(root, "storage"),
        ZCODE_SESSION_DB_PATH: join(root, "sessions.db"),
        ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: builtin,
        ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: personal,
        ZCODE_APP_VERSION: "4.3.0",
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  child.stderr.on("data", (data) => {
    errors.push(String(data));
    if (errors.length > 10) errors.shift();
  });
  const send = (value) => child.stdin.write(JSON.stringify(value) + "\n");
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      return;
    }
    if (value.id === 4242) {
      if (value.error) done.no(new Error("mcp/list protocol error " + value.error.code));
      else done.yes(value.result);
      return;
    }
    if (value.id !== undefined && value.method === "enterprise/modelTransport") {
      void bridge.port(value.params).then(
        (r) => send({ id: value.id, result: r }),
        () =>
          send({
            id: value.id,
            error: { code: -32603, message: "Enterprise transport unavailable" },
          }),
      );
    } else if (value.id !== undefined && value.method) {
      send({ id: value.id, error: { code: -32601, message: "Not provided by smoke host" } });
    }
  });
  child.on("exit", (code) => done.no(new Error("Agent exited " + code)));
  send({
    id: 4242,
    method: "mcp/list",
    params: {
      workspace: { workspacePath: root, workspaceKey: root },
      mcpServers: [
        {
          name,
          type: "http",
          url: `https://enterprise-transport.invalid/mcp/${mcp.id}`,
          headers: [],
          scope: "user",
        },
      ],
      mode: "connect",
    },
  });
  const timer = setTimeout(() => done.no(new Error("Agent MCP verification timeout")), 60000);
  try {
    const response = await result;
    const status = response.statuses[name];
    console.log(
      JSON.stringify({
        stagedAgent: true,
        mcp: mcp.name,
        status: status?.status,
        toolCount: status?.toolCount,
        failureKind: status?.failureKind ?? null,
      }),
    );
    if (status?.status !== "connected")
      throw new Error("Agent MCP not connected: " + status?.failureKind);
  } finally {
    clearTimeout(timer);
  }
} catch (e) {
  console.log(JSON.stringify({ success: false, error: e.message }));
  process.exitCode = 1;
} finally {
  child?.kill();
  bridge.dispose();
  gateway.dispose();
  owner.dispose();
  await new Promise((r) => setTimeout(r, 500));
  await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}
