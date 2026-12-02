import { create } from "zustand";

import {
  closeAccountWorkspace,
  deleteAccountWorkspace,
} from "../../database/workspaceScope";
import type { Account } from "../../types/api";
import { authService } from "./authService";
import { getAuthToken, getStoredAccount } from "./tokenStorage";

export type AuthStatus = "restoring" | "guest" | "authenticated";

interface AuthState {
  account: Account | null;
  status: AuthStatus;
  busy: boolean;
  error: string | null;
  restore: () => Promise<void>;
  login: (input: { username: string; password: string }) => Promise<Account>;
  register: (input: {
    username: string;
    password: string;
    displayName: string;
    inviteCode: string;
  }) => Promise<Account>;
  updateProfile: (input: {
    username: string;
    displayName: string;
    bio?: string;
    avatar?: string | null;
    removeAvatar?: boolean;
  }) => Promise<Account>;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  clearError: () => void;
}

function messageOf(caught: unknown): string {
  return caught instanceof Error ? caught.message : "操作失败，请稍后再试。";
}

export const useAuthStore = create<AuthState>((set) => ({
  account: getStoredAccount(),
  status: getAuthToken() ? "restoring" : "guest",
  busy: false,
  error: null,

  restore: async () => {
    if (!getAuthToken()) {
      set({ account: null, status: "guest" });
      return;
    }
    const account = await authService.restore();
    set({
      account,
      status: account ? "authenticated" : "guest",
    });
  },

  login: async (input) => {
    set({ busy: true, error: null });
    try {
      const account = await authService.login(input);
      set({ account, status: "authenticated", busy: false });
      return account;
    } catch (caught) {
      set({ busy: false, error: messageOf(caught) });
      throw caught;
    }
  },

  register: async (input) => {
    set({ busy: true, error: null });
    try {
      const account = await authService.register(input);
      set({ account, status: "authenticated", busy: false });
      return account;
    } catch (caught) {
      set({ busy: false, error: messageOf(caught) });
      throw caught;
    }
  },

  updateProfile: async (input) => {
    set({ busy: true, error: null });
    try {
      const account = await authService.updateProfile(input);
      set({ account, status: "authenticated", busy: false });
      return account;
    } catch (caught) {
      set({ busy: false, error: messageOf(caught) });
      throw caught;
    }
  },

  logout: async () => {
    set({ busy: true, error: null });
    try {
      await authService.logout();
    } catch {
      // A local sign-out must still succeed if the LAN server is offline.
    } finally {
      await closeAccountWorkspace().catch(() => undefined);
      set({ account: null, status: "guest", busy: false });
    }
  },

  deleteAccount: async (password) => {
    const account = useAuthStore.getState().account;
    set({ busy: true, error: null });
    try {
      await authService.deleteAccount(password);
      if (account) {
        await deleteAccountWorkspace(account.id).catch(() => undefined);
      }
      set({ account: null, status: "guest", busy: false });
    } catch (caught) {
      set({ busy: false, error: messageOf(caught) });
      throw caught;
    }
  },

  clearError: () => set({ error: null }),
}));
