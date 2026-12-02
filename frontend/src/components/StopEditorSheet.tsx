import { useEffect, useRef, useState } from "react";

import { useFluidMorph } from "../lib/fluidMorph";
import { MODE_LABEL } from "../lib/format";
import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { useSheetDrag } from "../lib/useSheetDrag";
import type { Stop, TransportMode, TripDay } from "../types/trip";
import { Icon } from "./Icon";

interface StopEditorSheetProps {
  open: boolean;
  stop: Stop | null;
  days: TripDay[];
  currentDayIndex: number;
  onClose: () => void;
  onSave: (patch: Partial<Stop>) => void;
  onDelete: () => void;
  onMove: (dayIndex: number) => void;
  onReplace: () => void;
}

const MODES: TransportMode[] = ["walking", "cycling", "driving", "transit"];

export function StopEditorSheet({
  open,
  stop,
  days,
  currentDayIndex,
  onClose,
  onSave,
  onDelete,
  onMove,
  onReplace,
}: StopEditorSheetProps) {
  const t = useT();
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFluidMorph(open, panelRef, { radius: 28, duration: 560 });
  useFocusTrap(open, panelRef, { onEscape: () => closeWithSave() });
  const [time, setTime] = useState("");
  const [stay, setStay] = useState("");
  const [transport, setTransport] = useState<TransportMode>("walking");
  const [orderLocked, setOrderLocked] = useState(false);
  const [timeLocked, setTimeLocked] = useState(false);
  const [notes, setNotes] = useState("");
  const [targetDay, setTargetDay] = useState(currentDayIndex);

  useEffect(() => {
    if (!stop) return;
    setTime(stop.arrivalTime ?? "");
    setStay(stop.stayMinutes === null ? "" : String(stop.stayMinutes));
    setTransport(stop.transportToNext);
    setOrderLocked(stop.orderLocked);
    setTimeLocked(stop.timeLocked);
    setNotes(stop.notes);
    setTargetDay(currentDayIndex);
  }, [stop, currentDayIndex]);

  const draftPatch = (): Partial<Stop> => {
    if (!stop) return {};
    const patch: Partial<Stop> = {};
    const arrivalTime = time || null;
    const stayMinutes = stay ? Number(stay) : null;
    if (arrivalTime !== stop.arrivalTime) patch.arrivalTime = arrivalTime;
    if (stayMinutes !== stop.stayMinutes) patch.stayMinutes = stayMinutes;
    if (transport !== stop.transportToNext) patch.transportToNext = transport;
    if (orderLocked !== stop.orderLocked) patch.orderLocked = orderLocked;
    if (timeLocked !== stop.timeLocked) patch.timeLocked = timeLocked;
    if (notes !== stop.notes) patch.notes = notes;
    return patch;
  };

  const closeWithSave = () => {
    const patch = draftPatch();
    if (Object.keys(patch).length > 0) onSave(patch);
    onClose();
  };

  const save = closeWithSave;

  useSheetDrag({ open, sheetRef: panelRef, onDismiss: closeWithSave });

  useEffect(() => {
    if (open || !panelRef.current) return;
    panelRef.current.style.animation = "none";
    panelRef.current.style.transform = "";
    panelRef.current.style.transition = "";
    panelRef.current.style.opacity = "";
    panelRef.current.style.willChange = "";
  }, [open]);

  return (
    <div className={`rf-modal ${open ? "is-open" : ""}`} aria-hidden={!open}>
      <button
        type="button"
        className="rf-modal__backdrop"
        onClick={closeWithSave}
        aria-label={t("关闭")}
      />
      <div
        ref={panelRef}
        className="rf-editor"
        role="dialog"
        aria-modal="true"
        aria-label={t("编辑地点")}
      >
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <div className="rf-import__head" data-sheet-drag-zone>
          <h2 className="rf-display">{stop?.name ?? t("编辑地点")}</h2>
          <button
            type="button"
            className="rf-icon-btn rf-icon-btn--soft"
            onClick={closeWithSave}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="rf-editor__form">
          <div className="rf-editor__place">
            <span className="rf-editor__place-icon">
              <Icon name="location" size={17} />
            </span>
            <span className="rf-editor__place-address">
              {stop?.address || t("无地址")}
            </span>
            <button
              type="button"
              className="rf-editor__replace"
              onClick={() => {
                // Keep the time / notes the user already typed before opening
                // the place search.
                onSave(draftPatch());
                onReplace();
              }}
            >
              {t("更换地点")}
            </button>
          </div>

          <label className="rf-field">
            <span>{t("到达时间")}</span>
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
          <label className="rf-field">
            <span>{t("停留分钟")}</span>
            <input
              type="number"
              min={0}
              value={stay}
              onChange={(event) => setStay(event.target.value)}
            />
          </label>
          <div className="rf-field">
            <span>{t("去下一站")}</span>
            <div className="rf-seg rf-seg--full" role="group" aria-label={t("去下一站")}>
              {MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={transport === mode ? "is-active" : ""}
                  aria-pressed={transport === mode}
                  onClick={() => setTransport(mode)}
                >
                  {t(MODE_LABEL[mode])}
                </button>
              ))}
            </div>
          </div>
          <label className="rf-editor__check">
            <input
              type="checkbox"
              checked={orderLocked}
              onChange={(event) => setOrderLocked(event.target.checked)}
            />
            {t("锁定顺序")}
          </label>
          <label className="rf-editor__check">
            <input
              type="checkbox"
              checked={timeLocked}
              onChange={(event) => setTimeLocked(event.target.checked)}
            />
            {t("锁定预约时间")}
          </label>
          <label className="rf-field">
            <span>{t("备注")}</span>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
          </label>
          <div className="rf-field">
            <span>{t("移到其他日期")}</span>
            <div
              className="rf-day-picker"
              role="radiogroup"
              aria-label={t("移到其他日期")}
            >
              {days.map((day, index) => (
                <button
                  key={day.id}
                  type="button"
                  role="radio"
                  aria-checked={targetDay === index}
                  className={targetDay === index ? "is-active" : ""}
                  onClick={() => setTargetDay(index)}
                >
                  Day {day.dayNumber}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rf-editor__actions">
          <button
            type="button"
            className="rf-editor__delete"
            onClick={() => {
              onDelete();
              onClose();
            }}
          >
            {t("删除地点")}
          </button>
          {targetDay !== currentDayIndex && (
            <button type="button" className="rf-editor__move" onClick={() => onMove(targetDay)}>
              {t("移动")}
            </button>
          )}
          <button type="button" className="rf-btn rf-btn--primary rf-editor__save" onClick={save}>
            {t("保存")}
          </button>
        </div>
      </div>
    </div>
  );
}
