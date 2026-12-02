import { deleteDB } from "idb";

import {
  bootstrapLocalData,
  resetBootstrapForWorkspace,
} from "../lib/bootstrapLocalData";
import { resetTripWriteQueues } from "../repositories/tripRepository";
import { userRepository } from "../repositories/userRepository";
import {
  closeDatabase,
  databaseNameForAccount,
  openUninitializedAccountDatabase,
  setDatabaseAccount,
  type RouteFlowDB,
} from "./database";

const LEGACY_DB = "routeflow";
const ADOPTED_KEY = "routeflow:legacy-workspace-adopted";

let activeAccountId: string | null = null;
let switchQueue: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = switchQueue.catch(() => undefined).then(task);
  switchQueue = run.catch(() => undefined);
  return run;
}

async function existingDatabases(): Promise<Set<string> | null> {
  if (typeof indexedDB === "undefined" || !("databases" in indexedDB)) {
    return null;
  }
  try {
    const list = await indexedDB.databases();
    return new Set(
      list
        .map((entry) => entry.name)
        .filter((name): name is string => Boolean(name)),
    );
  } catch {
    return null;
  }
}

function openRawDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Legacy workspace is blocked"));
  });
}

async function copyLegacyWorkspace(accountId: string): Promise<void> {
  if (localStorage.getItem(ADOPTED_KEY)) return;
  const databases = await existingDatabases();
  if (!databases) return;

  const accountName = databaseNameForAccount(accountId);
  if (databases.has(accountName)) {
    // This browser already has an account workspace; never seed another
    // account with the old single-user data.
    localStorage.setItem(ADOPTED_KEY, "1");
    return;
  }
  if (!databases.has(LEGACY_DB)) {
    localStorage.setItem(ADOPTED_KEY, "1");
    return;
  }

  let destination: RouteFlowDB | null = null;
  let legacy: IDBDatabase | null = null;
  try {
    destination = await openUninitializedAccountDatabase();
    legacy = await openRawDatabase(LEGACY_DB);
    const stores = (Array.from(destination.objectStoreNames) as string[]).filter(
      (name) => legacy?.objectStoreNames.contains(name),
    );
    for (const storeName of stores) {
      const records = await new Promise<unknown[]>((resolve, reject) => {
        if (!legacy) {
          resolve([]);
          return;
        }
        const tx = legacy.transaction(storeName, "readonly");
        const request = tx.objectStore(storeName).getAll();
        request.onsuccess = () => resolve(request.result as unknown[]);
        request.onerror = () => reject(request.error);
      });
      if (records.length === 0) continue;
      const tx = destination.transaction(storeName as never, "readwrite");
      const target = tx.objectStore(storeName as never);
      for (const record of records) {
        await target.put(record as never);
      }
      await tx.done;
    }
    legacy.close();
    legacy = null;
    destination.close();
    destination = null;
    localStorage.setItem(ADOPTED_KEY, "1");
  } catch (error) {
    legacy?.close();
    destination?.close();
    await deleteDB(accountName).catch(() => undefined);
    if (import.meta.env.DEV) {
      console.warn("RouteFlow legacy workspace migration failed", error);
    }
  }
}

async function closeCurrentWorkspace(): Promise<void> {
  await closeDatabase();
  activeAccountId = null;
  userRepository.resetCache();
  resetTripWriteQueues();
  resetBootstrapForWorkspace();
}

async function activateNow(accountId: string): Promise<void> {
  if (activeAccountId === accountId) {
    await bootstrapLocalData();
    return;
  }
  await closeCurrentWorkspace();
  setDatabaseAccount(accountId);
  activeAccountId = accountId;
  userRepository.resetCache();
  resetTripWriteQueues();
  resetBootstrapForWorkspace();
  await copyLegacyWorkspace(accountId);
  await bootstrapLocalData();
}

export function activateAccountWorkspace(accountId: string): Promise<void> {
  return enqueue(() => activateNow(accountId));
}

export function closeAccountWorkspace(): Promise<void> {
  return enqueue(async () => {
    await closeCurrentWorkspace();
    setDatabaseAccount(null);
  });
}

export function deleteAccountWorkspace(accountId: string): Promise<void> {
  return enqueue(async () => {
    if (activeAccountId === accountId) {
      await closeDatabase();
      activeAccountId = null;
      userRepository.resetCache();
      resetTripWriteQueues();
      resetBootstrapForWorkspace();
    }
    await deleteDB(databaseNameForAccount(accountId));
    setDatabaseAccount(null);
  });
}
