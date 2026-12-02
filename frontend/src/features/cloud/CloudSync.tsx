import { useEffect, useRef } from "react";

import { getDatabase } from "../../database/database";
import { useConfirm } from "../dialogs/ConfirmDialog";
import { api } from "../../services/api";
import { storage } from "../../services/storage";
import {
  createWorkspaceBackup,
  importWorkspaceBackup,
} from "../../services/workspaceBackup";
import { useAuthStore } from "../auth/authStore";
import { momentService } from "../moments/services/momentService";

const BACKUP_INTERVAL_MS = 15 * 60 * 1000;
const lastKey = (accountId: string) => `routeflow:cloud-backup-at:${accountId}`;
const promptKey = (accountId: string) =>
  `routeflow:cloud-restore-prompt:${accountId}`;

async function hasLocalData(): Promise<boolean> {
  const [trips, moments, db] = await Promise.all([
    storage.listTrips(),
    momentService.listRecent(1),
    getDatabase(),
  ]);
  if (trips.length > 0 || moments.length > 0) return true;
  const [journeys, journals] = await Promise.all([
    db.getAll("journeys"),
    db.getAll("travel_journals"),
  ]);
  return journeys.length > 0 || journals.length > 0;
}

async function uploadWorkspace(accountId: string): Promise<void> {
  const payload = await createWorkspaceBackup();
  const blob = new Blob([JSON.stringify(payload)], {
    type: "application/json",
  });
  await api.uploadCloudBackup(blob);
  try {
    localStorage.setItem(lastKey(accountId), new Date().toISOString());
  } catch {
    // Private mode may refuse storage; the upload itself still succeeded.
  }
}

/**
 * Keeps an authenticated account backed up on the RouteFlow server and offers
 * a one-time restore when a fresh install signs back in. The server stores the
 * backup under admin/ or users/ with a unified copy; uninstalling the app does
 * not touch it.
 */
export function CloudSync() {
  const account = useAuthStore((state) => state.account);
  const status = useAuthStore((state) => state.status);
  const askConfirm = useConfirm();
  const busyRef = useRef(false);

  useEffect(() => {
    if (!account || status !== "authenticated") return;
    const accountId = account.id;
    let disposed = false;

    const restoreIfNeeded = async () => {
      if (disposed) return;
      try {
        if (await hasLocalData()) return;
        const cloud = await api.cloudStatus();
        if (!cloud.exists || disposed) return;
        let prompted = "";
        try {
          prompted = localStorage.getItem(promptKey(accountId)) ?? "";
        } catch {
          // Ignore storage restrictions; still ask.
        }
        if (prompted === "later" || prompted === "done") return;
        if (
          !(await askConfirm({
            title: "恢复云端备份？",
            message:
              "云端发现这个账号的备份。恢复会把云端数据合并到这台设备，不会删除现有记录。",
            confirmLabel: "恢复",
            cancelLabel: "稍后",
          }))
        ) {
          try {
            localStorage.setItem(promptKey(accountId), "later");
          } catch {
            // Ignore.
          }
          return;
        }
        const backup = await api.downloadCloudBackup();
        await importWorkspaceBackup(JSON.stringify(backup));
        try {
          localStorage.setItem(promptKey(accountId), "done");
        } catch {
          // Ignore.
        }
        window.location.reload();
      } catch {
        // A silent sync failure must never block the app.
      }
    };

    const backupIfDue = async () => {
      if (disposed || busyRef.current) return;
      try {
        let last = "";
        try {
          last = localStorage.getItem(lastKey(accountId)) ?? "";
        } catch {
          // Treat as never backed up.
        }
        if (last) {
          const at = new Date(last).getTime();
          if (Number.isFinite(at) && Date.now() - at < BACKUP_INTERVAL_MS) {
            return;
          }
        }
        if (!(await hasLocalData())) return;
        busyRef.current = true;
        await uploadWorkspace(accountId);
      } catch {
        // The manual backup button in Settings reports errors when needed.
      } finally {
        busyRef.current = false;
      }
    };

    const restoreTimer = window.setTimeout(() => void restoreIfNeeded(), 2600);
    const backupTimer = window.setTimeout(() => void backupIfDue(), 12000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void backupIfDue();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      window.clearTimeout(restoreTimer);
      window.clearTimeout(backupTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [account?.id, status]);

  return null;
}
