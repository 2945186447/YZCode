import type { RemoteConnectionFlowOptions } from "./contract.js";
export type { RemoteConnectionFlowOptions } from "./contract.js";
import { useRemoteConnectionState } from "./useRemoteConnectionState.js";
import { useRemoteConnectionLifecycle } from "./useRemoteConnectionLifecycle.js";
import { useRemoteConnectionAttempt } from "./useRemoteConnectionAttempt.js";
import { useRemoteConnectionActions } from "./useRemoteConnectionActions.js";
import { useRemoteConnectionEntry } from "./useRemoteConnectionEntry.js";
import { useRemoteConnectionPresentation } from "./useRemoteConnectionPresentation.js";

export function useRemoteConnectionFlow(options: RemoteConnectionFlowOptions) {
  const state = useRemoteConnectionState(options);
  const lifecycle = useRemoteConnectionLifecycle(state);
  const attempt = useRemoteConnectionAttempt(state, lifecycle);
  const actions = useRemoteConnectionActions(state, lifecycle, attempt);
  const entry = useRemoteConnectionEntry(state, lifecycle, attempt);
  return useRemoteConnectionPresentation(state, lifecycle, attempt, actions, entry);
}
