import type { useWorkspaceFileSearchFilterEntries } from "./contract.js";
export const filterOptions: Parameters<typeof useWorkspaceFileSearchFilterEntries>[2] = {
  limit: 20,
  requireQuery: true,
};
