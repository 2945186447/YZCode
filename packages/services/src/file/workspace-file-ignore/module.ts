export const workspaceFileIgnoreModule = {
  id: "workspace-file-ignore",
  requires: ["services"],
  provides: ["workspace-file-ignore"],
  publicEntrypoints: ["contract.ts", "../workspaceFileIgnore.ts"],
} as const;
