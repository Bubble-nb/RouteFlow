import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../components/Icon";
import { useFocusTrap } from "../../lib/useFocusTrap";
import { useHardwareBack } from "../../lib/useHardwareBack";
import { useSettings } from "../../stores/settingsStore";
import "./date-picker.css";

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  allowClear?: boolean;
  placeholder?: string;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDate(value: string): CalendarDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function isoOf(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function todayParts(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

function monthDays(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function mondayOffset(year: number, month: number): number {
  return (new Date(year, month, 1).getDay() + 6) % 7;
}

export function DatePicker({
  value,
  onChange,
  ariaLabel,
  className,
  allowClear = false,
  placeholder,
}: DatePickerProps) {
  const language = useSettings((state) => state.language);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [view, setView] = useState(() => {
    const parsed = parseDate(value);
    return parsed ? { year: parsed.year, month: parsed.month } : todayParts();
  });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const copy =
    language === "en"
      ? {
          cancel: "Cancel",
          done: "Done",
          today: "Today",
          clear: "Clear",
          choose: "Choose date",
          previous: "Previous month",
          next: "Next month",
          weekdays: ["M", "T", "W", "T", "F", "S", "S"],
        }
      : {
          cancel: "取消",
          done: "完成",
          today: "今天",
          clear: "清除",
          choose: "选择日期",
          previous: "上个月",
          next: "下个月",
          weekdays: ["一", "二", "三", "四", "五", "六", "日"],
        };

  const today = todayParts();
  const todayIso = isoOf(today.year, today.month, today.day);

  const monthLabel =
    language === "en"
      ? new Intl.DateTimeFormat("en-US", {
          year: "numeric",
          month: "long",
        }).format(new Date(view.year, view.month, 1))
      : `${view.year} 年 ${view.month + 1} 月`;

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    const parsed = parseDate(value);
    setView(
      parsed
        ? { year: parsed.year, month: parsed.month }
        : { year: today.year, month: today.month },
    );
  }, [open, value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const close = (apply: boolean) => {
    if (closing) return;
    setClosing(true);
    const next = draft;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(false);
      setClosing(false);
      if (apply) onChange(next);
    }, 200);
  };

  const openPicker = () => {
    if (closing) return;
    setDraft(value);
    const parsed = parseDate(value);
    setView(
      parsed
        ? { year: parsed.year, month: parsed.month }
        : { year: today.year, month: today.month },
    );
    setOpen(true);
  };

  const moveMonth = (delta: number) => {
    const next = new Date(view.year, view.month + delta, 1);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };

  useHardwareBack(open, () => close(false), 650);
  useFocusTrap(open, cardRef, {
    onEscape: () => close(false),
    initialFocus: cardRef,
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const offset = mondayOffset(view.year, view.month);
  const total = monthDays(view.year, view.month);
  const cells = Array.from({ length: 42 }, (_, index) => {
    const day = index - offset + 1;
    return day >= 1 && day <= total ? day : null;
  });

  return (
    <>
      <button
        type="button"
        className={`rf-date-trigger ${className ?? ""}`}
        onClick={openPicker}
        aria-label={ariaLabel ?? copy.choose}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={value ? "" : "is-placeholder"}>
          {value || placeholder || copy.choose}
        </span>
        <Icon name="calendar" size={15} />
      </button>

      {open &&
        createPortal(
          <div className={`rf-datepicker ${closing ? "is-closing" : ""}`}>
            <button
              type="button"
              className="rf-datepicker__scrim"
              onClick={() => close(false)}
              aria-label={copy.cancel}
            />
            <div
              ref={cardRef}
              className="rf-datepicker__card"
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel ?? copy.choose}
              tabIndex={-1}
            >
              <header className="rf-datepicker__head">
                <button
                  type="button"
                  className="rf-datepicker__nav"
                  onClick={() => moveMonth(-1)}
                  aria-label={copy.previous}
                >
                  <Icon name="chevronLeft" size={18} />
                </button>
                <strong>{monthLabel}</strong>
                <button
                  type="button"
                  className="rf-datepicker__nav"
                  onClick={() => moveMonth(1)}
                  aria-label={copy.next}
                >
                  <Icon name="chevronRight" size={18} />
                </button>
              </header>

              <div className="rf-datepicker__weekdays" aria-hidden="true">
                {copy.weekdays.map((label, index) => (
                  <span key={`${label}-${index}`}>{label}</span>
                ))}
              </div>

              <div className="rf-datepicker__grid" role="grid">
                {cells.map((day, index) => {
                  if (day === null) {
                    return <span key={`empty-${index}`} aria-hidden="true" />;
                  }
                  const iso = isoOf(view.year, view.month, day);
                  const selected = iso === draft;
                  const isToday = iso === todayIso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      className={`rf-datepicker__day ${selected ? "is-selected" : ""} ${
                        isToday ? "is-today" : ""
                      }`}
                      role="gridcell"
                      aria-selected={selected}
                      onClick={() => setDraft(iso)}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>

              <footer className="rf-datepicker__foot">
                <button
                  type="button"
                  className="rf-datepicker__shortcut"
                  onClick={() => {
                    setDraft(todayIso);
                    setView({ year: today.year, month: today.month });
                  }}
                >
                  {copy.today}
                </button>
                {allowClear && draft && (
                  <button
                    type="button"
                    className="rf-datepicker__shortcut is-clear"
                    onClick={() => setDraft("")}
                  >
                    {copy.clear}
                  </button>
                )}
                <span className="rf-datepicker__foot-space" />
                <button
                  type="button"
                  className="rf-datepicker__cancel"
                  onClick={() => close(false)}
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  className="rf-datepicker__done"
                  onClick={() => close(true)}
                  disabled={!draft && !allowClear}
                >
                  {copy.done}
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
