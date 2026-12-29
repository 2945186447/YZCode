# Enterprise login gate

Gate renders the enterprise login form before mounting RootInner. It owns only the UI projection and transient password field. Main owns authentication truth; an IPC snapshot revision guards late reads. This module accesses OS and network only through IPlatformService. Official credential migration deletes an explicit key allowlist without reading or logging secret values. Provider API Key keys are excluded. Offline can render cached configuration but must block new model calls.

Desktop configuration is enterprise managed. Model settings show only models and never mount local Provider editors. Model selections project only enterprise-managed bindings from the actual Host Registry; current Main model readiness gates sending. Historical local credentials cannot be reused even when IDs match enterprise capabilities.

Enterprise MCP metadata is shown as a group inside the existing MCP server page, after Installed and before plugin groups. Rows reuse settings list geometry and show name, backend description, and runtime status. Missing status means pending, never connected. Main injects the employee token into the published HTTP MCP gateway URL; UI stores only synthetic catalog references. stdio MCP uses exact platform matches, short-lived Main-owned authorization, and local trust. No raw token in bootstrap, store, IPC or ordinary configuration.
