export const runtimeTelemetryModule = {
  id: "runtime-telemetry",
  requires: ["desktop", "shared", "services"],
  provides: ["runtime-telemetry"],
  publicEntrypoints: [
    "contract.ts",
    "../armsEventRedaction.ts",
    "../desktopZCodeDataSizeTelemetry.ts",
    "../processResourceSystemWindowAggregator.ts",
    "../../../../server/src/stdioDeviceMid.ts",
  ],
} as const;
