import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate } from "react-router-dom";

import { ContextMenu } from "../components/ContextMenu";
import { Icon } from "../components/Icon";
import { ImportSheet } from "../components/ImportSheet";
import { MiniRoute } from "../components/MiniRoute";
import { Wordmark } from "../features/launch/Wordmark";
import { MorphSearch, type MorphSearchItem } from "../components/MorphSearch";
import { TripPreview } from "../components/TripPreview";
import { ensureSampleTrip } from "../data/sampleTrip";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { downloadText, tripToMarkdown } from "../features/export/tripMarkdown";
import {
  formatDateRange,
  formatShortDate,
  formatToday,
  stopUnit,
  totalStops,
  visitedStops,
} from "../lib/format";
import { useT } from "../lib/i18n";
import { createId } from "../lib/id";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { Trip } from "../types/trip";

export default function HomePage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const reduceMotionSetting = useSettings((state) => state.reduceMotion);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [cardTilt, setCardTilt] = useState({ x: 0, y: 0, active: false });
  const [tripPreview, setTripPreview] = useState<{ trip: Trip; rect: DOMRect } | null>(
    null,
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [tripMenu, setTripMenu] = useState<{ trip: Trip; rect: DOMRect } | null>(null);
  const rowPressTimer = useRef<number | null>(null);
  const rowPressStart = useRef<{ x: number; y: number } | null>(null);
  const rowPressOpened = useRef(false);
  const rowSuppressClick = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (new URLSearchParams(window.location.search).get("demo") === "1") {
          await ensureSampleTrip();
        }
        const list = await storage.listTrips();
        if (!active) return;
        setTrips([...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : String(caught));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshTrips = async () => {
    const list = await storage.listTrips();
    setTrips([...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  };

  const clearRowPress = () => {
    if (rowPressTimer.current !== null) {
      window.clearTimeout(rowPressTimer.current);
      rowPressTimer.current = null;
    }
  };

  const beginRowPress = (trip: Trip) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearRowPress();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    rowPressStart.current = { x: event.clientX, y: event.clientY };
    rowPressOpened.current = false;
    rowSuppressClick.current = false;
    rowPressTimer.current = window.setTimeout(() => {
      rowPressOpened.current = true;
      rowSuppressClick.current = true;
      setTripMenu({ trip, rect });
      rowPressTimer.current = null;
    }, 420);
  };

  const moveRowPress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = rowPressStart.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
      clearRowPress();
      rowPressStart.current = null;
    }
  };

  const endRowPress = () => {
    clearRowPress();
    rowPressStart.current = null;
    if (rowPressOpened.current) {
      window.setTimeout(() => {
        rowSuppressClick.current = false;
        rowPressOpened.current = false;
      }, 500);
    }
  };

  const consumeRowClick = () => {
    if (!rowSuppressClick.current) return false;
    rowSuppressClick.current = false;
    return true;
  };

  const renameTrip = async (trip: Trip, title: string) => {
    const updated = { ...trip, title, updatedAt: new Date().toISOString() };
    await storage.saveTrip(updated);
    await refreshTrips();
    setToast(t("已重命名"));
  };

  const duplicateTrip = async (trip: Trip) => {
    const now = new Date().toISOString();
    const copy: Trip = {
      ...trip,
      id: `trip-${createId()}`,
      title: `${trip.title} ${t("副本")}`,
      days: trip.days.map((day) => ({
        ...day,
        id: `day-${createId()}`,
        stops: day.stops.map((stop) => ({
          ...stop,
          id: `stop-${createId()}`,
          status: "pending",
          departureTime: null,
        })),
        segments: [],
      })),
      unassignedStops: trip.unassignedStops.map((stop) => ({
        ...stop,
        id: `stop-${createId()}`,
        status: "pending",
        departureTime: null,
      })),
      createdAt: now,
      updatedAt: now,
    };
    await storage.saveTrip(copy);
    await refreshTrips();
    setToast(t("已复制行程"));
  };

  const exportTripMarkdown = (trip: Trip) => {
    const safeTitle =
      trip.title.replace(/[\/:*?"<>|]/g, "-").trim() || "routeflow-trip";
    downloadText(`${safeTitle}.md`, tripToMarkdown(trip));
    setToast(t("已导出 Markdown"));
  };

  const deleteTrip = async (trip: Trip) => {
    if (
      !(await askConfirm({
        title: t("删除这个行程？"),
        message: t("行程、编辑历史和路线缓存会一起删除，无法恢复。"),
        confirmLabel: t("删除"),
        destructive: true,
      }))
    ) {
      return;
    }
    await storage.deleteTrip(trip.id);
    if (tripPreview?.trip.id === trip.id) setTripPreview(null);
    await refreshTrips();
    setToast(t("已删除行程"));
  };

  const current = trips?.[0] ?? null;
  const past = trips?.slice(1, 4) ?? [];
  const currentDay =
    current?.days.find((day) =>
      day.stops.some((stop) => stop.status === "en_route" || stop.status === "visited"),
    ) ?? current?.days[0];
  const total = current ? totalStops(current) : 0;
  const visited = current ? visitedStops(current) : 0;
  const progress = total > 0 ? Math.round((visited / total) * 100) : 0;
  const searchItems: MorphSearchItem[] = (trips ?? []).flatMap((trip) => {
    const tripEntry: MorphSearchItem = {
      id: `trip-${trip.id}`,
      label: trip.title,
      meta: [trip.cities.join(" · "), formatDateRange(trip.startDate, trip.endDate)]
        .filter(Boolean)
        .join(" · "),
      keywords: [trip.title, ...trip.cities].join(" "),
      onSelect: () =>
        navigate(`/trip/${trip.id}`, { viewTransition: true, flushSync: true }),
    };
    const assigned = trip.days.flatMap((day) =>
      day.stops.map((stop) => ({
        id: `${trip.id}-${stop.id}`,
        label: stop.name,
        meta: `${trip.title} · Day ${day.dayNumber}${stop.address ? ` · ${stop.address}` : ""}`,
        keywords: [stop.originalName, stop.city, stop.address, trip.title].filter(Boolean).join(" "),
        onSelect: () =>
          navigate(`/trip/${trip.id}?day=${day.dayNumber}`, {
            viewTransition: true,
            flushSync: true,
          }),
      })),
    );
    const unassigned = trip.unassignedStops.map((stop) => ({
      id: `${trip.id}-unassigned-${stop.id}`,
      label: stop.name,
      meta: `${trip.title} · 未分配${stop.address ? ` · ${stop.address}` : ""}`,
      keywords: [stop.originalName, stop.city, stop.address, trip.title].filter(Boolean).join(" "),
      onSelect: () =>
        navigate(`/trip/${trip.id}`, { viewTransition: true, flushSync: true }),
    }));
    return [tripEntry, ...assigned, ...unassigned];
  });

  const reduceMotion =
    reduceMotionSetting || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const updateCardTilt = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (reduceMotion) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
    setParallax({ x, y });
    setCardTilt({ x, y, active: true });
  };

  const resetCardTilt = () => {
    setParallax({ x: 0, y: 0 });
    setCardTilt({ x: 0, y: 0, active: false });
  };

  const cardStyle: CSSProperties | undefined = reduceMotion
    ? undefined
    : ({
        transform: `perspective(1000px) rotateX(${(-cardTilt.y * 8.5).toFixed(2)}deg) rotateY(${(
          cardTilt.x * 10.5
        ).toFixed(2)}deg) scale(${cardTilt.active ? 1.006 : 1})`,
        transformOrigin: "center",
        transition: cardTilt.active
          ? "transform 90ms ease-out"
          : "transform 620ms cubic-bezier(0.22, 1.18, 0.36, 1)",
        "--card-glow-x": `${((cardTilt.x + 1) * 50).toFixed(1)}%`,
        "--card-glow-y": `${((cardTilt.y + 1) * 50).toFixed(1)}%`,
        "--card-glow-opacity": cardTilt.active ? "1" : "0",
      } as CSSProperties);

  return (
    <div className="rf-app rf-home-app">
      <div className={`rf-home ${tripPreview ? "is-previewing" : ""}`}>
        <svg className="rf-home__topo" viewBox="0 0 280 280" aria-hidden="true">
          <path d="M-10 190 C40 150 64 210 110 176 S190 92 290 112" />
          <path d="M-10 214 C40 174 68 234 114 200 S194 116 290 136" />
          <path d="M-10 238 C40 198 72 258 118 224 S198 140 290 160" />
          <circle cx="220" cy="52" r="34" />
          <circle cx="220" cy="52" r="52" />
          <circle cx="220" cy="52" r="70" />
        </svg>

        <div className={`rf-home__topbar ${searchOpen ? "is-searching" : ""}`}>
          <div className="rf-home__brand-block">
            <div className="rf-brand rf-brand--mark" aria-label="RouteFlow">
              <Wordmark />
            </div>
            <p className="rf-home__date">{formatToday()}</p>
          </div>
          <div className={`rf-home__actions ${searchOpen ? "is-searching" : ""}`}>
            <MorphSearch
              items={searchItems}
              onOpenChange={setSearchOpen}
            />
            {!searchOpen && (
              <>
                <button
                  type="button"
                  className="rf-icon-btn rf-glass"
                  onClick={() => navigate("/settings", { state: { from: window.location.pathname + window.location.search }, viewTransition: true, flushSync: true })}
                  aria-label={t("设置")}
                >
                  <Icon name="sliders" size={20} />
                </button>
              </>
            )}
          </div>
        </div>

        <header className="rf-home__head">
          <h1 className="rf-display rf-home__title">{t("行程")}</h1>
        </header>

        {error && (
          <div className="rf-home__db-error">
            <p className="rf-note rf-note--danger">
              {t("本地行程读取失败。若刚更新版本，请关闭其他 RouteFlow 标签页后重新读取。")}
            </p>
            <button type="button" onClick={() => window.location.reload()}>
              {t("重新读取")}
            </button>
          </div>
        )}
        {trips === null && !error && (
          <p className="rf-note">{t("正在读取本地行程…")}</p>
        )}

        <section className="rf-section">
          {current ? (
            <button
              type="button"
              className="rf-trip-card"
              style={cardStyle}
              onClick={() => navigate(`/trip/${current.id}`, { viewTransition: true, flushSync: true })}
              onPointerDown={updateCardTilt}
              onPointerMove={updateCardTilt}
              onPointerUp={resetCardTilt}
              onPointerCancel={resetCardTilt}
              onPointerLeave={resetCardTilt}
            >
              <span className="rf-trip-card__sheen" aria-hidden="true" />
              <span className="rf-trip-card__top">
                <span className="rf-trip-card__heading">
                  <span className="rf-display rf-trip-card__title">{current.title}</span>
                  {currentDay && (
                    <span className="rf-trip-card__meta">
                      {currentDay.date
                        ? formatShortDate(currentDay.date)
                        : `Day ${currentDay.dayNumber}`}
                      {currentDay.title ? ` · ${currentDay.title}` : ""}
                    </span>
                  )}
                </span>
                <Icon name="chevronRight" size={18} className="rf-chev" />
              </span>
              <span className="rf-trip-card__map">
                <span
                  className="rf-trip-card__parallax"
                  style={{
                    transform: `translate3d(${(parallax.x * 3).toFixed(2)}px, ${(
                      parallax.y * 2
                    ).toFixed(2)}px, 0)`,
                    transition: cardTilt.active
                      ? "transform 120ms ease-out"
                      : "transform 560ms cubic-bezier(0.22, 1.18, 0.36, 1)",
                  }}
                >
                  <MiniRoute stops={current.days[0]?.stops ?? []} variant="hero" />
                </span>
              </span>
              <span className="rf-trip-card__foot">
                <span>
                  {total} {stopUnit(total)}
                </span>
                <span className="rf-progress">
                  <i className="rf-dot rf-dot--success" />
                  {visited} / {total}
                </span>
              </span>
              <span className="rf-trip-card__bar">
                <span style={{ width: `${progress}%` }} />
              </span>
            </button>
          ) : (
            trips && (
              <div className="rf-empty">
                <button
                  type="button"
                  className="rf-empty__action"
                  onClick={() => navigate("/new", { viewTransition: true, flushSync: true })}
                >
                  {t("新建行程")}
                </button>
              </div>
            )
          )}
        </section>

        {past.length === 0 && trips !== null && trips.length > 0 && (
          <button
            type="button"
            className="rf-home__history-row"
            onClick={() =>
              navigate("/history", { viewTransition: true, flushSync: true })
            }
          >
            <span><Icon name="clock" size={17} /></span>
            <strong>{t("历史行程")}</strong>
            <em>{trips.length}</em>
            <Icon name="chevronRight" size={16} className="rf-chev" />
          </button>
        )}

        {past.length > 0 && (
          <section className="rf-section">
            <div className="rf-section__head">
              <p className="rf-section__label">{t("最近")}</p>
              <button
                type="button"
                className="rf-section__more"
                onClick={() =>
                  navigate("/history", { viewTransition: true, flushSync: true })
                }
              >
                {t("全部历史")}
                <Icon name="chevronRight" size={13} />
              </button>
            </div>
            <div className="rf-list">
              {past.map((trip) => {
                const total = totalStops(trip);
                return (
                  <button
                    key={trip.id}
                    type="button"
                    className="rf-row"
                    onPointerDown={beginRowPress(trip)}
                    onPointerMove={moveRowPress}
                    onPointerUp={endRowPress}
                    onPointerCancel={endRowPress}
                    onPointerLeave={endRowPress}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setTripMenu({
                        trip,
                        rect: event.currentTarget.getBoundingClientRect(),
                      });
                    }}
                    onClick={(event) => {
                      event.preventDefault();
                      if (consumeRowClick()) return;
                      setTripPreview({
                        trip,
                        rect: event.currentTarget.getBoundingClientRect(),
                      });
                    }}
                  >
                    <span className="rf-row__thumb">
                      <MiniRoute stops={trip.days[0]?.stops ?? []} variant="thumb" />
                    </span>
                    <span className="rf-row__text">
                      <span className="rf-display rf-row__title">{trip.title}</span>
                      <span className="rf-row__meta">
                        {[trip.cities[0], formatDateRange(trip.startDate, trip.endDate), `${total} ${stopUnit(total)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <Icon name="chevronRight" size={16} className="rf-chev" />
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <button
        type="button"
        className="rf-fab rf-glass liquid-glass-interactive"
        onClick={() => setImportOpen(true)}
        aria-label={t("添加行程")}
      >
        <Icon name="plus" size={24} />
      </button>

      {tripPreview && (
        <TripPreview
          trip={tripPreview.trip}
          sourceRect={tripPreview.rect}
          onClose={() => setTripPreview(null)}
          onOpenMap={() => {
            const id = tripPreview.trip.id;
            setTripPreview(null);
            navigate(`/trip/${id}`, { viewTransition: true, flushSync: true });
          }}
        />
      )}

      <ImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onManual={() => {
          setImportOpen(false);
          navigate("/new/manual");
        }}
        onOpenImport={(mode) => {
          setImportOpen(false);
          navigate(`/import?mode=${mode}`);
        }}
      />

      {tripMenu && (
        <ContextMenu
          open
          rect={tripMenu.rect}
          kindLabel={t("历史行程")}
          title={tripMenu.trip.title}
          subtitle={[
            tripMenu.trip.cities.join(" · "),
            formatDateRange(tripMenu.trip.startDate, tripMenu.trip.endDate),
            `${totalStops(tripMenu.trip)} ${stopUnit(totalStops(tripMenu.trip))}`,
          ]
            .filter(Boolean)
            .join(" · ")}
          actions={[
            {
              key: "open",
              label: t("打开路线回顾"),
              icon: "chevronRight",
              onSelect: () =>
                setTripPreview({ trip: tripMenu.trip, rect: tripMenu.rect }),
            },
            {
              key: "rename",
              label: t("重命名"),
              icon: "pen",
              onSelect: () => undefined,
            },
            {
              key: "copy",
              label: t("复制行程"),
              icon: "file",
              onSelect: () => void duplicateTrip(tripMenu.trip),
            },
            {
              key: "export",
              label: t("导出 Markdown"),
              icon: "download",
              onSelect: () => exportTripMarkdown(tripMenu.trip),
            },
            {
              key: "delete",
              label: t("删除行程"),
              icon: "trash",
              danger: true,
              onSelect: () => void deleteTrip(tripMenu.trip),
            },
          ]}
          rename={{
            label: t("重命名"),
            value: tripMenu.trip.title,
            onSave: (value) => void renameTrip(tripMenu.trip, value),
          }}
          onClose={() => setTripMenu(null)}
        />
      )}

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
