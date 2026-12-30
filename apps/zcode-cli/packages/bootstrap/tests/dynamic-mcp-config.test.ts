import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { ConfigResult } from "@zcode/adapters/config";
import type { AgentRuntimeConfig } from "@zcode/core";
import type { Logger, PluginLoadOutcome } from "@zcode/contracts";
import { createConfig } from "@zcode/adapters/config";
import { createMcpConfigSourceRegistry } from "@zcode/adapters/mcp";
import { createAppMcpConfigurationSource } from "../src/app/dynamic-mcp-config.js";
import { resolveStartupPlugins } from "../src/app/startup-marks.js";
import { resolveEffectiveMcpConfiguration } from "../src/mcp-config.js";
import { resolveAppRuntimeConfig } from "../src/app/runtime-config.js";
import type { EnterpriseModelSnapshot, EnterpriseModelReply } from "@zcode/shared/enterprise-auth";
import type { McpConfigurationSnapshot, McpConfigurationSource } from "@zcode/contracts";

it("chat loads enterprise MCP without explicit UI servers and follows authorization changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "mcp-enterprise-source-"));
  const httpId = "11111111-1111-4111-8111-111111111111";
  const stdioId = "22222222-2222-4222-8222-222222222222";
  const snapshot: EnterpriseModelSnapshot = {
    employeeId: "employee",
    models: [],
    state: { status: "ready", generation: 1, configRevision: 1, errorCode: null },
    resourcesReady: true,
    availableMcpServiceIds: [httpId],
    resources: {
      mcpServices: [
        { id: httpId, name: "Finance", enabled: true, connectionType: "http", version: 1 },
        { id: stdioId, name: "Local", enabled: true, connectionType: "stdio", version: 1 },
      ],
    } as EnterpriseModelSnapshot["resources"],
  };
  let reply: EnterpriseModelReply = { kind: "snapshot", snapshot };
  const port = vi.fn(async () => reply);
  let base: McpConfigurationSnapshot = {
    enabled: true,
    servers: { personal: { type: "stdio", command: "personal" } },
  };
  const baseListeners = new Set<() => void>();
  const baseSource: McpConfigurationSource = {
    getSnapshot: () => base,
    subscribe(listener) {
      baseListeners.add(listener);
      return () => {
        baseListeners.delete(listener);
      };
    },
    close: vi.fn(),
  };
  let source: McpConfigurationSource | undefined;
  let second: McpConfigurationSource | undefined;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const createSource = () =>
      createAppMcpConfigurationSource({
        options: {
          skipUserConfig: true,
          enterpriseModelPort: port,
          mcpConfigSourceRegistry: { acquire: async () => baseSource, close() {} },
        },
        configResult: { sources: {} } as ConfigResult,
        runtimeFeatures: {},
        pluginOutcome: { plugins: [] } as unknown as PluginLoadOutcome,
        builtInMcpServers: {},
        cliStorageRoot: root,
        workingDirectory: root,
        logger: { warn: vi.fn(), debug: vi.fn() } as unknown as Logger,
      });
    source = await createSource();
    expect(port).toHaveBeenCalledTimes(1);
    expect(port).toHaveBeenCalledWith({ operation: "snapshot" });
    second = await createSource();
    expect(port).toHaveBeenCalledTimes(2);
    const httpName = `enterprise:${httpId}:Finance`;
    const stdioName = `enterprise:${stdioId}:Local`;
    expect(source.getSnapshot().servers[httpName]).toMatchObject({ type: "http" });
    expect(source.getSnapshot().servers[stdioName]).toBeUndefined();
    expect(source.getSnapshot().servers.personal).toBeDefined();
    const changed = vi.fn();
    source.subscribe(changed);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(port).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(port).toHaveBeenCalledTimes(3);
    expect(changed).not.toHaveBeenCalled();

    snapshot.availableMcpServiceIds = [httpId, stdioId];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(source.getSnapshot().servers[stdioName]).toBeDefined();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(second.getSnapshot().servers[stdioName]).toBeDefined();
    expect(port).toHaveBeenCalledTimes(4);
    second.close();
    base = { ...base, servers: { next: { type: "stdio", command: "next" } } };
    baseListeners.forEach((listener) => listener());
    expect(source.getSnapshot().servers.next).toBeDefined();
    expect(source.getSnapshot().servers[httpName]).toBeDefined();

    snapshot.resourcesReady = false;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(Object.keys(source.getSnapshot().servers)).toEqual(["next"]);
    snapshot.resourcesReady = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(source.getSnapshot().servers[httpName]).toBeDefined();
    port.mockRejectedValueOnce(new Error("unavailable"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(Object.keys(source.getSnapshot().servers)).toEqual(["next"]);

    const delayed = Promise.withResolvers<EnterpriseModelReply>();
    port.mockReturnValueOnce(delayed.promise);
    await vi.advanceTimersByTimeAsync(30_000);
    const reads = port.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(port).toHaveBeenCalledTimes(reads);
    const beforeClose = changed.mock.calls.length;
    source.close();
    delayed.resolve(reply);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(port).toHaveBeenCalledTimes(reads);
    expect(changed).toHaveBeenCalledTimes(beforeClose);
    expect(baseSource.close).toHaveBeenCalledTimes(2);
  } finally {
    second?.close();
    source?.close();
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  }
});

