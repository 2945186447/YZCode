import type { Page } from "playwright-core";

/** Mobile remote-control E2E helpers were retired with the product surface. */
export async function obtainUnreadPairingUrl(): Promise<string> {
  throw new Error("Web remote control E2E is retired");
}

export async function showMobileTaskHome(_page: Page): Promise<void> {
  throw new Error("Web remote control E2E is retired");
}

export async function waitMobileTaskView(): Promise<void> {
  throw new Error("Web remote control E2E is retired");
}
