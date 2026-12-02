import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { PoiMatchSheet } from "../components/PoiMatchSheet";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { DatePicker } from "../features/dialogs/DatePicker";
import {
  clearImportDraft,
  readImportDraft,
  sourceDocumentsFromDraft,
  type ImportDraft,
} from "../features/import/importDraft";
import { friendlyImportWarnings } from "../features/import/warnings";
import { addDays, isoDate } from "../lib/format";
import { useT } from "../lib/i18n";
import { createId } from "../lib/id";
import { choosePoiMatch } from "../lib/poiMatch";
import { ApiError, api } from "../services/api";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { ExtractedStop, PoiCandidate } from "../types/api";
import type { Stop, TransportMode, Trip, TripDay } from "../types/trip";

type StopMatchState = "searching" | "matched" | "ambiguous" | "unmatched" | "skipped";

interface ConfirmStop extends ExtractedStop {
  key: string;
  candidates: PoiCandidate[];
  selected: PoiCandidate | null;
  matchState: StopMatchState;
  matchError: string | null;
}

interface ConfirmDay {
  dayNumber: number;
  date: string | null;
  title: string;
  city: string | null;
  notes: string;
  stops: ConfirmStop[];
}

function toConfirmDays(draft: ImportDraft): ConfirmDay[] {
  return draft.plan.days.map((day, dayIndex) => ({
    dayNumber: day.dayNumber,
    date: day.date,
    title: day.title,
    city: day.city,
    notes: day.notes,
    stops: day.stops.map((stop, stopIndex) => ({
      ...stop,
      key: `stop-${dayIndex}-${stopIndex}`,
      candidates: [],
      selected: null,
      matchState: "searching",
      matchError: null,
    })),
  }));
}

