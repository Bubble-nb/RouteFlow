import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { useSheetDrag } from "../lib/useSheetDrag";
import { useHardwareBack } from "../lib/useHardwareBack";
import { Icon, type IconName } from "./Icon";

interface ImportSheetProps {
  open: boolean;
  onClose: () => void;
  onManual: () => void;
  onOpenImport: (mode: "file" | "text" | "image") => void;
}

const ROWS: {
  icon: IconName;
  name: string;
  action: "manual" | "file" | "paste" | "image";
}[] = [
  { icon: "photo", name: "照片或截图", action: "image" },
  { icon: "file", name: "文件", action: "file" },
  { icon: "clipboard", name: "粘贴文字", action: "paste" },
  { icon: "pen", name: "手动新建", action: "manual" },
];

export function ImportSheet({
  open,
  onClose,
  onManual,
  onOpenImport,
}: ImportSheetProps) {
  const t = useT();
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, panelRef);
  useSheetDrag({ open, sheetRef: panelRef, onDismiss: onClose });
  useHardwareBack(open, onClose, 140);

  useEffect(() => {
    if (open || !panelRef.current) return;
    panelRef.current.style.transform = "";
    panelRef.current.style.transition = "";
    panelRef.current.style.opacity = "";
    panelRef.current.style.willChange = "";
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return createPortal(
    <div className={`rf-modal ${open ? "is-open" : ""}`} aria-hidden={!open}>
      <button
        type="button"
        className="rf-modal__backdrop"
        onClick={onClose}
        aria-label={t("关闭")}
      />
      <div
        ref={panelRef}
        className="rf-import"
        role="dialog"
        aria-modal="true"
        aria-label={t("添加行程")}
      >
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <div className="rf-import__head" data-sheet-drag-zone>
          <h2 className="rf-display">{t("添加行程")}</h2>
          <button
            type="button"
            className="rf-icon-btn rf-icon-btn--soft"
            onClick={onClose}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <div>
          {ROWS.map((row) => (
            <button
              key={row.name}
              type="button"
              className="rf-import__row"
              onClick={() => {
                if (row.action === "manual") onManual();
                else if (row.action === "paste") onOpenImport("text");
                else onOpenImport(row.action);
              }}
            >
              <Icon name={row.icon} size={22} />
              <span>{t(row.name)}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
