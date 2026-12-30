# Enterprise authentication protocol

Each stdio service references one universal ZIP. Main requests authorization with expectedVersion. The artifact includes id, name, version, sizeBytes, sha256, format and downloadUrl. The employee-scoped prefetch list has no platform selector. The ZIP contains manifest.json (name, version, optional entry fixed to index.cjs) and the bundled index.cjs. Bootstrap, status and authorization contain no platform configuration IDs or launch commands.

Desktop Main owns the employee session and enterprise resource snapshot. Renderer consumes revisioned state and sends login/logout/retry commands through IPlatformService. No command returns an employee Token. Offline permits cached UI entry, never authorizes invocation. A 401 revokes the local session; backend or configuration failures preserve the last valid snapshot for display.

The Desktop bootstrap contract has no schema-version fields or negotiation header. Its MCP and agent directories are separate and validated as one atomic snapshot. Model readiness is projected separately from employee identity; model credentials remain Main-only and are applied only when their config revision matches bootstrap. HTTP MCP uses the published gateway URL with the employee Token injected by Main. stdio MCP requires per-connection authorization and a verified JavaScript package. Agent profile references are checked against this same authorized snapshot before use.

Model, MCP and agent directory entries do not contain `sortOrder`. Desktop preserves the API array order and uses the current enterprise-contracts package directly, with no default injection, legacy conversion or schema-version branch. Strict schemas reject the removed field. Integration smoke fixtures omit it for HTTP MCP, stdio MCP, model and agent directories.

The secret-free Host snapshot includes `availableMcpServiceIds`, derived by Main from enabled HTTP services and locally authorized stdio services while the employee session is ready. The common Host message validator accepts the same strict `enterprise-model-request` schema as the gateway. Only the gateway handles the request. Chat reads this projection immediately on startup. Sources using the same local bridge port share one 30-second timer and any pending request. Each source independently merges the projection with file/plugin configuration and notifies its session owner on changes. A failed read removes the enterprise projection; it does not authorize from cached display state. Closing a source rejects late updates. Closing the last source on the port clears the timer.

```mermaid
sequenceDiagram
  participant Main as EnterpriseSession owner
  participant Source as Chat MCP configuration source
  participant Session as Existing MCP session owner
  Source->>Main: snapshot (startup / shared 30s local refresh)
  Main-->>Source: resources + available MCP IDs (no credentials)
  Source-->>Session: changed merged configuration
  Session->>Main: connect via existing MCP bridge
  Main->>Main: validate current employee and authorization
```
