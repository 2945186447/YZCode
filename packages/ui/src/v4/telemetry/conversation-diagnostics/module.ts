export const conversationDiagnosticsUiModule = {
  id: "conversation-diagnostics-ui",
  requires: ["ui", "shared"],
  provides: ["conversation-diagnostics-ui"],
  publicEntrypoints: [
    "contract.ts",
    "../../../lib/chatErrorAttribution.ts",
    "../useSessionOpenArmsTelemetry.ts",
  ],
} as const;
