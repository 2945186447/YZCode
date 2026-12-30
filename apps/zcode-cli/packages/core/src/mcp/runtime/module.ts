export const mcpRuntimeModule = {
  id: "mcp-runtime",
  requires: [
    "zcode-cli",
    "shared",
    "plugin-discovery",
    "live-config-watch",
    "plugin-host-queries",
    "enterprise-auth-protocol",
  ],
  provides: ["mcp-runtime"],
  publicEntrypoints: ["../../../../bootstrap/src/zcode-protocol-v4/mcp-elicitation.ts","contract.ts", "session.ts"],
} as const;
