import { contextBridge, ipcRenderer } from 'electron';
import { electronAPI } from '@electron-toolkit/preload';

// 앱 고유 API (Phase 5+에서 확장)
const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version')
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI);
    contextBridge.exposeInMainWorld('api', api);
  } catch (error) {
    console.error(error);
  }
} else {
  // @ts-ignore (context isolation disabled fallback)
  window.electron = electronAPI;
  // @ts-ignore
  window.api = api;
}
