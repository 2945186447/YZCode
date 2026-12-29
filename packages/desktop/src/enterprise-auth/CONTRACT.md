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
