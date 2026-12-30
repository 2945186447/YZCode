import { buildWorkspaceFileSearchIgnoreTemplate } from "./contract.js";
export const withBuildDirectory = () => buildWorkspaceFileSearchIgnoreTemplate("build/\n");
