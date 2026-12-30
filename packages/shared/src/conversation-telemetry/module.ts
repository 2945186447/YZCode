export const moduleDefinition = {
  id: "conversation-telemetry-engine",
  requires: ["shared"],
  provides: ["conversation-telemetry-engine"],
  publicEntrypoints: [
    "../telemetryRedaction.ts",
    "index.ts",
    "contract.ts",
    "messageTelemetry.ts",
    "providerTelemetryIdentity.ts",
    "remoteTelemetryEvent.ts",
  ],
} as const;
