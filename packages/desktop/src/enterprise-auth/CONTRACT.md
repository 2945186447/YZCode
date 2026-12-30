# Desktop enterprise authentication

`getEnterpriseApiOrigin()` validates the build-time API origin shared by login and desktop updates. HTTP and HTTPS are supported for both development and packaged clients. HTTP sends login data and session tokens in cleartext. Manifest and startup policy checks are public, carry no employee credentials, and cannot inherit a runtime backend override.

## Managed stdio packages

Main reconciles cached packages against each verified online directory revision. Keep only ZIPs in the current employee and origin scope that match a published stdio service and its release in the validated artifact manifest. An online directory with no stdio services is sufficient to purge managed ZIPs, including on cold start. Offline snapshots, sign-out and failed manifest requests are not evidence of unpublication.

When a release disappears or changes, cancel obsolete downloads and prevent late writes from restoring its ZIP. Discard stale manifests and cleanup work after a newer directory arrives. A shared ZIP stays cached while another published service references it. Republishing a removed package downloads it again. These background operations never delay login or grant permission to launch a process.

When a verified online directory becomes ready, Main automatically connects enabled enterprise stdio services in the background. No settings page, Connect click or trust prompt is required. New and updated releases connect on directory refresh. Disconnect pauses the service for this login until the user reconnects. Offline state and revocation invalidate active and pending connections. Main still requires current enterprise authorization and verifies the package before execution. Personal MCP permissions are unchanged. Cache cleanup after a successful manifest removes obsolete ZIPs only in the active employee's cache. A rollback may redownload a removed ZIP.

Main owns the artifact cache under userData, scoped to the enterprise origin and employee. After a ready snapshot, Main may fetch the authorized package metadata and prefetch ZIPs asynchronously. Login and model synchronization never wait on this work. A failed prefetch does not block the automatic connection attempt. Main obtains short-lived authorization. Renewal must match the original service, execution revision, fingerprint and artifact. A cache entry grants no authority. For a JavaScript package, match the server origin and service-specific download path, verify size and SHA-256, then extract into a fresh private directory for each MCP session. Reject traversal, links, duplicates and oversized content. Keep the temporary working directory separate from the executable directory. Each stdio service has one ZIP for all desktops. Only manifest.json and index.cjs may appear at the ZIP root. The manifest name and version must match the authorization. Main spawns process.execPath in Electron Node mode with the fixed index.cjs entry and shell disabled. No install, external runtime, command, argument or environment setting is accepted. Validate identical packages on upgrade, rollback and revocation. Missing artifacts or missing cache support fail closed. No installed-command fallback or capability header is used.

Downloads for the same immutable artifact share one in-flight operation. Session cancellation aborts pending work. Recheck the current authorization after downloading and before starting a packaged process. A changed resource or package invalidates the attempt. Closing the session deletes extracted files. Main exposes only connection state to Renderer and Host. Authorized services enter the Host directory immediately. A process starts on the first MCP initialization and the connected state requires a successful handshake.

```mermaid
sequenceDiagram
  participant UI as Settings
  participant Main as EnterpriseSession
  participant API as Enterprise server
  participant MCP as Local process
  Main->>API: bootstrap
  Main-->>UI: ready
  Main->>API: background package manifest and cache fill
  Main->>Main: auto-connect enabled stdio entries
  Main->>API: service version authorization
  Main->>Main: check active connection attempt and execution policy
  Main->>Main: verify cached or downloaded ZIP
  Main->>API: confirm current release and authority
  Main->>MCP: initialize from private extraction
  MCP-->>Main: initialization result for the active attempt
  Main-->>UI: local connection state
  Main->>MCP: close on revoke or session change
```

Main owns connection state locally. Ignore callbacks from a replaced attempt or a previous login. Verify that initialization, requests, idle time beyond 30 seconds, failure and disconnect produce no device status requests. Keep authorization renewal and expiration independent of local connection notifications.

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

Ordinary provider API Keys are outside the migration key allowlist. Logout revocation can retry only in memory; once the process exits, the server must expire its unreachable session. IPC denies guests/subframes. See doc/enterprise-auth-cutover.

The backend's current Desktop contract is the only supported enterprise resource shape. Main sends no schema negotiation header and rejects malformed bootstrap responses instead of treating them as empty directories. Model catalog and employee credentials are separate; Main installs them only when their config revisions match and keeps credentials in the OS keyring. MCP HTTP uses the published gateway URL; stdio uses one JavaScript package and short-lived authorization. Resource 403 does not invalidate the employee session; 404/409 refresh the directory, and 503 schedules a retry. Agent profiles remain separate from the MCP directory and are checked against the authorized model/MCP snapshot before use.

`hostBridge.ts` is the secret-free Host entry; `bindEnterpriseModelGateway` binds request/pull/cancel operations to an authenticated utilityProcess, with per-Host handles, 64 KiB chunks, bounded concurrency and idle timeout. No Renderer IPC exposes this transport. Main returns sanitized errors; keys never enter Provider JSON. Host exit closes its gateway.

An enterprise MCP POST may wait for the complete stdio tool result before the response opens. Host and Main use the same 300-second ceiling for `mcp-open`. Ordinary model opens, snapshots, reads and cancellation keep the 120-second Host timeout. A tool's own shorter deadline and cancellation still apply.

```mermaid
sequenceDiagram
  participant CLI
  participant Host
  participant Main
  participant MCP
  CLI->>Host: mcp-open (tool deadline)
  Host->>Main: mcp-open (300 s ceiling)
  Main->>MCP: tools/call
  MCP-->>Main: result
  Main-->>Host: opened
  Host-->>CLI: opened, then bounded reads
```
