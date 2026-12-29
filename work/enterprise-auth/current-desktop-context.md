# Architecture context: desktop-enterprise-auth
owner: desktop
managed: true
requires: enterprise-auth-protocol, shared, services
layers: adapters

## Files
- packages/desktop/src/enterprise-auth/module.ts
- packages/desktop/src/enterprise-auth/contract.example.ts
- packages/desktop/src/enterprise-auth/contract.ts
- public: packages/desktop/src/enterprise-auth/index.ts
- public: packages/desktop/src/enterprise-auth/contract.ts
- public: packages/desktop/src/enterprise-auth/preload.ts
- public: packages/desktop/src/enterprise-auth/hostBridge.ts

## Contract
### packages/desktop/src/enterprise-auth/CONTRACT.md

# Desktop enterprise authentication

Main is the single session owner. Network and credential mutations are serialized. A command epoch invalidates delayed login/refresh results after logout or a new login. Token and employee binding live in the OS keyring, without file fallback. Bootstrap cache is namespaced by server/userData and bound to employee id. Renderer receives only schema-validated configuration and monotonically revisioned state.

```mermaid
sequenceDiagram
  participant UI as Renderer gate
  participant Main as Session owner
  participant OS as OS keyring
  participant API as Enterprise API
  UI->>Main: getState / login
  Main->>OS: read / persist session
  Main->>API: auth/me, bootstrap
  Main-->>UI: ready or offline snapshot
  UI->>Main: logout (advance epoch, abort request)
  Main->>OS: delete session
  Main-->>UI: signed-out
  Main->>API: revoke with bounded in-memory retries
```

Ordinary provider API Keys are outside the migration key allowlist. Logout revocation can retry only in memory; once the process exits, the server must expire its unreachable session. Fixed build origin accepts HTTPS; loopback HTTP is development only. IPC denies guests/subframes. See doc/enterprise-auth-cutover.

The backend's current Desktop contract is the only supported enterprise resource shape. Main sends no schema negotiation header and rejects malformed bootstrap responses instead of treating them as empty directories. Model catalog and employee credentials are separate; Main installs them only when their config revisions match and keeps credentials in the OS keyring. MCP HTTP uses the published gateway URL; stdio uses an exact platform match and short-lived authorization. Resource 403 does not invalidate the employee session; 404/409 refresh the directory, and 503 schedules a retry. Agent profiles remain separate from the MCP directory and are checked against the authorized model/MCP snapshot before use.

`hostBridge.ts` is the secret-free Host entry; `bindEnterpriseModelGateway` binds request/pull/cancel operations to an authenticated utilityProcess, with per-Host handles, 64 KiB chunks, bounded concurrency and idle timeout. No Renderer IPC exposes this transport. Main returns sanitized errors; keys never enter Provider JSON. Host exit closes its gateway.


### packages/desktop/src/enterprise-auth/contract.ts

```ts
export type { EnterpriseAuthState, EnterpriseAuthPort } from "@zcode/shared/enterprise-auth";
export type { EnterpriseSessionStorage } from "./session.js";
```

## Direct dependency contracts
### packages/shared/src/enterprise-auth/contract.ts

