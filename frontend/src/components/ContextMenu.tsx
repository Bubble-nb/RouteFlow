import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { Icon, type IconName } from "./Icon";

export interface ContextMenuAction {
  key: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  onSelect: () => void;
}

export interface ContextMenuRename {
  label: string;
  value: string;
  onSave: (value: string) => void;
}

interface ContextMenuProps {
  open: boolean;
  rect: DOMRect | null;
  kindLabel: string;
  title: string;
  subtitle?: string;
  actions: ContextMenuAction[];
  rename?: ContextMenuRename;
  onClose: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function ContextMenu({
  open,
  rect,
  kindLabel,
  title,
  subtitle,
  actions,
  rename,
  onClose,
}: ContextMenuProps) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open && Boolean(rect), menuRef);

  useEffect(() => {
    if (!open) {
      setRenaming(false);
      setDraft("");
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (renaming) {
      setDraft(rename?.value ?? "");
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [renaming, rename?.value]);

  if (!open || !rect) return null;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const previewWidth = Math.min(320, viewportWidth - 32);
  const previewLeft = clamp(
    rect.left + rect.width / 2 - previewWidth / 2,
    16,
    viewportWidth - previewWidth - 16,
  );
  const previewTop = clamp(rect.top, 16, Math.max(16, viewportHeight - 150));
  const menuWidth = Math.min(286, viewportWidth - 32);
  const menuLeft = clamp(
    rect.left + rect.width / 2 - menuWidth / 2,
    16,
    viewportWidth - menuWidth - 16,
  );
  const estimatedHeight = 58 + actions.length * 48;
  const previewHeight = 82;
  let menuTop = previewTop + previewHeight + 10;
  if (menuTop + estimatedHeight > viewportHeight - 16) {
    menuTop = previewTop - estimatedHeight - 10;
  }
  menuTop = clamp(menuTop, 16, Math.max(16, viewportHeight - estimatedHeight - 16));

  const orderedActions = [
    ...actions.filter((action) => !action.danger),
    ...actions.filter((action) => action.danger),
  ];

  return createPortal(
    <div className="rf-context" role="presentation">
      <button
        type="button"
        className="rf-context__scrim"
        onClick={onClose}
        aria-label={t("关闭菜单")}
      />
      <div
        className="rf-context__preview"
        style={{ left: previewLeft, top: previewTop, width: previewWidth }}
      >
        <span className="rf-context__kind">{kindLabel}</span>
        <strong className="rf-context__title">{title}</strong>
        {subtitle && <span className="rf-context__subtitle">{subtitle}</span>}
      </div>
      <div
        ref={menuRef}
        className="rf-context__menu"
        style={{ left: menuLeft, top: menuTop, width: menuWidth }}
        role="menu"
        aria-label={title}
      >
        {renaming && rename ? (
          <form
            className="rf-context__rename"
            onSubmit={(event) => {
              event.preventDefault();
              const value = draft.trim();
              if (!value) return;
              rename.onSave(value);
              onClose();
            }}
          >
            <label>
              <span>{rename.label}</span>
              <input
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={60}
              />
            </label>
            <div className="rf-context__rename-actions">
              <button type="button" onClick={() => setRenaming(false)}>
                {t("取消")}
              </button>
              <button type="submit" disabled={!draft.trim()}>
                {t("保存")}
              </button>
            </div>
          </form>
        ) : (
          orderedActions.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className={`rf-context__action ${action.danger ? "is-danger" : ""}`}
              onClick={() => {
                if (action.key === "rename" && rename) {
                  setRenaming(true);
                  return;
                }
                action.onSelect();
                onClose();
              }}
            >
              {action.icon && <Icon name={action.icon} size={17} />}
              <span>{action.label}</span>
            </button>
          ))
        )}
      </div>
    </div>,
    document.body,
  );
}
