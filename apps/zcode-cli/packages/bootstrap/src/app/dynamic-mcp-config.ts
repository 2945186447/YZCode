import { join } from "node:path";
import {
  createDynamicMcpConfigSource,
  type McpConfigurationSourceOptions,
} from "@zcode/adapters/mcp";
import { resolvePath, type ConfigResult } from "@zcode/adapters/config";
import { discoverWorkspaceHookConfigPathsAsync } from "@zcode/shared/workspace-hook-discovery";
import type { AgentRuntimeConfig } from "@zcode/core";
import {
  mcpConfigKey,
  type Logger,
  type McpConfigurationSnapshot,
  type McpConfigurationSource,
  type McpServerConfig,
  type PluginLoadOutcome,
} from "@zcode/contracts";
import type { EnterpriseModelPort, EnterpriseModelSnapshot } from "@zcode/shared/enterprise-auth";
import type { ZCodeAppOptions } from "./types.js";
import { getPluginStorageRoot } from "./paths.js";
import { DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS } from "./official-plugin-definitions.js";
import { resolveEffectiveMcpConfiguration } from "../mcp-config.js";
import {
  injectNodeReplBrowserBroker,
  type NodeReplBrowserBroker,
} from "./node-repl-browser-broker.js";

// 同一进程中的聊天和 fork 复用端口。只共享本地读取，不缓存跨会话的授权或工具配置。
const enterpriseRefreshMs = 30_000;
type SnapshotListener = (snapshot: EnterpriseModelSnapshot | null) => void;
const enterpriseWatches = new WeakMap<
  EnterpriseModelPort,
  ReturnType<typeof createEnterpriseWatch>
>();

function createEnterpriseWatch(port: EnterpriseModelPort) {
  const subscribers = new Map<SnapshotListener, Logger>();
  let inFlight: Promise<void> | undefined;
  async function read(): Promise<EnterpriseModelSnapshot | null> {
    try {
      const reply = await port({ operation: "snapshot" });
      return reply.kind === "snapshot" ? reply.snapshot : null;
    } catch {
      subscribers.values().next().value?.warn("Enterprise MCP snapshot unavailable");
      return null;
    }
  }
  function refresh() {
    inFlight ??= read().then((snapshot) => {
      inFlight = undefined;
      for (const [update, logger] of subscribers) {
        try {
          update(snapshot);
        } catch {
          // 单个会话的监听器异常不能阻止其他会话收到撤权通知。
          logger.warn("Enterprise MCP configuration listener failed");
        }
      }
    });
    return inFlight;
  }
  const timer = setInterval(() => void refresh(), enterpriseRefreshMs);
  timer.unref?.();
  return {
    subscribe(update: SnapshotListener, logger: Logger) {
      subscribers.set(update, logger);
      return () => {
        subscribers.delete(update);
        if (subscribers.size !== 0) return;
        clearInterval(timer);
        enterpriseWatches.delete(port);
      };
    },
    refresh,
  };
}

