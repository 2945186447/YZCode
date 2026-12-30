export const desktopCuaIndicatorModule = {
  id: "desktop-cua-indicator",
  requires: ["shared"],
  provides: ["desktop-cua-indicator"],
  publicEntrypoints: ["contract.ts", "../windowsCuaOperationIndicatorContent.ts"],
} as const;
