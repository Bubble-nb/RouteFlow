import { getDatabase } from "../database/database";
import type { LocalUser } from "../database/types";
import { createId } from "../lib/id";

let cachedUser: LocalUser | null = null;
let loading: Promise<LocalUser> | null = null;

function createLocalUser(): LocalUser {
  const timestamp = new Date().toISOString();
  return {
    id: createId(),
    identityType: "LOCAL",
    displayName: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export const userRepository = {
  async getCurrent(): Promise<LocalUser | null> {
    if (cachedUser) return cachedUser;
    const db = await getDatabase();
    const users = await db.getAll("local_users");
    cachedUser = users[0] ?? null;
    return cachedUser;
  },

  async getOrCreate(): Promise<LocalUser> {
    if (cachedUser) return cachedUser;
    if (loading) return loading;
    loading = (async () => {
      const db = await getDatabase();
      const existing = (await db.getAll("local_users"))[0];
      if (existing) {
        cachedUser = existing;
        return existing;
      }
      const user = createLocalUser();
      const tx = db.transaction("local_users", "readwrite");
      await tx.objectStore("local_users").put(user);
      await tx.done;
      cachedUser = user;
      return user;
    })().finally(() => {
      loading = null;
    });
    return loading;
  },

  async updateDisplayName(displayName: string | null): Promise<LocalUser> {
    const user = await this.getOrCreate();
    const updated: LocalUser = {
      ...user,
      displayName: displayName?.trim() || null,
      updatedAt: new Date().toISOString(),
    };
    const db = await getDatabase();
    const tx = db.transaction("local_users", "readwrite");
    await tx.objectStore("local_users").put(updated);
    await tx.done;
    cachedUser = updated;
    return updated;
  },

  /** For tests/diagnostics only. */
  resetCache(): void {
    cachedUser = null;
    loading = null;
  },
};
