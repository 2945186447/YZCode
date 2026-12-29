import { dirname, join } from "node:path";
import { mkdir } from "node:fs/promises";
import { atomicWritePrivateTextFile } from "@zcode/shared/node";
import {
  NodeProviderConfigRuntime,
  createEnterpriseProviderRepository,
  PERSONAL_PROVIDER_CONFIG_FILE_NAME,
  encodeProviderConfigFile,
  serializeZCodeBuiltinRelease,
  type PersonalProviderConfigRecoveryEvent,
  type NodeProviderConfigRuntimeOptions,
} from "@zcode/provider-node";
import type { ModelProviderConfig } from "./legacyModelProviderSerialized.js";
import type { EnterpriseModelPort } from "@zcode/shared/enterprise-auth";
import { getAppConfigDir } from "../paths.js";
import { importLegacyPersonalProviderConfig } from "./legacyPersonalProviderConfigImporter.js";
import {
  ProviderConfigService,
  ProviderConfigMap,
  ModelConfigRules,
  ProviderTemplateMap,
  type PersonalProviderConfigRepository,
} from "@zcode/provider";

export interface ProviderConfigRuntimeOptions {
  /** 企业模型仅从企业源接入；不得读取历史本地/官方配置。 */
  readonly enterpriseManagedModels?: boolean;
  readonly enterpriseModelPort?: EnterpriseModelPort;
  readonly zcodeBuiltinFilePath: string;
  readonly zcodeBuiltinActiveFilePath?: string;
  readonly zcodeBuiltinRemote?: NodeProviderConfigRuntimeOptions["zcodeBuiltinRemote"];
  readonly zcodeBuiltinEnvironment?: NodeProviderConfigRuntimeOptions["zcodeBuiltinEnvironment"];
  readonly onZCodeBuiltinRefreshError?: (error: unknown) => void;
  readonly onPersonalConfigRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPersonalConfigPollingError?: (error: unknown) => void;
  readonly personalFilePath?: string;
  readonly personalPollingIntervalMs?: number | false;
  readonly readLegacyProviders?: () => Promise<readonly ModelProviderConfig[]>;
  readonly watch?: boolean;
}

/**
 * Services 装配层：提供 App 配置目录和已发布旧配置的一次性迁移入口。
 * 配置迁移保留 YZCode 用户的供应商数据，文件运行时由 @zcode/provider-node 唯一实现。
 */
export class ProviderConfigRuntime {
  readonly configService: NodeProviderConfigRuntime["configService"];
  readonly #runtime: NodeProviderConfigRuntime | undefined;
  readonly #enterpriseRepository: PersonalProviderConfigRepository | undefined;
  readonly #disposeEnterprise?: () => void;
  readonly enterpriseManagedModels: boolean;
  readonly #personalFilePath: string;

  constructor(options: ProviderConfigRuntimeOptions) {
    this.enterpriseManagedModels = options.enterpriseManagedModels === true;
    this.#personalFilePath =
      options.personalFilePath ?? join(getAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME);
    if (this.enterpriseManagedModels) {
      // 不能仅隐藏编辑页：同名旧 Provider 仍会携带本地 Key 进入执行 Registry。
      // 企业代理尚未接入时使用空只读源，且完全不构造文件读取/迁移/轮询运行时。
      const snapshot = {
        revision: "enterprise-managed",
        providers: ProviderConfigMap.empty(),
        models: ModelConfigRules.empty(),
      };
      this.#enterpriseRepository = {
        read: async () => snapshot,
        onDidChange: () => () => {},
        update: async () => {
          throw new Error("企业模式不允许设置本地 Provider 或 API Key。");
        },
      };
      if (options.enterpriseModelPort) {
        const repository = createEnterpriseProviderRepository(options.enterpriseModelPort);
        this.#enterpriseRepository = repository;
        this.#disposeEnterprise = () => repository.dispose();
      }
      this.configService = new ProviderConfigService({
        zcodeBuiltinSource: this.#enterpriseRepository,
        personalRepository: {
          read: async () => ({
            revision: "empty-personal",
            providers: ProviderConfigMap.empty(),
            models: ModelConfigRules.empty(),
          }),
          onDidChange: () => () => {},
          update: async () => {
            throw new Error("企业模型配置只读");
          },
        },
      });
      return;
    }
    const runtimeOptions: NodeProviderConfigRuntimeOptions = {
      zcodeBuiltinFilePath: options.zcodeBuiltinFilePath,
      zcodeBuiltinActiveFilePath: options.zcodeBuiltinActiveFilePath,
      zcodeBuiltinRemote: options.zcodeBuiltinRemote,
      zcodeBuiltinEnvironment: options.zcodeBuiltinEnvironment,
      onZCodeBuiltinRefreshError: options.onZCodeBuiltinRefreshError,
      onPersonalConfigRecovery: options.onPersonalConfigRecovery,
      onPersonalConfigPollingError: options.onPersonalConfigPollingError,
      personalFilePath:
        options.personalFilePath ?? join(getAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
      personalPollingIntervalMs: options.personalPollingIntervalMs,
      watch: options.watch,
      ...(options.readLegacyProviders
        ? {
            importLegacy: async () =>
              importLegacyPersonalProviderConfig({
                legacyProviders: await options.readLegacyProviders!(),
              }),
          }
        : {}),
    };
    this.#runtime = new NodeProviderConfigRuntime(runtimeOptions);
    this.configService = this.#runtime.configService;
  }

