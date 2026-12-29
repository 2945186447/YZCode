import type { EnterpriseAgentProfile, EnterpriseModelSnapshot } from "./contract.js";

/** 无秘密的目录投影；不可用条目仍可展示，但绝不进入可执行工具目录。 */
export function enterpriseAgentUnavailableReason(
  agent: EnterpriseAgentProfile,
  snapshot: EnterpriseModelSnapshot | null,
  reservedNames: readonly string[] = [],
): string | undefined {
  if (reservedNames.some((name) => name.toLowerCase() === agent.runtimeName.toLowerCase()))
    return "调用名称与本地、插件或内置智能体冲突";
  if (!snapshot?.resourcesReady) return "等待企业配置校验";
  if (snapshot.state.status !== "ready" || !snapshot.models.length) return "企业模型尚未就绪";
  if (
    agent.mcpPolicy.mode === "references" &&
    agent.mcpPolicy.references.some(
      (reference) =>
        !snapshot.resources?.mcpServices.some((service) => service.id === reference.mcpServiceId),
    )
  )
    return "引用的 MCP 已下线或未获授权";
  if (agent.modelPolicy.mode === "fixed") {
    const policy = agent.modelPolicy;
    const model = snapshot.models.find(
      (entry) => entry.id === policy.modelCatalogId && entry.apiTypes.includes(policy.apiType),
    );
    if (!model) return "指定模型或协议未获授权";
    const config = model.modelConfigByApiType?.[policy.apiType] ?? model.modelConfig;
    const level = policy.options.reasoningLevel;
    if (level && !config.optionSpecs?.reasoningLevel?.values?.includes(level))
      return "指定思考档位不可用";
    const maximum = config.optionSpecs?.maxOutputTokens?.max;
    if (policy.options.maxOutputTokens && (!maximum || policy.options.maxOutputTokens > maximum))
      return "输出上限超出模型能力";
  }
  return undefined;
}

export function projectEnterpriseAgents(snapshot: EnterpriseModelSnapshot | null) {
  return (snapshot?.resources?.agentProfiles ?? []).map((agent) => {
    const policy = agent.modelPolicy;
    const model =
      policy.mode === "fixed"
        ? snapshot?.models.find(
            (item) => item.id === policy.modelCatalogId && item.apiTypes.includes(policy.apiType),
          )
        : undefined;
    return {
      name: agent.runtimeName,
      description: `${agent.name}：${agent.description}`,
      source: "enterprise" as const,
      enterprisePolicy: agent,
      enterpriseEmployeeId: snapshot?.employeeId,
      unavailableReason: enterpriseAgentUnavailableReason(agent, snapshot),
      systemPrompt: agent.systemPrompt,
      injectAgentsMd: agent.injectAgentsMd,
      color: agent.color,
      background: agent.background,
      ...(agent.maxTurns === null ? {} : { maxTurns: agent.maxTurns }),
      ...(agent.permissionPolicy === "plan" ? { permissionMode: "plan" as const } : {}),
      ...(policy.mode === "fixed" && model
        ? {
            modelSelection: {
              providerId: `enterprise:${model.id}:${policy.apiType}`,
              modelId: model.model,
              ...(policy.options.reasoningLevel
                ? { options: { reasoningLevel: policy.options.reasoningLevel } }
                : {}),
            },
          }
        : {}),
      // 旧 runtime 的 [] 代表继承；执行边界还必须读取 enterprisePolicy 的显式 none。
      tools: ["*"],
    };
  });
}
