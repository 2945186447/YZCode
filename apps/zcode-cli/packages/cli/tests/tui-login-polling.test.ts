import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { HttpClientPort, HttpClientResponse } from "@zcode/contracts";
import {
  createCodingPlanApiKeyResolver,
  createSharedZCodeCredentialStore,
  SHARED_ZCODE_CREDENTIAL_KEYS as keys,
} from "@zcode/adapters/auth";
import { AiSdkModelAdapter } from "@zcode/adapters/model";
import { createSqliteSessionStore } from "@zcode/adapters/storage";
import { NodePersonalProviderConfigRepository } from "@zcode/provider-node";
import {
  loginZCodeCli,
  loginBigmodelCodingPlan,
  type LoginZCodeCliOptions,
} from "../../bootstrap/src/auth-login.js";
import { createZCodeApp } from "../../bootstrap/src/app/create-app.js";
import { startProcessProviderRegistryRuntime } from "../../bootstrap/src/app/process-provider-registry-runtime.js";
import {
  createStandaloneProviderRuntimeHeadersPort,
  resolveStandaloneCodingPlanProvider,
  standaloneAccountAuthSourceCredentialKey,
  standaloneAccountIdentityCredentialKey,
} from "../../bootstrap/src/app/standalone-account-provider-runtime.js";
import type { RunDependencies } from "../src/cli-types.js";
import type { TuiOptions } from "../../tui/src/types.js";
import { runLoginCommand } from "../src/login-command.js";

const authorizeUrl = "https://login.example.test/authorize?state=test-state";
const pollToken = "test-private-poll-token";
const ready = (providerId: "zai" | "bigmodel") => ({
  status: "ready",
  token: "test-backend-jwt",
  user: { user_id: "test-account", name: "Test User" },
  [providerId]:
    providerId === "zai"
      ? { access_token: "test-oauth-token" }
      : { accessToken: "test-business-token", refreshToken: "test-refresh-token" },
});
const TEST_PROJECT_MATERIAL = {
  token: "test-project-token",
  apiKeyId: "test-api-key-id",
  organizationId: "test-org",
  projectId: "test-project",
};

