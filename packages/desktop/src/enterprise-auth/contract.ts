export type { EnterpriseAuthState, EnterpriseAuthPort } from "@zcode/shared/enterprise-auth";
import type { EnterpriseBootstrap } from "@zcode/shared/enterprise-auth";

// stdio 在工具完成后才返回响应头，Host 与 Main 必须共用同一请求上限。
export const ENTERPRISE_MCP_REQUEST_TIMEOUT_MS = 300_000;

export interface EnterpriseModelCredential {
  apiKey: string;
  baseUrl: string;
  configRevision: number;
}

export interface EnterpriseSessionStorage {
  readSession(): Promise<{ token: string; employeeId: string } | null>;
  saveSession(session: { token: string; employeeId: string }): Promise<void>;
  clearSession(): Promise<void>;
  readCache(
    employeeId: string,
  ): Promise<{ bootstrap: EnterpriseBootstrap; syncedAt: string } | null>;
  saveCache(bootstrap: EnterpriseBootstrap, syncedAt: string): Promise<void>;
  clearCache(): Promise<void>;
  saveModelCredential(employeeId: string, credential: EnterpriseModelCredential): Promise<void>;
  clearModelCredential(employeeId: string): Promise<void>;
}

export interface EnterpriseSessionOptions {
  baseUrl: string;
  storage: EnterpriseSessionStorage;
  device: { deviceName: string; platform: string; desktopVersion: string };
  fetch?: typeof fetch;
  timeoutMs?: number;
  pollMs?: number;
  retryMs?: number;
  stdio?: {
    root: string;
    artifactCacheRoot: string;
  };
}
