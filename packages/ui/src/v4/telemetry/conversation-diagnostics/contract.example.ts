import type { resolveTelemetryAttribution } from "./contract.js";
export const unknownFailure: ReturnType<typeof resolveTelemetryAttribution> = {
  errorSource: "",
  failureReason: "unknown",
};
