import type { EnterpriseAuthPort } from "./contract.js";
export async function exampleEnterpriseAuthUi(port: EnterpriseAuthPort): Promise<boolean> {
  return (await port.getState()).status === "signed-out";
}