function response(data: unknown, status = 200): HttpClientResponse {
  const body = new TextEncoder().encode(JSON.stringify({ code: 0, data }));
  return {
    url: "https://example.test",
    status,
    statusText: "test",
    headers: {},
    body,
    bytes: body.length,
    durationMs: 0,
  };
}
async function fixture(t: TestContext, providerId: "zai" | "bigmodel" = "bigmodel") {
  const dir = await mkdtemp(join(tmpdir(), "zcode-login-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const personalFile = join(dir, "provider_config.json");
  const personal = new NodePersonalProviderConfigRepository({
    filePath: personalFile,
    pollingIntervalMs: false,
  });
  await personal.update((current) => current);
  personal.dispose();
  const env = {
    ZCODE_DATA_BASE_DIR: dir,
    ZCODE_CREDENTIAL_SECRET: "test-encryption-key",
    ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: resolve(
      import.meta.dirname,
      "../../../../../config/provider/zcode-builtin.json",
    ),
    ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: personalFile,
  };
  const store = createSharedZCodeCredentialStore({ env });
  let now = 1_000_000;
  const sleeps: number[] = [];
  const requests: Parameters<HttpClientPort["request"]>[0][] = [];
  const f = {
    env,
    store,
    sleeps,
    requests,
    advance: (ms: number) => {
      now += ms;
    },
    poll: async (_signal?: AbortSignal): Promise<HttpClientResponse> => response(ready(providerId)),
    options: {} as LoginZCodeCliOptions,
  };
  const httpClient: HttpClientPort = {
    async request(request, options) {
      requests.push(request);
      if (request.url.endsWith("/api/auth/z/login")) {
        assert.equal(providerId, "zai");
        assert.ok(options?.signal);
        assert.deepEqual(JSON.parse(new TextDecoder().decode(request.body)), {
          token: "test-oauth-token",
        });
        return response({ access_token: "test-business-token" });
      }
      assert.equal(request.headers?.Authorization, `Bearer ${pollToken}`);
      assert.ok(options?.signal);
      if (request.method === "POST") {
        assert.deepEqual(JSON.parse(new TextDecoder().decode(request.body)), {
          provider: providerId,
        });
        return response({
          flow_id: "flow/with space",
          authorize_url: authorizeUrl,
          expires_at: now / 1000 + 120,
          poll_interval_sec: 1,
        });
      }
      assert.match(request.url, /\/oauth\/cli\/poll\/flow%2Fwith%20space$/);
      return f.poll(options?.signal);
    },
  };
  f.options = {
    env,
    credentialStore: store,
    providerId,
    httpClient,
    noBrowser: true,
    pollToken,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    // OAuth 登录只解析项目访问材料，不再落盘派生 API Key（staging 9af2a442d3 改为请求期换取 Token）。
    apiKeyResolver: {
      async resolveMaterial(input, options) {
        assert.equal(input.family, providerId);
        assert.equal(input.accessToken, "test-business-token");
        assert.ok(options?.signal);
        return TEST_PROJECT_MATERIAL;
      },
    } as unknown as LoginZCodeCliOptions["apiKeyResolver"],
  };
  return f;
}

test("TUI tells Z.AI users to sign in again after a business API 401", async (t) => {
  const f = await fixture(t, "zai");
  const selection = await resolveStandaloneCodingPlanProvider("zai", f.env);
  await f.store.updateMany({
    [standaloneAccountIdentityCredentialKey(selection.providerId)]: "test-account",
    [standaloneAccountAuthSourceCredentialKey(selection.providerId)]: "oauth",
    "oauth:zai:access_token": "test-legacy-oauth-token",
  });
  const runtime = await startProcessProviderRegistryRuntime(f.env, {
    standalone: { credentialStore: f.store },
  });
  t.after(() => runtime.dispose());
  const sessionStore = await createSqliteSessionStore({ dbPath: ":memory:" });
  t.after(() => sessionStore.close());
  let businessRequests = 0;
  let modelRequests = 0;
  const resolver = createCodingPlanApiKeyResolver({
    httpClient: {
      async request() {
        businessRequests++;
        return response("fixture: credential rejected", 401);
      },
    },
  });
  const app = await createZCodeApp({
    env: f.env,
    providerRegistry: runtime.runtime.registryService,
    configuredDefaultModelSelection: selection,
    providerRuntimeHeadersPort: createStandaloneProviderRuntimeHeadersPort(
      f.store,
      f.env,
      resolver,
    ),
    modelAdapter: new AiSdkModelAdapter({
      transport: async () => {
        modelRequests++;
        throw new Error("Unexpected model request");
      },
    }),
    sessionStore,
    skipUserConfig: true,
    runtimeConfig: { mcp: { enabled: false }, workingDirectory: f.env.ZCODE_DATA_BASE_DIR },
  });
  t.after(() => app.close());
  const React = await import("react");
  const { createTestRenderer } = await import("@mbears/opentui-core/testing");
  const { createRoot } = await import("@mbears/opentui-react");
  const { TuiApp } = await import("../../tui/src/app.js");
  const terminal = await createTestRenderer({
    width: 120,
    height: 45,
    screenMode: "alternate-screen",
    useThread: false,
  });
  const root = createRoot(terminal.renderer);
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let completion: ReturnType<TuiOptions["submitPrompt"]> | undefined;
  const options: TuiOptions = {
    noColor: true,
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    getMainSessionId: () => app.sessionId,
    submitPrompt: (input, options) => (completion = app.submitPrompt(input, options)),
  };
  try {
    await React.act(async () => {
      root.render(
        React.createElement(TuiApp, {
          options,
          onExit() {},
          hasCopyableSelection: () => false,
          copySelection: async () => ({ kind: "empty" as const }),
        }),
      );
    });
    await React.act(async () => terminal.mockInput.typeText("Hello"));
    await React.act(async () => {
      terminal.mockInput.pressEnter();
      assert.ok(completion);
      await assert.rejects(completion);
    });
    await React.act(async () => terminal.renderOnce());
    assert.match(terminal.captureCharFrame(), /Run zcode login zai to sign in again/);
    assert.doesNotMatch(terminal.captureCharFrame(), /fixture: credential rejected/);
    assert.equal(businessRequests, 1);
    assert.equal(modelRequests, 0);
  } finally {
    await React.act(async () => root.unmount());
    terminal.renderer.destroy();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("standalone login accepts provider selection and keeps authorization URL out of JSON stdout", async () => {
  let stdout = "";
  let stderr = "";
  let selected = "";
  const deps = {
    env: {},
    cwd: () => process.cwd(),
    loadDotenv: () => ({ keys: [], loaded: false, path: "" }),
    loginZCodeCli: async (options: LoginZCodeCliOptions) => {
      selected = options.providerId!;
      assert.equal(options.noBrowser, true);
      await options.onAuthorizeUrl?.({
        authorize_url: authorizeUrl,
        expires_at: 12345,
        flow_id: "flow",
        poll_interval_sec: 1,
      });
      return {
        providerId: "bigmodel",
        user: { user_id: "test-account" },
        model: "provider/model",
        configPath: "test-config",
        credentialsPath: "test-credentials",
      };
    },
  } as unknown as RunDependencies;
  const context = {
    stdout: {
      write: (text: string) => {
        stdout += text;
      },
    },
    stderr: {
      write: (text: string) => {
        stderr += text;
      },
    },
  } as unknown as Parameters<typeof runLoginCommand>[0];
  const options = { json: true } as Parameters<typeof runLoginCommand>[1];
  assert.equal(await runLoginCommand(context, options, deps, true, ["bigmodel"]), 0);
  assert.equal(selected, "bigmodel");
  assert.equal(JSON.parse(stdout).provider, "bigmodel");
  assert.match(stderr, /login\.example\.test/);
  assert.doesNotMatch(stdout, /authorize/);
});

for (const providerId of ["zai", "bigmodel"] as const) {
 test(providerId + " official OAuth stops before browser or HTTP", async (t) => {
 const f = await fixture(t, providerId);
 let browserOpened = false;
 const login = providerId === "bigmodel" ? loginBigmodelCodingPlan : loginZCodeCli;
 await assert.rejects(login({ ...f.options, openBrowser: async () => { browserOpened = true; return { opened: true }; }}), { code: "auth_failed", message: /retired/ });
 assert.equal(browserOpened, false);
 assert.equal(f.requests.length, 0);
 assert.equal(await f.store.load(keys.activeProvider), null);
 });
}
