import type { readLegacyZCodeConfigProviders } from "./contract.js";
export const noLegacyProviders: Awaited<ReturnType<typeof readLegacyZCodeConfigProviders>> = [];
