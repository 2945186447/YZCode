import type { useBrowserSitePermissions } from "./contract.js";
export const disabledSite: Parameters<typeof useBrowserSitePermissions> = [
  "https://example.invalid",
  false,
];
