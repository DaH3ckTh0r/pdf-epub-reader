import { create } from 'zustand';

// The reader's bottom panel (VS Code's "Panel"): a strip under the book, between
// the sidebar and the Notebook, that holds the Book Details tab.
interface PanelState {
  panelHeight: string;
  isPanelVisible: boolean;
  getPanelHeight: () => string;
  setPanelHeight: (height: string) => void;
  setPanelVisible: (visible: boolean) => void;
  togglePanel: () => void;
}

export const usePanelStore = create<PanelState>((set, get) => ({
  panelHeight: '',
  isPanelVisible: false,
  getPanelHeight: () => get().panelHeight,
  setPanelHeight: (height: string) => set({ panelHeight: height }),
  setPanelVisible: (visible: boolean) => set({ isPanelVisible: visible }),
  togglePanel: () => set((state) => ({ isPanelVisible: !state.isPanelVisible })),
}));
