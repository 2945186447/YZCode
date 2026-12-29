import type { ipcRenderer } from "electron";
import {
  EnterpriseAuthChannels,
  type EnterpriseAuthPort,
  type EnterpriseAuthState,
} from "@zcode/shared/enterprise-auth";
export function createEnterpriseAuthBridge(
  ipc: Pick<typeof ipcRenderer, "invoke" | "on" | "removeListener">,
): EnterpriseAuthPort {
  return {
    getState: () => ipc.invoke(EnterpriseAuthChannels.state),
    login: (input) => ipc.invoke(EnterpriseAuthChannels.login, input),
    logout: () => ipc.invoke(EnterpriseAuthChannels.logout),
    retry: () => ipc.invoke(EnterpriseAuthChannels.retry),
    connectMcp: (id) => ipc.invoke(EnterpriseAuthChannels.connectMcp, id),
    disconnectMcp: (id) => ipc.invoke(EnterpriseAuthChannels.disconnectMcp, id),
    onStateChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, state: EnterpriseAuthState) =>
        listener(state);
      ipc.on(EnterpriseAuthChannels.changed, handler);
      return () => ipc.removeListener(EnterpriseAuthChannels.changed, handler);
    },
  };
}
