export const workflowArtifactExportModule = {
  id: "workflow-artifact-export",
  requires: ["services", "shared"],
  provides: ["workflow-artifact-export"],
  publicEntrypoints: ["contract.ts", "../workflowArtifactFile.ts"],
} as const;
