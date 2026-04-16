import { contextBridge, ipcRenderer } from 'electron';
import { electronAPI } from '@electron-toolkit/preload';
import type { Project, ProjectCreateInput, ProjectUpdateInput } from '@shared/types';

/**
 * Renderer에 안전하게 노출되는 API.
 * 각 메서드는 IPC invoke 래퍼.
 */
const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
  project: {
    list: (): Promise<Project[]> => ipcRenderer.invoke('project:list'),
    get: (id: string): Promise<Project | null> => ipcRenderer.invoke('project:get', id),
    create: (input: ProjectCreateInput): Promise<Project> =>
      ipcRenderer.invoke('project:create', input),
    update: (id: string, patch: ProjectUpdateInput): Promise<Project | null> =>
      ipcRenderer.invoke('project:update', id, patch),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('project:delete', id)
  }
};

export type AppApi = typeof api;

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
