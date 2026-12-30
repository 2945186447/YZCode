export const browserSitePermissionsModule = {
  id: "browser-site-permissions",
  requires: ["shared", "ui"],
  provides: ["browser-site-permissions"],
  publicEntrypoints: ["contract.ts", "../useBrowserSitePermissions.ts"],
} as const;
