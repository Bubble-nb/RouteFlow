import { createId } from "../../lib/id";
import { draftRepository } from "../../repositories/draftRepository";

import type { ExtractedPlan } from "../../types/api";
import type { SourceDocument } from "../../types/trip";

const STORAGE_KEY = "routeflow:import-draft";
const MAX_SOURCE_TEXT = 20_000;

export interface ImportDraftDocument {
  name: string;
  type: SourceDocument["type"];
  text: string | null;
  size: number | null;
}

export interface ImportDraft {
  plan: ExtractedPlan;
  city: string;
  documents: ImportDraftDocument[];
}

export function saveImportDraft(draft: ImportDraft): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Session storage may reject large payloads. The plan itself is small; the
    // source text is already capped, so the caller still shows an error if the
    // draft truly cannot be persisted.
    throw new Error("导入结果太大，无法保存在当前会话中，请缩短原文后重试");
  }
  // IndexedDB is the durable copy. Session storage still provides the
  // synchronous hand-off between the import and review routes.
  void draftRepository
    .saveCurrent(draft, "text", "reviewing")
    .catch(() => undefined);
}

/** Used by the startup bootstrap to restore a draft after a browser restart. */
export function restoreImportDraftSession(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const raw = value as Partial<ImportDraft>;
  if (
    typeof raw.plan !== "object" ||
    raw.plan === null ||
    !Array.isArray(raw.documents)
  ) {
    return false;
  }
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readImportDraft(): ImportDraft | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ImportDraft;
  } catch {
    return null;
  }
}

export function clearImportDraft(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  void draftRepository.clearCurrent().catch(() => undefined);
}

export function sourceDocumentsFromDraft(draft: ImportDraft): SourceDocument[] {
  const now = new Date().toISOString();
  return draft.documents.map((document) => ({
    id: `doc-${createId()}`,
    name: document.name,
    type: document.type,
    extractedText: document.text ? document.text.slice(0, MAX_SOURCE_TEXT) : null,
    createdAt: now,
  }));
}
