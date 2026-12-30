import type { materializeWorkflowArtifactFile } from "./contract.js";
export type LocalArtifact = Awaited<ReturnType<typeof materializeWorkflowArtifactFile>>;
