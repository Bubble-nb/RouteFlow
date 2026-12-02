import { create } from "zustand";

interface AppState {
  lastRequestId: string | null;
  setLastRequestId: (requestId: string | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  lastRequestId: null,
  setLastRequestId: (lastRequestId) => set({ lastRequestId }),
}));
