import { create } from 'zustand';
import type { Project, ProjectCreateInput, ProjectUpdateInput } from '@shared/types';

interface ProjectState {
  projects: Project[];
  activeId: string | null;
  loading: boolean;
  error: string | null;

  loadAll: () => Promise<void>;
  setActive: (id: string | null) => void;
  create: (input: ProjectCreateInput) => Promise<Project>;
  update: (id: string, patch: ProjectUpdateInput) => Promise<Project | null>;
  remove: (id: string) => Promise<void>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  activeId: null,
  loading: false,
  error: null,

  loadAll: async () => {
    set({ loading: true, error: null });
    try {
      const projects = await window.api.project.list();
      set((prev) => {
        const currentActive = prev.activeId;
        const stillExists = projects.some((p) => p.id === currentActive);
        return {
          projects,
          activeId: stillExists ? currentActive : projects[0]?.id ?? null,
          loading: false
        };
      });
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  setActive: (id) => set({ activeId: id }),

  create: async (input) => {
    const p = await window.api.project.create(input);
    await get().loadAll();
    set({ activeId: p.id });
    return p;
  },

  update: async (id, patch) => {
    const updated = await window.api.project.update(id, patch);
    await get().loadAll();
    return updated;
  },

  remove: async (id) => {
    await window.api.project.delete(id);
    await get().loadAll();
    const state = get();
    if (state.activeId === id) {
      set({ activeId: state.projects[0]?.id ?? null });
    }
  }
}));

export const selectActiveProject = (state: ProjectState): Project | null => {
  if (!state.activeId) return null;
  return state.projects.find((p) => p.id === state.activeId) ?? null;
};