  start(): Promise<void> {
    return this.#runtime?.start() ?? Promise.resolve();
  }

  get personalRepository(): NodeProviderConfigRuntime["personalRepository"] {
    return this.#enterpriseRepository ?? this.#runtime!.personalRepository;
  }

  resolveZCodeBuiltinActiveFilePath(): Promise<string> {
    if (!this.#runtime) return Promise.reject(new Error("企业模式不提供本地模型配置文件。"));
    return this.#runtime.resolveZCodeBuiltinActiveFilePath();
  }

  async resolveAgentRuntimePaths(): Promise<{
    zcodeBuiltinFilePath: string;
    personalFilePath: string;
  }> {
    if (!this.enterpriseManagedModels)
      return {
        zcodeBuiltinFilePath: await this.resolveZCodeBuiltinActiveFilePath(),
        personalFilePath: this.#personalFilePath,
      };
    // Agent 仍需启动承接文件/终端等桌面能力，但不能从默认路径恢复历史模型配置。
    // 仅向它发布独立的空配置，不向子进程传递旧文件路径或密钥。
    const directory = join(dirname(this.#personalFilePath), "runtime", "enterprise-models");
    await mkdir(directory, { recursive: true });
    const paths = {
      zcodeBuiltinFilePath: join(directory, "builtin.json"),
      personalFilePath: join(directory, "personal.json"),
    };
    const personal = {
      revision: "enterprise-agent-empty",
      providers: ProviderConfigMap.empty(),
      models: ModelConfigRules.empty(),
    };
    await Promise.all([
      atomicWritePrivateTextFile(
        paths.personalFilePath,
        JSON.stringify(encodeProviderConfigFile(personal)),
      ),
      atomicWritePrivateTextFile(
        paths.zcodeBuiltinFilePath,
        serializeZCodeBuiltinRelease({
          schemaVersion: 1,
          revision: 0,
          config: {
            providers: ProviderConfigMap.empty(),
            providerTemplates: ProviderTemplateMap.empty(),
            modelConfigRules: ModelConfigRules.empty(),
          },
        }),
      ),
    ]);
    return paths;
  }

  refreshZCodeBuiltin(options?: { readonly force?: boolean }) {
    return this.#runtime?.refreshZCodeBuiltin(options) ?? Promise.resolve("skipped" as const);
  }

  onDidCheckZCodeBuiltin(listener: () => Promise<void>): () => void {
    return this.#runtime?.onDidCheckZCodeBuiltin(listener) ?? (() => {});
  }

  dispose(): void {
    this.#disposeEnterprise?.();
    if (this.#runtime) this.#runtime.dispose();
    else this.configService.dispose();
  }
}

export function createProviderConfigRuntime(
  options: ProviderConfigRuntimeOptions,
): ProviderConfigRuntime {
  return new ProviderConfigRuntime(options);
}
