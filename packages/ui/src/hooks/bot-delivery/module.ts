export const botDeliveryUiModule = {
  id: "bot-delivery-ui",
  requires: ["shared", "ui"],
  provides: ["bot-delivery-ui"],
  publicEntrypoints: ["contract.ts", "../useBotBoundGroups.ts", "../useBotPrivateDeliveryRetry.ts"],
} as const;