it("workspace snapshots reload disk configuration while explicit maps and children stay scoped", async () => {
  const root = await mkdtemp(join(tmpdir(), "mcp-app-source-"));
  const workspace = join(root, "workspace");
  const user = join(root, "user.json");
  await mkdir(join(workspace, ".yzcode"), { recursive: true });
  await writeFile(
    join(workspace, ".yzcode", "config.json"),
    JSON.stringify({ mcp: { servers: { shared: { command: "project" } } } }),
  );
  await writeFile(
    user,
    JSON.stringify({ features: { mcp: false }, mcp: { servers: { shared: { command: "user" } } } }),
  );
  const base = {
    options: { pluginStorageRoot: join(root, "plugins") },
    configResult: { sources: { user: { path: user } } } as ConfigResult,
    runtimeFeatures: {} as AgentRuntimeConfig["runtimeFeatures"],
    pluginOutcome: { plugins: [] } as unknown as PluginLoadOutcome,
    builtInMcpServers: { host: { type: "stdio" as const, command: "host" } },
    cliStorageRoot: root,
    workingDirectory: workspace,
    logger: { warn: vi.fn(), debug: vi.fn() } as unknown as Logger,
  };
  const workspaceSource = await createAppMcpConfigurationSource({
    ...base,
    options: base.options,
  });
  const explicitSource = await createAppMcpConfigurationSource({
    ...base,
    options: {
      ...base.options,
      runtimeConfig: {
        mcp: { enabled: true, servers: { pinned: { type: "stdio", command: "pinned" } } },
      },
    },
  });
  try {
    expect(workspaceSource!.getSnapshot().enabled).toBe(false);
    expect(explicitSource!.getSnapshot().enabled).toBe(true);
    expect(workspaceSource!.getSnapshot().servers.shared).toMatchObject({ command: "user" });
    expect(Object.keys(explicitSource!.getSnapshot().servers).sort()).toEqual(["host", "pinned"]);
    const applied = Promise.withResolvers<void>();
    workspaceSource!.subscribe(() => {
      if (workspaceSource!.getSnapshot().servers.next) applied.resolve();
    });
    await writeFile(user, JSON.stringify({ mcp: { servers: { next: { command: "new" } } } }));
    await applied.promise;
    expect(workspaceSource!.getSnapshot().servers.shared).toMatchObject({
      command: "project",
      cwd: workspace,
    });
    expect(workspaceSource!.getSnapshot().servers.host).toEqual(base.builtInMcpServers.host);
    expect(Object.keys(explicitSource!.getSnapshot().servers).sort()).toEqual(["host", "pinned"]);
    expect(JSON.parse(await readFile(user, "utf8")).mcp.servers.host).toBeUndefined();
    const forkSource = await createAppMcpConfigurationSource({
      ...base,
      options: {
        ...base.options,
        runtimeConfig: { parentSessionId: "parent" } as AgentRuntimeConfig,
      },
    });
    try {
      expect(forkSource?.getSnapshot().servers.next).toMatchObject({ command: "new" });
    } finally {
      forkSource?.close();
    }
  } finally {
    workspaceSource?.close();
    explicitSource?.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("produces the same first snapshot as the startup configuration path", async () => {
  const root = await mkdtemp(join(tmpdir(), "mcp-app-parity-"));
  const workspace = join(root, "workspace");
  const user = join(root, "user.json");
  const pluginStorageRoot = join(root, "plugins");
  const inline = join(root, "inline-plugin");
  const installed = join(root, "installed-plugin");
  try {
    await mkdir(join(workspace, ".yzcode"), { recursive: true });
    await mkdir(pluginStorageRoot, { recursive: true });
    for (const [pluginRoot, name] of [
      [inline, "inline-example"],
      [installed, "installed-example"],
    ] as const) {
      await mkdir(join(pluginRoot, ".zcode-plugin"), { recursive: true });
      await writeFile(
        join(pluginRoot, ".zcode-plugin", "plugin.json"),
        JSON.stringify({ name, mcpServers: { demo: { command: "node", args: ["server.js"] } } }),
      );
    }
    await writeFile(
      join(pluginStorageRoot, "installed_plugins.json"),
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: "installed-example@market",
            name: "installed-example",
            marketplace: "market",
            version: "1.0.0",
            installPath: installed,
            installedAt: "2026-01-01T00:00:00Z",
            scope: "user",
          },
        ],
      }),
    );
    await writeFile(
      join(workspace, ".yzcode", "config.json"),
      JSON.stringify({
        mcp: {
          servers: {
            shared: { command: "project" },
            local: { command: "node", args: ["server.js"], cwd: "tools" },
          },
        },
      }),
    );
    await writeFile(
      user,
      JSON.stringify({
        mcp: {
          servers: {
            shared: { command: "user" },
            remote: { type: "http", url: "https://example.com/mcp", enabled: false },
          },
        },
        plugins: {
          dirs: [inline],
          enabledPlugins: { "installed-example@market": true },
        },
      }),
    );
    const configResult = createConfig({
      env: {},
      userConfigPath: user,
      workingDirectory: workspace,
    });
    const pluginOutcome = await resolveStartupPlugins({
      cliStorageRoot: root,
      configResult,
      env: {},
      options: { pluginStorageRoot },
      startupTimer: { mark() {} } as unknown as Parameters<
        typeof resolveStartupPlugins
      >[0]["startupTimer"],
      workingDirectory: workspace,
    });
    const builtInMcpServers = { host: { type: "stdio" as const, command: "host" } };
    // 设置页与启动插件发现走 createConfig + 插件加载器；会话走动态加载器。两套解析结果必须相同，
    // 来源标记也相同：启动路径由 runtime 配置按 createConfig 的来源补标。
    const startup = resolveAppRuntimeConfig({
      cliStorageRoot: root,
      configResult,
      options: {},
      mcpConfiguration: resolveEffectiveMcpConfiguration({
        enabled: configResult.config.features.mcp,
        servers: configResult.config.mcp.servers,
        pluginServers: pluginOutcome.mcpServers,
        builtInServers: builtInMcpServers,
      }).mcp,
      subagentOutputRootDir: join(root, "output"),
      workingDirectory: workspace,
    }).runtimeConfig.mcp!;
    const source = await createAppMcpConfigurationSource({
      options: { pluginStorageRoot },
      configResult,
      runtimeFeatures: {} as AgentRuntimeConfig["runtimeFeatures"],
      pluginOutcome,
      builtInMcpServers,
      cliStorageRoot: root,
      workingDirectory: workspace,
      logger: { warn: vi.fn(), debug: vi.fn() } as unknown as Logger,
    });
    try {
      // 官方内置插件同样经过两条路径，只断言夹具中的来源都已出现。
      expect(Object.keys(startup.servers)).toEqual(
        expect.arrayContaining([
          "host",
          "local",
          "plugin:inline-example:demo",
          "plugin:installed-example:demo",
          "remote",
          "shared",
        ]),
      );
      expect(source!.getSnapshot()).toEqual(startup);
    } finally {
      source?.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("sessions in one process share the injected configuration source registry", async () => {
  const root = await mkdtemp(join(tmpdir(), "mcp-app-shared-"));
  const workspace = join(root, "workspace");
  const user = join(root, "user.json");
  await mkdir(workspace, { recursive: true });
  await writeFile(user, JSON.stringify({ mcp: { servers: { first: { command: "node" } } } }));
  const registry = createMcpConfigSourceRegistry();
  const acquire = vi.spyOn(registry, "acquire");
  const create = (host: string) =>
    createAppMcpConfigurationSource({
      options: { pluginStorageRoot: join(root, "plugins"), mcpConfigSourceRegistry: registry },
      configResult: { sources: { user: { path: user } } } as ConfigResult,
      runtimeFeatures: {} as AgentRuntimeConfig["runtimeFeatures"],
      pluginOutcome: { plugins: [] } as unknown as PluginLoadOutcome,
      builtInMcpServers: { [host]: { type: "stdio" as const, command: host } },
      cliStorageRoot: root,
      workingDirectory: workspace,
      logger: { warn: vi.fn(), debug: vi.fn() } as unknown as Logger,
    });
  const first = await create("alpha");
  const second = await create("beta");
  try {
    expect(acquire).toHaveBeenCalledTimes(2);
    // 内建 server 由每个会话自己的 prepare 补上，共享条目不会互相串。
    expect(Object.keys(first.getSnapshot().servers).sort()).toEqual(["alpha", "first"]);
    expect(Object.keys(second.getSnapshot().servers).sort()).toEqual(["beta", "first"]);
    const applied = Promise.withResolvers<void>();
    second.subscribe(() => {
      if (second.getSnapshot().servers.next) applied.resolve();
    });
    // 关闭会话 A（重复关闭）后，会话 B 仍能热更新。
    first.close();
    first.close();
    await writeFile(user, JSON.stringify({ mcp: { servers: { next: { command: "node" } } } }));
    await applied.promise;
    expect(Object.keys(second.getSnapshot().servers).sort()).toEqual(["beta", "next"]);
  } finally {
    first.close();
    second.close();
    registry.close();
    await rm(root, { recursive: true, force: true });
  }
});
