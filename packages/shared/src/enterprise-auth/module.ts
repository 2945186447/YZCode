/**
 * enterprise-auth-protocol 模块清单（architecture-governance managed 模块）。
 * 层：contract。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const enterpriseAuthProtocolModule = {
  id: "enterprise-auth-protocol",
  requires: [],
  provides: ["enterprise-auth-protocol"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
