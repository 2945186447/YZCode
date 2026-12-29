from pathlib import Path
p=Path('packages/shared/src/enterprise-auth/contract.ts')
s=p.read_text(encoding='utf-8');start=s.index('export const enterpriseEmployeeSchema');end=s.index('export const enterpriseModelStateSchema')
s=s[:start]+'''// 登录与 /me 仅返回摘要，完整组织信息来自 bootstrap。
export const enterpriseEmployeeSchema = z.object({
  id: z.string().min(1), username: z.string().min(1), realName: z.string(),
});
export const enterpriseBootstrapSchema = enterpriseBootstrapV3Schema.superRefine((bootstrap, context) => {
  const seen = new Set<string>();
  for (const [index, model] of bootstrap.modelCapabilities.entries()) {
    for (const apiType of model.apiTypes) {
      const key = JSON.stringify([model.model, apiType]);
      if (seen.has(key)) context.addIssue({code: "custom", path: ["modelCapabilities", index], message: "Duplicate model/protocol binding"});
      seen.add(key);
    }
  }
});
export type EnterpriseMcpService = z.infer<typeof mcpServiceDirectorySchema>;
export type EnterpriseAgentProfile = z.infer<typeof agentProfileDirectorySchema>;
export type EnterpriseStdioAuthorization = z.infer<typeof stdioAuthorizationV3Schema>;
''' + s[end:]
s=s.replace('  state: EnterpriseModelState;', '  state: EnterpriseModelState;\n  resources?: EnterpriseBootstrap;\n  resourcesReady?: boolean;'.replace('\n',chr(10)));s=s.replace('  state: enterpriseModelStateSchema,','  state: enterpriseModelStateSchema,\n  resources: enterpriseBootstrapSchema.optional(),\n  resourcesReady: z.boolean().optional(),'.replace('\n',chr(10)));p.write_text(s,encoding='utf-8')
p=Path('packages/desktop/src/enterprise-auth/session.ts');s=p.read_text(encoding='utf-8')
s=s.replace('...(token ? { Authorization:', '...(path === "bootstrap" ? { "X-YZCode-Bootstrap-Schema": "3" } : {}),\n            ...(token ? { Authorization:'.replace('\n',chr(10)))
s=s.replace('me.employee.id !== this.employeeId || me.employee.status === "disabled"','me.employee.id !== this.employeeId').replace('bootstrap?.mcpAgents.find','bootstrap?.mcpServices.find')
s=s.replace('      state: this.state.models ?? this.modelState("unavailable"),','      state: this.state.models ?? this.modelState("unavailable"),\n      resources: bootstrap,\n      resourcesReady: this.state.status === "ready",'.replace('\n',chr(10)))
s=s.replace('`当前版本不支持企业模型配置，请升级 YZCode${error.minimumVersion ? ` 至 ${error.minimumVersion} 或更高版本` : ""}。`','error.errorCode === "BOOTSTRAP_SCHEMA_NOT_ENABLED"\n              ? "企业后台尚未启用资源目录 v3，请管理员配置 DESKTOP_BOOTSTRAP_V3_MIN_VERSION 并重启后端。"\n              : `企业配置协议暂不兼容（${error.errorCode ?? "DESKTOP_VERSION_UNSUPPORTED"}），请升级 YZCode${error.minimumVersion ? ` 至 ${error.minimumVersion} 或更高版本` : ""}。`'.replace('\n',chr(10)))
s=s.replace(': hasUsableBootstrap\n              ?'.replace('\n',chr(10)), ': error instanceof z.ZodError\n              ? "企业配置校验失败（目录 v3），请管理员检查发布配置与客户端契约版本。"\n              : hasUsableBootstrap\n              ?'.replace('\n',chr(10)))
s=s.replace('    const token = this.token;\n    const epoch = this.epoch;\n    const headers = new Headers({'.replace('\n',chr(10)), '    const gatewayUrl = new URL(`/api/desktop/mcp-services/${entry.id}/mcp`, this.options.baseUrl);\n    if (new URL(entry.gatewayUrl).href !== gatewayUrl.href) throw new Error("Enterprise MCP gateway mismatch");\n    const token = this.token;\n    const epoch = this.epoch;\n    const generation = this.generation;\n    const headers = new Headers({'.replace('\n',chr(10)))
s=s.replace('      `${this.options.baseUrl}/api/desktop/mcp-services/${input.mcpId}/mcp`,','      gatewayUrl,')
s=s.replace('    if (epoch !== this.epoch) {\n      await response.body?.cancel();'.replace('\n',chr(10)),'    if (epoch !== this.epoch || generation !== this.generation || this.state.status !== "ready") {\n      await response.body?.cancel();'.replace('\n',chr(10)))
p.write_text(s,encoding='utf-8')
p=Path('packages/desktop/src/enterprise-auth/storage.ts');s=p.read_text(encoding='utf-8').replace('schemaVersion: z.literal(1)','schemaVersion: z.literal(3)').replace('enterprise-bootstrap-${scope.slice(0, 16)}','enterprise-bootstrap-v3-${scope.slice(0, 16)}').replace('schemaVersion: 1','schemaVersion: 3');p.write_text(s,encoding='utf-8')
for f in ['packages/ui/src/enterprise-auth/EnterpriseAuthGate.tsx','packages/ui/src/enterprise-auth/EnterpriseModelSettings.tsx']:
 p=Path(f);s=p.read_text(encoding='utf-8').replace('.mcpAgents','.mcpServices');p.write_text(s,encoding='utf-8')
