import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ContextMenu, type ContextMenuAction } from "../components/ContextMenu";
import { Icon } from "../components/Icon";
import { MiniRoute } from "../components/MiniRoute";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { downloadText, tripToMarkdown } from "../features/export/tripMarkdown";
import {
  formatDateRange,
  formatShortDate,
  stopUnit,
  totalStops,
  visitedStops,
} from "../lib/format";
import { useT } from "../lib/i18n";
import { createId } from "../lib/id";
import { storage } from "../services/storage";
import type { Trip } from "../types/trip";

export default function HistoryPage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [query, setQuery] = useState("");
  const [menuTrip, setMenuTrip] = useState<Trip | null>(null);
  const [menuRect, setMenuRect] = useState<DOMRect | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const refresh = async () => {
    const list = await storage.listTrips();
    setTrips([...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  };

  useEffect(() => {
    void refresh().catch(() => setTrips([]));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const filtered = useMemo(() => {
    if (!trips) return [];
    const value = query.trim().toLowerCase();
    if (!value) return trips;
    return trips.filter((trip) =>
      [trip.title, ...trip.cities].join(" ").toLowerCase().includes(value),
    );
  }, [trips, query]);

  const renameTrip = async (trip: Trip, title: string) => {
    const next = title.trim();
    if (!next) return;
    await storage.saveTrip({ ...trip, title: next, updatedAt: new Date().toISOString() });
    await refresh();
    setMenuTrip(null);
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
    await refresh();
    setMenuTrip(null);
    setToast(t("已复制行程"));
  };

  const exportTrip = (trip: Trip) => {
    const safeTitle =
      trip.title.replace(/[\/:*?"<>|]/g, "-").trim() || "routeflow-trip";
    downloadText(`${safeTitle}.md`, tripToMarkdown(trip));
    setMenuTrip(null);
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
    await refresh();
    setMenuTrip(null);
    setToast(t("已删除行程"));
  };

  const actions: ContextMenuAction[] = menuTrip
    ? [
        {
          key: "open",
          label: t("打开路书"),
          icon: "route",
          onSelect: () => navigate(`/trip/${menuTrip.id}`),
        },
        {
          key: "copy",
          label: t("复制行程"),
          icon: "activity",
          onSelect: () => void duplicateTrip(menuTrip),
        },
        {
          key: "export",
          label: t("导出 Markdown"),
          icon: "download",
          onSelect: () => exportTrip(menuTrip),
        },
        {
          key: "delete",
          label: t("删除行程"),
          icon: "trash",
          danger: true,
          onSelect: () => void deleteTrip(menuTrip),
        },
      ]
    : [];

  return (
    <div className="rf-app">
      <div className="rf-history">
        <header className="rf-history__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate("/journeys")}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <div>
            <h1>{t("历史行程")}</h1>
            <p>{t("所有旅行都留在这台设备里")}</p>
          </div>
        </header>

        <label className="rf-history__search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("搜索旅行或城市")}
            aria-label={t("搜索历史旅行")}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("清空")}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </label>

        {trips === null ? (
          <p className="rf-history__head p">{t("正在读取本地行程…")}</p>
        ) : filtered.length === 0 ? (
          <div className="rf-history__empty">
            <span className="rf-history__empty-icon">
              <Icon name={query ? "search" : "clock"} size={25} />
            </span>
            <h2>{query ? t("没有找到匹配的旅行") : t("还没有历史行程")}</h2>
            <p>
              {query
                ? t("换一个旅行名称或城市试试。")
                : t("导入一份攻略，或手动建立第一条旅行路书。")}
            </p>
            {!query && (
              <button type="button" onClick={() => navigate("/new")}>
                {t("新建行程")}
              </button>
            )}
          </div>
        ) : (
          <div className="rf-history__list">
            {filtered.map((trip) => {
              const stops = totalStops(trip);
              const visited = visitedStops(trip);
              const progress =
                stops > 0 ? Math.round((visited / stops) * 100) : 0;
              return (
                <article className="rf-history-card" key={trip.id}>
                  <button
                    type="button"
                    className="rf-history-card__main"
                    onClick={() =>
                      navigate(`/trip/${trip.id}`, {
                        viewTransition: true,
                        flushSync: true,
                      })
                    }
                  >
                    <span className="rf-history-card__thumb">
                      <MiniRoute stops={trip.days[0]?.stops ?? []} variant="thumb" />
                    </span>
                    <span className="rf-history-card__text">
                      <h2>{trip.title}</h2>
                      <p>
                        {[
                          trip.cities[0],
                          formatDateRange(trip.startDate, trip.endDate),
                          `${stops} ${stopUnit(stops)}`,
                          `${t("完成")} ${progress}%`,
                          formatShortDate(trip.updatedAt.slice(0, 10)),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="rf-history-card__more"
                    onClick={(event) => {
                      setMenuTrip(trip);
                      setMenuRect(event.currentTarget.getBoundingClientRect());
                    }}
                    aria-label={t("更多")}
                  >
                    <Icon name="more" size={18} />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ContextMenu
        open={Boolean(menuTrip)}
        rect={menuRect}
        kindLabel={t("历史行程")}
        title={menuTrip?.title ?? ""}
        subtitle={
          menuTrip
            ? [
                menuTrip.cities[0],
                formatDateRange(menuTrip.startDate, menuTrip.endDate),
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        actions={actions}
        rename={
          menuTrip
            ? {
                label: t("重命名"),
                value: menuTrip.title,
                onSave: (value) => void renameTrip(menuTrip, value),
              }
            : undefined
        }
        onClose={() => {
          setMenuTrip(null);
          setMenuRect(null);
        }}
      />

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
