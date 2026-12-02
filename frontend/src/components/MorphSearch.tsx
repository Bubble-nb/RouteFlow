import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { useT } from "../lib/i18n";
import { Icon } from "./Icon";

export interface MorphSearchItem {
  id: string;
  label: string;
  meta: string;
  keywords?: string;
  onSelect: () => void;
}

interface MorphSearchProps {
  items: MorphSearchItem[];
  placeholder?: string;
  onOpenChange?: (open: boolean) => void;
}

function fold(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

/** Substring first, then a forgiving character-order match for fuzzy search. */
function fuzzyMatch(text: string, query: string): boolean {
  const haystack = fold(text);
  const needle = fold(query);
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  let cursor = 0;
  for (const character of haystack) {
    if (character === needle[cursor]) cursor += 1;
    if (cursor === needle.length) return true;
  }
  return false;
}

export function MorphSearch({ items, placeholder, onOpenChange }: MorphSearchProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const focusTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      inputRef.current?.blur();
      return;
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const expand = () => {
    setOpen(true);
    onOpenChange?.(true);
    if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);
    focusTimer.current = window.setTimeout(() => inputRef.current?.focus(), 225);
  };

  const close = () => {
    const start = shellRef.current?.getBoundingClientRect();
    setOpen(false);
    setQuery("");
    onOpenChange?.(false);
    if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);

    if (
      start &&
      document.documentElement.dataset.reduceMotion !== "true" &&
      start.width > 60
    ) {
      window.requestAnimationFrame(() => {
        const topbar = rootRef.current?.closest(".rf-home__topbar");
        if (!(topbar instanceof HTMLElement)) return;
        const bar = topbar.getBoundingClientRect();
        const targetLeft = bar.right - 96;
        const targetTop = bar.top + Math.max(0, (bar.height - 44) / 2);
        const goo = document.createElement("div");
        goo.className = "rf-search__goo-float";
        Object.assign(goo.style, {
          left: `${start.left}px`,
          top: `${start.top}px`,
          width: `${start.width}px`,
          height: `${start.height}px`,
        });
        document.body.append(goo);
        goo.animate(
          [
            {
              left: `${start.left}px`,
              top: `${start.top}px`,
              width: `${start.width}px`,
              height: `${start.height}px`,
              borderRadius: "16px",
              opacity: 0.94,
            },
            {
              left: `${targetLeft}px`,
              top: `${targetTop}px`,
              width: "44px",
              height: "44px",
              borderRadius: "22px",
              opacity: 0,
            },
          ],
          {
            duration: 460,
            easing: "cubic-bezier(0.2, 0.9, 0.22, 1)",
            fill: "both",
          },
        ).finished.finally(() => goo.remove());
      });
    }
  };

  const results = query.trim()
    ? items
        .filter((item) => fuzzyMatch(`${item.label} ${item.meta} ${item.keywords ?? ""}`, query))
        .slice(0, 20)
    : [];

  const choose = (item: MorphSearchItem) => {
    item.onSelect();
    close();
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && results[0]) {
      event.preventDefault();
      choose(results[0]);
    }
  };

  return (
    <div ref={rootRef} className={`rf-search ${open ? "is-open" : ""}`}>
      <span className="rf-search__goo" aria-hidden="true" />
      <div ref={shellRef} className="rf-search__shell">
        <button
          type="button"
          className="rf-search__icon"
          onClick={() => (open ? close() : expand())}
          aria-label={t("搜索地点")}
          aria-expanded={open}
        >
          <Icon name="search" size={20} />
        </button>
        <input
          ref={inputRef}
          className="rf-search__input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder={placeholder ?? t("搜索地点或地址")}
          aria-label={t("搜索地点或地址")}
          tabIndex={open ? 0 : -1}
        />
      </div>
      {open && query.trim() && (
        <div className="rf-search__results" role="listbox" aria-label={t("搜索结果")}>
          {results.length > 0 ? (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                className="rf-search__result"
                onClick={() => choose(item)}
              >
                <span className="rf-search__result-text">
                  <span className="rf-search__result-label">{item.label}</span>
                  <span className="rf-search__result-meta">{item.meta}</span>
                </span>
                <Icon name="chevronRight" size={15} className="rf-chev" />
              </button>
            ))
          ) : (
            <p className="rf-search__empty">{t("没有找到地点")}</p>
          )}
        </div>
      )}
    </div>
  );
}
