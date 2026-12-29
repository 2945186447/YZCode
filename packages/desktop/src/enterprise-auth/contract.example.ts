import type { EnterpriseAuthPort } from "./contract.js";
export async function exampleDesktopEnterpriseAuth(port: EnterpriseAuthPort): Promise<boolean> {
  return (await port.getState()).status === "ready";
}