function friendlyMatchError(caught: unknown): string {
  if (caught instanceof ApiError) {
    if (caught.code === "POI_NOT_FOUND") return "没有搜到匹配地点";
    if (
      caught.code === "AMAP_RATE_LIMITED" ||
      caught.code === "AMAP_QUOTA_EXCEEDED"
    ) {
      return "搜索有点忙，稍后再试";
    }
    return "暂时没搜到地点";
  }
  return "暂时没搜到地点";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function ImportConfirmPage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const defaultTransport = useSettings((state) => state.defaultTransport);
  const [draft] = useState(() => readImportDraft());
  const [title, setTitle] = useState(draft?.plan.title || "");
  const [city, setCity] = useState(draft?.city || draft?.plan.cities[0] || "");
  const [startDate, setStartDate] = useState(draft?.plan.startDate || isoDate(new Date()));
  const [days, setDays] = useState<ConfirmDay[]>(() => (draft ? toConfirmDays(draft) : []));
  const [unassignedStops, setUnassignedStops] = useState<ExtractedStop[]>(
    () => draft?.plan.unassignedStops ?? [],
  );
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef(0);
  const startedRef = useRef(false);

  const importMode: TransportMode =
    defaultTransport === "unknown" ? "walking" : defaultTransport;
  const importWarnings = draft
    ? friendlyImportWarnings([...draft.plan.warnings, ...draft.plan.conflicts])
    : [];

  useEffect(() => {
    if (!draft) navigate("/import", { replace: true, viewTransition: true, flushSync: true });
  }, [draft, navigate]);

  const updateStop = (key: string, patch: Partial<ConfirmStop>) => {
    setDays((current) =>
      current.map((day) => ({
        ...day,
        stops: day.stops.map((stop) => (stop.key === key ? { ...stop, ...patch } : stop)),
      })),
    );
  };

  const runMatching = async (force: boolean) => {
    if (!draft) return;
    const runId = ++runRef.current;
    setBatchBusy(true);
    setBatchError(null);

    const entries = days.flatMap((day) =>
      day.stops.map((stop) => ({ key: stop.key, name: stop.originalName, dayCity: day.city })),
    );
    for (const entry of entries) {
      if (runId !== runRef.current) return;
      const stop = days
        .flatMap((day) => day.stops)
        .find((item) => item.key === entry.key);
      if (!stop || (stop.matchState === "skipped" && !force)) continue;
      updateStop(entry.key, { matchState: "searching", matchError: null });
      try {
        const result = await api.searchPoi({
          keyword: entry.name,
          city: city.trim() || entry.dayCity || undefined,
          limit: 6,
        });
        const decision = choosePoiMatch(entry.name, city.trim() || entry.dayCity, result.candidates);
        updateStop(entry.key, {
          candidates: decision.ranked,
          selected: decision.state === "matched" ? decision.recommended : null,
          name:
            decision.state === "matched" && decision.recommended
              ? decision.recommended.name
              : undefined,
          address:
            decision.state === "matched" && decision.recommended
              ? decision.recommended.address
              : undefined,
          matchState: decision.state,
          matchError: null,
        });
      } catch (caught) {
        const apiError = caught instanceof ApiError ? caught : null;
        updateStop(entry.key, {
          matchState: "unmatched",
          matchError: friendlyMatchError(caught),
        });
        if (
          apiError?.code === "AMAP_RATE_LIMITED" ||
          apiError?.code === "AMAP_QUOTA_EXCEEDED"
        ) {
          setBatchError("地点搜索有点忙，已暂停批量匹配；可以稍后点“重新匹配”。");
          break;
        }
      }
      await delay(220);
    }
    if (runId === runRef.current) {
      setDays((current) =>
        current.map((day) => ({
          ...day,
          stops: day.stops.map((stop) =>
            stop.matchState === "searching"
              ? { ...stop, matchState: "unmatched", matchError: "批量匹配未完成，请重试" }
              : stop,
          ),
        })),
      );
      setBatchBusy(false);
    }
  };

  useEffect(() => {
    if (!draft || startedRef.current) return;
    startedRef.current = true;
    void runMatching(false);
    // The initial batch runs once; later cities use the explicit button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const allStops = days.flatMap((day) => day.stops);
  const unresolved = allStops.filter((stop) => stop.matchState !== "matched").length;
  const editingStop = allStops.find((stop) => stop.key === editingKey) ?? null;
  const editingDayIndex = editingStop
    ? days.findIndex((day) => day.stops.some((stop) => stop.key === editingStop.key))
    : -1;
  const editingDay = editingDayIndex >= 0 ? days[editingDayIndex] : null;
  const editingIndexInDay =
    editingStop && editingDay
      ? editingDay.stops.findIndex((stop) => stop.key === editingStop.key)
      : -1;
  const matchingNow = allStops.filter((stop) => stop.matchState === "searching").length;

  const moveEditingStopToDay = (targetDayIndex: number) => {
    if (!editingStop || editingDayIndex < 0 || targetDayIndex === editingDayIndex) {
      return;
    }
    if (targetDayIndex < 0 || targetDayIndex >= days.length) return;
    setDays((current) => {
      const source = current[editingDayIndex];
      const stop = source?.stops.find((item) => item.key === editingStop.key);
      if (!source || !stop) return current;
      return current.map((day, index) => {
        if (index === editingDayIndex) {
          return {
            ...day,
            stops: day.stops
              .filter((item) => item.key !== stop.key)
              .map((item, order) => ({ ...item, order: order + 1 })),
          };
        }
        if (index === targetDayIndex) {
          return {
            ...day,
            stops: [...day.stops, { ...stop, order: day.stops.length + 1 }],
          };
        }
        return day;
      });
    });
  };

  const assignUnassignedStop = (index: number, targetDayIndex: number) => {
    const extracted = unassignedStops[index];
    if (!extracted || !days[targetDayIndex]) return;
    const stop: ConfirmStop = {
      ...extracted,
      key: `assigned-${createId()}`,
      candidates: [],
      selected: null,
      matchState: "unmatched",
      matchError: null,
    };
    setDays((current) =>
      current.map((day, dayIndex) =>
        dayIndex === targetDayIndex
          ? {
              ...day,
              stops: [
                ...day.stops,
                { ...stop, order: day.stops.length + 1 },
              ],
            }
          : day,
      ),
    );
    setUnassignedStops((current) => current.filter((_, i) => i !== index));
  };

  const moveEditingStopInDay = (direction: -1 | 1) => {
    if (!editingStop || !editingDay || editingIndexInDay < 0) return;
    const target = editingIndexInDay + direction;
    if (target < 0 || target >= editingDay.stops.length) return;
    setDays((current) =>
      current.map((day, index) => {
        if (index !== editingDayIndex) return day;
        const stops = [...day.stops];
        [stops[editingIndexInDay], stops[target]] = [
          stops[target],
          stops[editingIndexInDay],
        ];
        return {
          ...day,
          stops: stops.map((stop, order) => ({ ...stop, order: order + 1 })),
        };
      }),
    );
  };

  const selectCandidate = (candidate: PoiCandidate) => {
    if (!editingKey) return;
    updateStop(editingKey, {
      selected: candidate,
      name: candidate.name,
      address: candidate.address,
      city: candidate.city ?? undefined,
      matchState: "matched",
      matchError: null,
    });
    setEditingKey(null);
  };

  const selectManualLocation = (coordinates: {
    longitude: number;
    latitude: number;
  }) => {
    if (!editingStop) return;
    updateStop(editingStop.key, {
      selected: {
        poiId: "",
        name: editingStop.name,
        address: editingStop.address,
        city: editingStop.city ?? (city.trim() || null),
        longitude: coordinates.longitude,
        latitude: coordinates.latitude,
        category: null,
      },
      matchState: "matched",
      matchError: null,
      informationSource: "user_confirmed",
    });
    setEditingKey(null);
  };

  const skipMatch = () => {
    if (!editingKey) return;
    updateStop(editingKey, { selected: null, matchState: "skipped", matchError: null });
    setEditingKey(null);
  };

  const stopToModel = (
    stop: ConfirmStop,
    order: number,
    sourceDocumentId: string | null,
  ): Stop => {
    const selected = stop.selected;
    const hasCoordinates =
      selected !== null && selected.longitude !== null && selected.latitude !== null;
    return {
      id: `stop-${createId()}`,
      order,
      originalName: stop.originalName,
      name: stop.name || selected?.name || stop.originalName,
      category: selected?.category ?? null,
      city: selected?.city ?? stop.city ?? city.trim() ?? null,
      address: stop.address ?? selected?.address ?? null,
      poiId: selected?.poiId || null,
      coordinates:
        hasCoordinates && selected
          ? {
              longitude: selected.longitude as number,
              latitude: selected.latitude as number,
              coordinateSystem: "GCJ-02",
            }
          : null,
      arrivalTime: stop.arrivalTime,
      departureTime: null,
      stayMinutes: stop.stayMinutes,
      transportToNext:
        stop.transportToNext === "unknown" ? importMode : stop.transportToNext,
      required: stop.required,
      optional: stop.optional,
      orderLocked: false,
      timeLocked: false,
      status: "pending",
      matchStatus: hasCoordinates
        ? "confirmed"
        : stop.matchState === "ambiguous"
          ? "ambiguous"
          : "unmatched",
      sourceText: stop.sourceText ?? null,
      sourceDocumentId,
      informationSource: stop.informationSource,
      notes: stop.notes,
    };
  };

  const generate = async () => {
    if (!draft || saving || matchingNow > 0) return;
    if (unresolved > 0) {
      const message = t(
        "还有 {count} 个地点没有匹配。生成后它们仍会保留在行程里，但不会参与道路规划。",
      ).replace("{count}", String(unresolved));
      if (
        !(await askConfirm({
          title: t("还有地点没有匹配"),
          message,
          confirmLabel: t("继续生成"),
          cancelLabel: t("返回匹配"),
        }))
      ) {
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const sourceDocuments = sourceDocumentsFromDraft(draft);
      const sourceDocumentId = sourceDocuments[0]?.id ?? null;
      const baseStart = startDate || isoDate(new Date());
      const tripDays: TripDay[] = days.map((day, index) => {
        const dayDate = day.date || addDays(baseStart, index);
        return {
          id: `day-${createId()}`,
          dayNumber: index + 1,
          date: dayDate,
          title: day.title || `第 ${index + 1} 天`,
          city: day.city ?? (city.trim() || null),
          defaultTransport: importMode,
          stops: day.stops.map((stop, stopIndex) =>
            stopToModel(stop, stopIndex + 1, sourceDocumentId),
          ),
          segments: [],
          notes: day.notes ?? "",
        };
      });
      const now = new Date().toISOString();
      const trip: Trip = {
        id: `trip-${createId()}`,
        schemaVersion: 1,
        title: title.trim() || draft.plan.title || t("我的行程"),
        travelMode: importMode,
        cities: city.trim() ? [city.trim()] : draft.plan.cities,
        startDate: tripDays[0]?.date ?? null,
        endDate: tripDays[tripDays.length - 1]?.date ?? null,
        days: tripDays,
        unassignedStops: unassignedStops.map((stop, index) => {
          const confirmStop: ConfirmStop = {
            ...stop,
            key: `unassigned-${index}`,
            candidates: [],
            selected: null,
            matchState: "unmatched",
            matchError: null,
          };
          return stopToModel(confirmStop, index + 1, sourceDocumentId);
        }),
        sourceDocuments,
        createdAt: now,
        updatedAt: now,
      };
      await storage.saveTrip(trip);
      clearImportDraft();
      navigate(`/trip/${trip.id}`, { viewTransition: true, flushSync: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "生成行程失败，请稍后再试");
    } finally {
      setSaving(false);
    }
  };

  if (!draft) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("导入结果已失效，请重新导入。")}</p>
        <button
          type="button"
          className="rf-btn rf-btn--primary"
          onClick={() => navigate("/import", { viewTransition: true, flushSync: true })}
        >
          {t("重新导入")}
        </button>
      </div>
    );
  }

  return (
    <div className="rf-app">
      <div className="rf-confirm">
        <header className="rf-confirm__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate(-1)}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-confirm__brand">
            {draft.plan.source === "ai" ? t("AI 识别") : t("本地解析")}
          </span>
          <span style={{ width: 40 }} />
        </header>

        <h1 className="rf-display rf-confirm__title">{t("确认行程")}</h1>

        <section className="rf-confirm__card">
          <label className="rf-field">
            <span>{t("行程名称")}</span>
            <input
              className="rf-confirm__name"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={60}
            />
          </label>
          <div className="rf-confirm__grid">
            <label className="rf-field">
              <span>{t("城市")}</span>
              <input
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder={t("例如：西安")}
                maxLength={50}
              />
            </label>
            <label className="rf-field">
              <span>{t("出发日期")}</span>
              <DatePicker
                value={startDate}
                onChange={setStartDate}
                ariaLabel={t("出发日期")}
              />
            </label>
          </div>
          <div className="rf-confirm__source">
            <span>
              {t("来源")} · {draft.plan.source === "ai" ? t("AI 识别") : t("本地解析")}
            </span>
            <button
              type="button"
              className={`rf-confirm__rematch ${batchBusy ? "" : "rf-breathe-soft"}`}
              onClick={() => void runMatching(true)}
              disabled={batchBusy}
            >
              {batchBusy ? t("匹配中…") : t("重新匹配")}
            </button>
          </div>
        </section>

        {importWarnings.length > 0 && (
          <section className="rf-confirm__warnings">
            {importWarnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </section>
        )}

        {batchError && (
          <p className="rf-confirm__batch-error">
            {batchError}
            <button type="button" onClick={() => void runMatching(true)}>
              {t("重新匹配")}
            </button>
          </p>
        )}

        {days.map((day, dayIndex) => (
          <section key={`${day.dayNumber}-${dayIndex}`} className="rf-confirm__day">
            <div className="rf-confirm__day-head">
              <div>
                <span className="rf-confirm__day-label">Day {dayIndex + 1}</span>
                <h2 className="rf-display">{day.title || `第 ${dayIndex + 1} 天`}</h2>
              </div>
              <DatePicker
                className="rf-confirm__date"
                value={day.date ?? ""}
                onChange={(next) =>
                  setDays((current) =>
                    current.map((item, index) =>
                      index === dayIndex ? { ...item, date: next || null } : item,
                    ),
                  )
                }
                ariaLabel={t("日期")}
              />
            </div>

            <div className="rf-confirm__stops">
              {day.stops.map((stop, stopIndex) => (
                <button
                  key={stop.key}
                  type="button"
                  className={`rf-confirm-stop rf-confirm-stop--${stop.matchState}`}
                  onClick={() => setEditingKey(stop.key)}
                >
                  <span className="rf-confirm-stop__num rf-glass-num">{stopIndex + 1}</span>
                  <span className="rf-confirm-stop__main">
                    <span className="rf-confirm-stop__name">
                      {stop.name || stop.originalName}
                    </span>
                    <span className="rf-confirm-stop__meta">
                      {stop.matchState === "matched" && stop.selected
                        ? [
                            stop.selected.poiId ? "" : t("地图选点"),
                            stop.selected.name !== stop.name ? stop.selected.name : "",
                            stop.selected.address,
                          ]
                            .filter(Boolean)
                            .join(" · ") || t("已确认地点")
                        : stop.matchState === "ambiguous"
                        ? t("有多个候选，点这里确认")
                        : stop.matchState === "unmatched"
                          ? stop.matchError || t("没有找到匹配地点")
                          : stop.matchState === "skipped"
                            ? t("暂不匹配，保留地点")
                            : t("匹配中…")}
                    </span>
                  </span>
                  <span
                    className={`rf-confirm-stop__prov rf-confirm-stop__prov--${stop.informationSource}`}
                    title={
                      stop.informationSource === "inferred"
                        ? stop.sourceText || t("根据上下文推测")
                        : undefined
                    }
                  >
                    {stop.informationSource === "explicit"
                      ? t("原文")
                      : stop.informationSource === "inferred"
                        ? t("AI 推测")
                        : t("已确认")}
                  </span>
                  <span className={`rf-confirm-stop__badge rf-confirm-stop__badge--${stop.matchState}`}>
                    {stop.matchState === "matched"
                      ? t("已匹配")
                      : stop.matchState === "ambiguous"
                        ? t("需确认")
                        : stop.matchState === "unmatched"
                          ? t("未找到")
                          : stop.matchState === "skipped"
                            ? t("暂不匹配")
                            : t("匹配中")}
                  </span>
                  <Icon name="chevronRight" size={15} className="rf-chev" />
                </button>
              ))}
            </div>
          </section>
        ))}

        {unassignedStops.length > 0 && (
          <section className="rf-confirm__warnings">
            <p>
              {t("有 {count} 个地点没有日期归属，可归入某一天或保留在未分配地点中。").replace(
                "{count}",
                String(unassignedStops.length),
              )}
            </p>
            {unassignedStops.map((stop, index) => (
              <div className="rf-confirm__unassigned" key={`${stop.originalName}-${stop.order}-${index}`}>
                <span>· {stop.originalName}</span>
                <select
                  value=""
                  onChange={(event) => {
                    if (event.target.value === "") return;
                    assignUnassignedStop(index, Number(event.target.value));
                  }}
                  aria-label={t("归入日期")}
                >
                  <option value="">{t("归入 Day…")}</option>
                  {days.map((_, dayIndex) => (
                    <option key={dayIndex} value={dayIndex}>
                      Day {dayIndex + 1}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </section>
        )}

        {error && <p className="rf-note rf-note--danger">{error}</p>}

        <div className="rf-confirm__footer-spacer" />
      </div>

      <div className="rf-confirm__footer rf-glass">
        <span className="rf-confirm__footer-text">
          {batchBusy || matchingNow > 0
            ? t("正在匹配地点…")
            : unresolved > 0
              ? t("还有 {count} 个地点未匹配").replace("{count}", String(unresolved))
              : t("地点已准备好")}
        </span>
        <button
          type="button"
          className={`rf-btn rf-btn--primary rf-confirm__generate ${
            saving || batchBusy || matchingNow > 0 ? "" : "rf-breathe"
          }`}
          disabled={saving || batchBusy || matchingNow > 0}
          onClick={() => void generate()}
        >
          {saving ? t("生成中…") : t("生成路书")}
        </button>
      </div>

      <PoiMatchSheet
        open={Boolean(editingStop)}
        stopName={editingStop?.originalName ?? ""}
        initialCity={city}
        candidates={editingStop?.candidates ?? []}
        selected={editingStop?.selected ?? null}
        onClose={() => setEditingKey(null)}
        onSelect={selectCandidate}
        onSkip={skipMatch}
        onManualLocation={selectManualLocation}
        details={
          editingStop && editingDay
            ? {
                name: editingStop.name,
                address: editingStop.address,
                arrivalTime: editingStop.arrivalTime,
                stayMinutes: editingStop.stayMinutes,
                transportToNext: editingStop.transportToNext,
                required: editingStop.required,
                optional: editingStop.optional,
                notes: editingStop.notes,
                informationSource: editingStop.informationSource,
                dayIndex: editingDayIndex,
                dayCount: days.length,
                indexInDay: editingIndexInDay,
                dayStopCount: editingDay.stops.length,
              }
            : null
        }
        onDetailsChange={(patch) => {
          if (editingStop) updateStop(editingStop.key, patch);
        }}
        onMoveToDay={moveEditingStopToDay}
        onMoveInDay={moveEditingStopInDay}
      />
    </div>
  );
}
