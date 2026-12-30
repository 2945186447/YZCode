export const legacyProviderImportModule = {
  id: "legacy-provider-import",
  requires: ["services", "provider", "shared"],
  provides: ["legacy-provider-import"],
  publicEntrypoints: [
    "contract.ts",
    "../legacyModelProviderSerialized.ts",
    "../legacyPersonalProviderConfigImporter.ts",
    "../legacyZCodeConfigProviderReader.ts",
  ],
} as const;
