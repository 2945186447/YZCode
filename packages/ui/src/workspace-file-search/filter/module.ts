export const workspaceFileSearchModule = {
  id: "workspace-file-search",
  requires: ["ui", "shared"],
  provides: ["workspace-file-search"],
  publicEntrypoints: [
    "contract.ts",
    "../useWorkspaceFileSearchFilter.ts",
    "../workspaceFileSearchFilterBackend.ts",
  ],
} as const;
