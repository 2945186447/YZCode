import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  SHARED_ZCODE_CREDENTIAL_KEYS,
  createSharedZCodeCredentialStore,
} from "@zcode/adapters/auth";
import { BUILTIN_MODEL_PROVIDER_IDS } from "@zcode/shared";
import { acquireFileLock, atomicWritePrivateTextFile, withFileLock } from "@zcode/shared/node";
import {
  standaloneAccountIdentityCredentialKey,
  standaloneAccountAuthSourceCredentialKey,
  standaloneAccountProviderCredentialKey,
} from "../src/app/standalone-account-provider-runtime.js";
import {
  configureCodingPlanApiKey,
  hasConfiguredStandaloneCodingPlan,
  loginZCodeCli,
  logoutZCodeCli,
} from "../src/auth-login.js";

const TEST_ENV = {
  ZCODE_CREDENTIAL_SECRET: "bootstrap-test-secret",
  ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: fileURLToPath(
    new URL("../../../../../config/provider/zcode-builtin.json", import.meta.url),
  ),
};

describe("YZCode CLI login", () => {
  it.each(["zai", "bigmodel"] as const)("%s official OAuth is retired before IO", async (providerId) => {
    const request = vi.fn();
    const openBrowser = vi.fn();
    await expect(loginZCodeCli({providerId, httpClient: {request}, openBrowser})).rejects.toMatchObject({
      code: "auth_failed", message: expect.stringContaining("retired"),
    });
    expect(request).not.toHaveBeenCalled();
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it("没有任何 Standalone 账号凭据时不会误报已配置 Coding Plan", async () => {
    const dir = await mkdtemp(join(tmpdir(), "zcode-no-login-"));
    const credentialStore = createSharedZCodeCredentialStore({
      baseDir: dir,
      env: TEST_ENV,
    });
    try {
      await expect(
        hasConfiguredStandaloneCodingPlan({ credentialStore, env: TEST_ENV }),
      ).resolves.toBe(false);
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it("clears shared ZAI credentials and standalone account access on logout", async () => {
    const dir = await mkdtemp(join(tmpdir(), "zcode-logout-"));
    const credentialStore = createSharedZCodeCredentialStore({
      baseDir: dir,
      env: TEST_ENV,
    });

    try {
      await credentialStore.saveZaiLoginCredentials({
        accessToken: "zai-access-token",
        jwtToken: "jwt-token",
        user: {
          user_id: "u_1",
        },
      });
      const accountProviderCredentialKey = standaloneAccountProviderCredentialKey({
        providerId: BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan,
        accountIdentity: "u_1",
      });
      await credentialStore.saveMany({
        [standaloneAccountIdentityCredentialKey(
          BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan,
        )]: "u_1",
        [standaloneAccountAuthSourceCredentialKey(
          BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan,
        )]: "manual",
        [accountProviderCredentialKey]: "coding-plan-key",
      });

      const result = await logoutZCodeCli({ credentialStore, env: TEST_ENV });

      expect(result.credentialsPath).toBe(credentialStore.filePath);
      expect(await credentialStore.load(SHARED_ZCODE_CREDENTIAL_KEYS.zaiAccessToken)).toBeNull();
      expect(await credentialStore.load(SHARED_ZCODE_CREDENTIAL_KEYS.activeProvider)).toBeNull();
      expect(
        await credentialStore.load(
          standaloneAccountIdentityCredentialKey(
            BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan,
          ),
        ),
      ).toBeNull();
      expect(await credentialStore.load(accountProviderCredentialKey)).toBeNull();
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it.each(["oauth", undefined])("退出不解密来源为 %s 的历史旧 Key", async (source) => {
    const dir = await mkdtemp(join(tmpdir(), "zcode-logout-legacy-"));
    const credentialStore = createSharedZCodeCredentialStore({ baseDir: dir, env: TEST_ENV });
    const providerId = BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan;
    const legacyKey = standaloneAccountProviderCredentialKey({
      providerId,
      accountIdentity: "user",
    });
    try {
      await credentialStore.saveMany({
        [SHARED_ZCODE_CREDENTIAL_KEYS.zaiAccessToken]: "valid-oauth",
        [standaloneAccountIdentityCredentialKey(providerId)]: "user",
        ...(source ? { [standaloneAccountAuthSourceCredentialKey(providerId)]: source } : {}),
      });
      const raw = JSON.parse(await readFile(credentialStore.filePath, "utf8"));
      raw[legacyKey] = "enc:v1:broken-legacy-key";
      await writeFile(credentialStore.filePath, JSON.stringify(raw));
      await expect(logoutZCodeCli({ credentialStore, env: TEST_ENV })).resolves.toMatchObject({
        credentialsPath: credentialStore.filePath,
      });
      expect(await credentialStore.load(SHARED_ZCODE_CREDENTIAL_KEYS.zaiAccessToken)).toBeNull();
      expect(
        await credentialStore.load(standaloneAccountIdentityCredentialKey(providerId)),
      ).toBeNull();
      expect(JSON.parse(await readFile(credentialStore.filePath, "utf8"))[legacyKey]).toBe(
        raw[legacyKey],
      );
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it("manual Coding Plan API Key uses the same Account Access and Selection facts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "zcode-api-key-login-"));
    const credentialStore = createSharedZCodeCredentialStore({
      baseDir: join(dir, "home"),
      env: TEST_ENV,
    });
    const personalProviderConfigPath = join(dir, "provider_config.json");
    const zcodeBuiltinProviderConfigPath = join(dir, "zcode-builtin.json");
    const configuredProviderId = "configured-bigmodel-individual";
    await writeFile(
      zcodeBuiltinProviderConfigPath,
      JSON.stringify({
        schemaVersion: 1,
        revision: 1,
        config: {
          providerConfigRules: {
            templateRules: [],
            providerRules: [
              {
                providerId: configuredProviderId,
                config: {
                  group: "bigmodel-family",
                  builtinModelIds: ["model-from-config"],
                  access: {
                    type: "zhipu-account",
                    accountType: "bigmodel",
                    mode: "individual-coding-plan",
                  },
                },
              },
            ],
          },
          modelConfigRules: {
            modelRules: [],
            modelApiRules: [],
            providerSiteRules: [],
            templateModelRules: [],
            builtinProviderModelRules: [],
          },
        },
      }),
    );

    try {
      const result = await configureCodingPlanApiKey({
        apiKey: "manual-key",
        credentialStore,
        env: {
          ...TEST_ENV,
          ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: zcodeBuiltinProviderConfigPath,
        },
        personalProviderConfigPath,
        providerId: "bigmodel",
      });

      expect(result).toEqual({
        configPath: personalProviderConfigPath,
        model: `${configuredProviderId}/model-from-config`,
        providerId: "bigmodel",
      });
      await expect(
        hasConfiguredStandaloneCodingPlan({
          credentialStore,
          env: {
            ...TEST_ENV,
            ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: zcodeBuiltinProviderConfigPath,
          },
        }),
      ).resolves.toBe(true);
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  for (const providerId of ["zai", "bigmodel"] as const) {
    for (const pauseAt of ["credential-lock", "config-lock"] as const) {
      it(`${providerId} API Key 登录在 ${pauseAt} 期间恢复后不得提交旧凭据或默认配置`, async () => {
        const dir = await mkdtemp(join(tmpdir(), "zcode-manual-login-recovery-"));
        const credentialStore = createSharedZCodeCredentialStore({ baseDir: dir, env: TEST_ENV });
        const personalProviderConfigPath = join(dir, "provider_config.json");
        const original = JSON.stringify({
          schemaVersion: 1,
          config: {
            providerConfigRules: { providerRules: [] },
            modelConfigRules: { providerModelRules: [], manualProviderModelRules: [] },
          },
        });
        let entered!: () => void;
        const waiting = new Promise<void>((resolve) => {
          entered = resolve;
        });
        const capture = credentialStore.captureRecoveryGuard.bind(credentialStore);
        credentialStore.captureRecoveryGuard = async () => {
          const guard = await capture();
          if (pauseAt === "credential-lock") entered();
          return guard;
        };
        let observing = false;
        const stop = credentialStore.onDidChange?.(() => {
          if (observing && pauseAt === "config-lock") entered();
        });
        let unlock: (() => Promise<void>) | undefined;
        try {
          await credentialStore.save("before", "old-value");
          await writeFile(personalProviderConfigPath, original);
          unlock = await acquireFileLock(
            pauseAt === "credential-lock" ? credentialStore.filePath : personalProviderConfigPath,
            [],
            0,
            10000,
          );
          observing = true;
          const options = {
            providerId,
            apiKey: "synthetic-api-key",
            credentialStore,
            env: TEST_ENV,
            personalProviderConfigPath,
          };
          const pending = configureCodingPlanApiKey(options).then(
            (result) => ({ result }),
            (error: unknown) => ({ error }),
          );
          // 配置等待由实际凭据保存确认；凭据等待由实际 guard 捕获确认，不靠睡眠猜测。
          await waiting;
          if (pauseAt === "credential-lock") {
            await atomicWritePrivateTextFile(
              `${credentialStore.filePath}.recovery-generation`,
              "recovered",
            );
            await atomicWritePrivateTextFile(credentialStore.filePath, "{}");
          } else {
            await withFileLock(credentialStore.filePath, async () => {
              await atomicWritePrivateTextFile(
                `${credentialStore.filePath}.recovery-generation`,
                "recovered",
              );
              await atomicWritePrivateTextFile(credentialStore.filePath, "{}");
            });
          }
          await unlock();
          unlock = undefined;
          expect(await pending).toMatchObject({
            error: { code: "ZCODE_CREDENTIAL_STORE_CHANGED" },
          });
          expect(await readFile(credentialStore.filePath, "utf8")).toBe("{}");
          expect(await readFile(personalProviderConfigPath, "utf8")).toBe(original);
          await expect(configureCodingPlanApiKey(options)).resolves.toMatchObject({ providerId });
          expect(await readFile(personalProviderConfigPath, "utf8")).not.toBe(original);
        } finally {
          stop?.();
          await unlock?.();
          await rm(dir, { recursive: true, force: true });
        }
      });
    }
    for (const pauseAt of ["init", "poll", "business", "material", "config-lock"] as const) {
      if (pauseAt === "business" && providerId !== "zai") continue;
    }
  }
});
