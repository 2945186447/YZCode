export const providerRuleSchemaModule = {
  id: "provider-rule-schema",
  requires: ["shared", "provider"],
  provides: ["provider-rule-schema"],
  publicEntrypoints: ["contract.ts", "../rule-data-schema.ts"],
} as const;
