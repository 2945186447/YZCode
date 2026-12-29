/**
 * enterprise-auth-protocol 标准调用示例：agent 靠模仿写代码，这里放的就是该模仿的那份。
 */
import type { EnterpriseAuthPort } from "./contract.js";

export async function exampleEnterpriseAuthProtocol(
  port: EnterpriseAuthPort,
): Promise<string | null> {
  return (await port.getState()).bootstrap?.employee.realName ?? null;
}
