/**
 * enterprise-auth-protocol 标准调用示例：agent 靠模仿写代码，这里放的就是该模仿的那份。
 */
import { mcpArtifactManifestSchema, type EnterpriseAuthPort } from "./contract.js";

export function exampleArtifactVersions(data: unknown) {
  return mcpArtifactManifestSchema.parse(data).map(({ mcpId, version, artifact }) => ({
    mcpId,
    serviceVersion: version,
    packageVersion: artifact.version,
  }));
}

export async function exampleEnterpriseAuthProtocol(
  port: EnterpriseAuthPort,
): Promise<string | null> {
  return (await port.getState()).bootstrap?.employee.realName ?? null;
}
