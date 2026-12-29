export type { EnterpriseAuthState, EnterpriseAuthPort } from "@zcode/shared/enterprise-auth";
import type { EnterpriseBootstrap } from "@zcode/shared/enterprise-auth";

export interface EnterpriseSessionStorage {
  readSession(): Promise<{ token: string; employeeId: string } | null>;
  saveSession(session: { token: string; employeeId: string }): Promise<void>;
  clearSession(): Promise<void>;
  readCache(
    employeeId: string,
  ): Promise<{ bootstrap: EnterpriseBootstrap; syncedAt: string } | null>;
  saveCache(bootstrap: EnterpriseBootstrap, syncedAt: string): Promise<void>;
  clearCache(): Promise<void>;
  saveModelCredential(
    employeeId: string,
    credential: { apiKey: string; baseUrl: string; configRevision: number },
  ): Promise<void>;
  clearModelCredential(employeeId: string): Promise<void>;
}

export interface EnterpriseSessionOptions {
  baseUrl: string;
  storage: EnterpriseSessionStorage;
  device: { deviceName: string; platform: string; desktopVersion: string };
  fetch?: typeof fetch;
  pollMs?: number;
  stdio?: {
    root: string;
    platform: string;
    arch: string;
    trust(config: { command: string; args: string[]; fingerprint: string }): Promise<boolean>;
  };
}
