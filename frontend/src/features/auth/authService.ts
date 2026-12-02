import type { Account } from "../../types/api";
import { api } from "../../services/api";
import {
  clearAuthSession,
  getAuthToken,
  getStoredAccount,
  saveAuthSession,
  saveStoredAccount,
} from "./tokenStorage";

export const authService = {
  account: getStoredAccount,

  async register(input: {
    username: string;
    password: string;
    displayName: string;
    inviteCode: string;
  }): Promise<Account> {
    const session = await api.registerAccount(input);
    saveAuthSession(session.token, session.account);
    return session.account;
  },

  async login(input: { username: string; password: string }): Promise<Account> {
    const session = await api.loginAccount(input);
    saveAuthSession(session.token, session.account);
    return session.account;
  },

  async restore(): Promise<Account | null> {
    if (!getAuthToken()) return null;
    try {
      const result = await api.me();
      saveStoredAccount(result.account);
      return result.account;
    } catch {
      clearAuthSession();
      return null;
    }
  },

  async updateProfile(input: {
    username: string;
    displayName: string;
    bio?: string;
    avatar?: string | null;
    removeAvatar?: boolean;
  }): Promise<Account> {
    const result = await api.updateProfile(input);
    saveStoredAccount(result.account);
    return result.account;
  },

  async logout(): Promise<void> {
    try {
      await api.logoutAccount();
    } finally {
      clearAuthSession();
    }
  },

  async deleteAccount(password: string): Promise<void> {
    await api.deleteAccount(password);
    clearAuthSession();
  },
};