```ts
import { z } from "zod";
import {
  enterpriseBootstrapSchema as currentEnterpriseBootstrapSchema,
  mcpServiceDirectorySchema,
  agentProfileDirectorySchema,
  stdioAuthorizationSchema,
  publishedModelSchema,
  modelCredentialsSchema,
  apiTypeSchema,
} from "@2945186447/enterprise-contracts";
export { mcpServiceDirectorySchema, agentProfileDirectorySchema, stdioAuthorizationSchema, publishedModelSchema, modelCredentialsSchema, apiTypeSchema };
export type EnterprisePublishedModel = z.infer<typeof publishedModelSchema>;
export type EnterpriseModelApiType = z.infer<typeof apiTypeSchema>;

// 登录与 /me 仅返回摘要，完整组织信息来自 bootstrap。
export const enterpriseEmployeeSchema = z.object({
  id: z.string().min(1), username: z.string().min(1), realName: z.string(),
});
export const enterpriseBootstrapSchema = currentEnterpriseBootstrapSchema.superRefine((bootstrap, context) => {
  const seen = new Set<string>();
  for (const [index, model] of bootstrap.modelCapabilities.entries()) {
    for (const apiType of model.apiTypes) {
      const key = JSON.stringify([model.model, apiType]);
      if (seen.has(key)) context.addIssue({code: "custom", path: ["modelCapabilities", index], message: "Duplicate model/protocol binding"});
      seen.add(key);
    }
  }
});
export type EnterpriseMcpService = z.infer<typeof mcpServiceDirectorySchema>;
export type EnterpriseAgentProfile = z.infer<typeof agentProfileDirectorySchema>;
export type EnterpriseStdioAuthorization = z.infer<typeof stdioAuthorizationSchema>;
export const enterpriseModelStateSchema = z.object({
  status: z.enum([
    "unavailable",
    "syncing",
    "ready",
    "not-configured",
    "empty-catalog",
    "offline",
    "invalid-config",
  ]),
  generation: z.number().int().nonnegative().safe(),
  configRevision: z.number().int().nonnegative().safe().nullable(),
  errorCode: z.string().nullable(),
});
export type EnterpriseModelState = z.infer<typeof enterpriseModelStateSchema>;
export interface EnterpriseModelSnapshot {
  employeeId: string;
  models: readonly EnterprisePublishedModel[];
  state: EnterpriseModelState;
  resources?: EnterpriseBootstrap;
  resourcesReady?: boolean;
}
export const enterpriseModelSnapshotSchema = z.object({
  employeeId: z.string(),
  models: z.array(publishedModelSchema),
  state: enterpriseModelStateSchema,
  resources: enterpriseBootstrapSchema.optional(),
  resourcesReady: z.boolean().optional(),
});
export const enterpriseModelOperationSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("snapshot") }).strict(),
  z
    .object({
      operation: z.literal("mcp-open"),
      handle: z.string().uuid(),
      mcpId: z.string().uuid(),
      generation: z.number().int().nonnegative().safe(),
      method: z.enum(["GET", "POST", "DELETE"]),
      body: z
        .string()
        .max(10 * 1024 * 1024)
        .optional(),
      headers: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      operation: z.literal("open"),
      handle: z.string().uuid(),
      modelId: z.string().uuid(),
      apiType: apiTypeSchema,
      generation: z.number().int().nonnegative().safe(),
      body: z.string().max(16 * 1024 * 1024),
    })
    .strict(),
  z.object({ operation: z.literal("read"), handle: z.string().uuid() }).strict(),
  z.object({ operation: z.literal("cancel"), handle: z.string().uuid() }).strict(),
]);
export type EnterpriseModelOperation = z.infer<typeof enterpriseModelOperationSchema>;
export const enterpriseModelReplySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("snapshot"), snapshot: enterpriseModelSnapshotSchema.nullable() }),
  z.object({
    kind: z.literal("opened"),
    handle: z.string().uuid(),
    status: z.number().int().min(200).max(599),
    contentType: z.string(),
    headers: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    kind: z.literal("chunk"),
    bytes: z.array(z.number().int().min(0).max(255)).max(65536),
    done: z.boolean(),
  }),
  z.object({ kind: z.literal("cancelled") }),
  z.object({
    kind: z.literal("error"),
    message: z.literal("Enterprise model transport unavailable"),
  }),
]);
export type EnterpriseModelReply = z.infer<typeof enterpriseModelReplySchema>;
export const enterpriseModelBridgeRequestSchema = z
  .object({
    type: z.literal("enterprise-model-request"),
    requestId: z.string().uuid(),
    input: enterpriseModelOperationSchema,
  })
  .strict();
export const enterpriseModelBridgeResponseSchema = z
  .object({
    type: z.literal("enterprise-model-response"),
    requestId: z.string().uuid(),
    result: enterpriseModelReplySchema,
  })
  .strict();
export type EnterpriseModelPort = (
  input: EnterpriseModelOperation,
) => Promise<EnterpriseModelReply>;
export const enterpriseLoginSchema = z
  .object({
    username: z.string().trim().min(1).max(128),
    password: z.string().min(1).max(4096),
  })
  .strict();
export type EnterpriseEmployee = z.infer<typeof enterpriseEmployeeSchema>;
export type EnterpriseBootstrap = z.infer<typeof enterpriseBootstrapSchema>;
export type EnterpriseLogin = z.infer<typeof enterpriseLoginSchema>;
/** Token 不进入投影；缓存不代表在线授权。revision 用于拒绝迟到的 IPC 快照。 */
export interface EnterpriseAuthState {
  revision: number;
  status: "loading" | "signed-out" | "ready" | "offline" | "unavailable";
  bootstrap: EnterpriseBootstrap | null;
  error: string | null;
  syncedAt: string | null;
  models?: EnterpriseModelState;
  mcpConnections?: Record<string, { status: "connecting" | "authorized" | "connected" | "failed" | "disconnected"; message?: string }>;
}
export interface EnterpriseAuthPort {
  getState(): Promise<EnterpriseAuthState>;
  login(input: EnterpriseLogin): Promise<EnterpriseAuthState>;
  logout(): Promise<EnterpriseAuthState>;
  retry(): Promise<EnterpriseAuthState>;
  connectMcp(id: string): Promise<EnterpriseAuthState>;
  disconnectMcp(id: string): Promise<EnterpriseAuthState>;
  onStateChanged(listener: (state: EnterpriseAuthState) => void): () => void;
}
export const EnterpriseAuthChannels = {
  state: "enterprise-auth:state",
  login: "enterprise-auth:login",
  logout: "enterprise-auth:logout",
  retry: "enterprise-auth:retry",
  changed: "enterprise-auth:changed",
  connectMcp: "enterprise-auth:mcp-connect",
  disconnectMcp: "enterprise-auth:mcp-disconnect",
} as const;
/** 官方账号迁移白名单；用户自填 provider API Key 不属于 OAuth key 空间。 */
export const OFFICIAL_OAUTH_CREDENTIAL_KEYS = [
  "oauth:active_provider",
  "oauth:login_attribution",
  "oauth:session_revision",
  "oauth:linked_bigmodel",
  "zcodejwttoken",
  ...["zai", "zai_cn", "bigmodel"].flatMap((id) => [
    `oauth:${id}:access_token`,
    `oauth:${id}:refresh_token`,
    `oauth:${id}:user_info`,
  ]),
] as const;
```

## Boundaries
- Cross-module imports must use declared requirements and public entrypoints.
- Add a contract example and document invariants before exposing a new capability.
- New source files must live inside a managed module (rule: unmanaged-new-file).