export async function createAppMcpConfigurationSource(input: {
  options: ZCodeAppOptions;
  configResult: ConfigResult;
  runtimeFeatures: AgentRuntimeConfig["runtimeFeatures"];
  pluginOutcome: PluginLoadOutcome;
  builtInMcpServers: Record<string, McpServerConfig>;
  cliStorageRoot: string;
  workingDirectory: string;
  getNodeReplBrowserBroker?: () => NodeReplBrowserBroker | undefined;
  logger: Logger;
}) {
  const { options, workingDirectory, configResult } = input;
  // app（包括 fork）拥有自己的连接；借用 child 由 runtime 工厂装配，不经过此入口。
  const projectPaths = await discoverWorkspaceHookConfigPathsAsync({
    workingDirectory,
    explicitProjectConfigPath: options.projectConfigPath,
    includeMissing: true,
  });
  const userPath = options.skipUserConfig ? undefined : configResult.sources.user.path;
  const paths = projectPaths.map((ref) => ref.path);
  // MCP 的既有专用优先级是 user 覆盖 project，与配置来源标记无关。
  if (userPath) paths.push(userPath);
  const sourceOptions: McpConfigurationSourceOptions = {
    configPaths: paths,
    userConfigPath: userPath,
    fallbackPaths: {
      ...(userPath ? { [userPath]: join(resolvePath("~/"), ".agents", "mcp.json") } : {}),
      [join(workingDirectory, ".yzcode", "config.json")]: join(
        workingDirectory,
        ".agents",
        "mcp.json",
      ),
    },
    pluginStorageRoot: options.pluginStorageRoot ?? getPluginStorageRoot(input.cliStorageRoot),
    pluginRoots: input.pluginOutcome.plugins,
    explicitServers: options.runtimeConfig?.mcp?.servers,
    workingDirectory,
    env: options.env,
    defaultEnabledPlugins: new Set(DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS),
    logger: input.logger,
    prepare(servers, pluginServers, enabled) {
      const effective = resolveEffectiveMcpConfiguration({
        enabled,
        servers,
        pluginServers,
        explicit: options.runtimeConfig?.mcp,
        builtInServers: input.builtInMcpServers,
        computerUse: input.runtimeFeatures?.computerUse === true,
      });
      const broker =
        effective.mcp.servers.node_repl?.type === "stdio"
          ? input.getNodeReplBrowserBroker?.()
          : undefined;
      return broker
        ? { ...effective.mcp, servers: injectNodeReplBrowserBroker(effective.mcp.servers, broker) }
        : effective.mcp;
    },
  };
  // 同一进程内输入相同的会话共用一组 watcher 与读盘结果；prepare 仍按会话执行。
  const source = await (options.mcpConfigSourceRegistry
    ? options.mcpConfigSourceRegistry.acquire(sourceOptions)
    : createDynamicMcpConfigSource(sourceOptions));
  if (!options.enterpriseModelPort) return source;

  // 设置页显式注入企业 MCP，但聊天只读文件/插件源，曾导致已连接的工具完全不进入会话。
  // Main 是授权唯一 owner；这里仅合并无秘密投影，再交原 MCP session 处理连接和工具目录。
  const port = options.enterpriseModelPort;
  let enterprise: EnterpriseModelSnapshot | null = null;
  let closed = false;
  const listeners = new Set<() => void>();
  const project = (): McpConfigurationSnapshot => {
    const base = source.getSnapshot();
    const servers = Object.fromEntries(
      Object.entries(base.servers).filter(([name]) => !name.startsWith("enterprise:")),
    );
    if (enterprise?.resourcesReady) {
      const available = new Set(enterprise.availableMcpServiceIds);
      for (const service of enterprise.resources?.mcpServices ?? []) {
        if (!service.enabled || !available.has(service.id)) continue;
        servers[`enterprise:${service.id}:${service.name}`] = {
          type: "http",
          url: `https://enterprise-transport.invalid/mcp/${service.id}?generation=${enterprise.state.generation}&version=${service.version}`,
          source: { kind: "user" },
        };
      }
    }
    return { ...base, servers };
  };
  let current = project();
  let currentKey = mcpConfigKey(current);
  const publish = () => {
    if (closed) return;
    const next = project();
    const key = mcpConfigKey(next);
    if (key === currentKey) return;
    current = next;
    currentKey = key;
    for (const listener of Array.from(listeners)) listener();
  };
  const unsubscribe = source.subscribe(publish);
  const watch = enterpriseWatches.get(port) ?? createEnterpriseWatch(port);
  enterpriseWatches.set(port, watch);
  const unsubscribeEnterprise = watch.subscribe((snapshot) => {
    enterprise = snapshot;
    publish();
  }, input.logger);
  await watch.refresh();
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      if (closed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      if (closed) return;
      closed = true;
      unsubscribeEnterprise();
      listeners.clear();
      unsubscribe();
      source.close();
    },
  } satisfies McpConfigurationSource;
}
