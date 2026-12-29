import {contextBridge,ipcRenderer} from 'electron';
import {createEnterpriseAuthBridge} from '../../packages/desktop/src/enterprise-auth/preload.ts';
contextBridge.exposeInMainWorld('fixtureAuth',createEnterpriseAuthBridge(ipcRenderer));
contextBridge.exposeInMainWorld('fixtureControl',(mode)=>ipcRenderer.invoke('fixture:mode',mode));
