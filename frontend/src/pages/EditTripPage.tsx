import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AddStopSheet } from "../components/AddStopSheet";
import { ContextMenu, type ContextMenuAction } from "../components/ContextMenu";
import { Icon } from "../components/Icon";
import { StopEditorSheet } from "../components/StopEditorSheet";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { DatePicker } from "../features/dialogs/DatePicker";
import { invalidateSegments } from "../features/trips/daySegments";
import { addDays, formatDayTitle, isoDate, MODE_LABEL, stopUnit } from "../lib/format";
import { useT } from "../lib/i18n";
import { useRemoteDataChange } from "../lib/useRemoteDataChange";
import { createId } from "../lib/id";
import { reflowArrivalTimes } from "../lib/schedule";
import { tripTravelMode } from "../lib/travelModes";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { PoiCandidate } from "../types/api";
import type { Stop, Trip, TripDay } from "../types/trip";

function historySnapshot(trip: Trip): Trip {
  return {
    ...trip,
    days: trip.days.map((day) => ({ ...day, segments: [] })),
  };
}

export default function EditTripPage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDay = Number(searchParams.get("day"));
  const t = useT();
  const askConfirm = useConfirm();
  const defaultTransport = useSettings((state) => state.defaultTransport);
  const reduceMotion = useSettings((state) => state.reduceMotion);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [dayIndex, setDayIndex] = useState(
    Number.isInteger(requestedDay) && requestedDay > 0 ? requestedDay - 1 : 0,
  );
  const [notFound, setNotFound] = useState(false);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);
  const [replaceStopId, setReplaceStopId] = useState<string | null>(null);
  const [addStopOpen, setAddStopOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [historyCount, setHistoryCount] = useState(0);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [pendingSave, setPendingSave] = useState<Trip | null>(null);
  const [remoteTripChange, setRemoteTripChange] = useState(false);
  const handleRemoteDataChange = useCallback(
    (event: { entityType: string; entityId: string }) => {
      if (event.entityType === "trip" && event.entityId === tripId) {
        setRemoteTripChange(true);
      }
    },
    [tripId],
  );
  useRemoteDataChange(handleRemoteDataChange);
  const historyRef = useRef<Trip[]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    id: string;
    startY: number;
    pointerY: number;
    startScroll: number;
    height: number;
    scrollEl: HTMLElement | null;
    rows: Array<{ id: string; index: number; center: number }>;
  } | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const flipRectsRef = useRef<Map<string, number> | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragShift, setDragShift] = useState(0);
  const [dragHeight, setDragHeight] = useState(0);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);
  const editDayRailRef = useRef<HTMLDivElement | null>(null);
  const editDayInnerRef = useRef<HTMLDivElement | null>(null);
  const [editDayIndicator, setEditDayIndicator] = useState({ left: 0, width: 0 });
  const [contextTarget, setContextTarget] = useState<
    | { kind: "day"; index: number; rect: DOMRect }
    | { kind: "stop"; stopId: string; index: number; rect: DOMRect }
    | null
  >(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number; target: unknown } | null>(null);
  const longPressOpened = useRef(false);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const inner = editDayInnerRef.current;
    const active = inner?.querySelector<HTMLElement>("button.is-active");
    if (!inner || !active) return;
    setEditDayIndicator({ left: active.offsetLeft, width: active.offsetWidth });
  }, [dayIndex, trip?.days.length]);

  useEffect(() => {
    const rail = editDayRailRef.current;
    const active = rail?.querySelector<HTMLElement>("button.is-active");
    if (!rail || !active) return;
    active.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [dayIndex, trip?.days.length, reduceMotion]);

  useEffect(() => {
    if (!tripId) {
      setNotFound(true);
      return;
    }
    let active = true;
    Promise.all([storage.getTrip(tripId), storage.getHistory(tripId)])
      .then(([found, snapshots]) => {
        if (!active) return;
        if (found) {
          setTrip(found);
          setDayIndex((current) => (current >= found.days.length ? 0 : current));
          historyRef.current = snapshots
            .map(historySnapshot)
            .slice(-20);
          setHistoryCount(historyRef.current.length);
        } else {
          setNotFound(true);
        }
      })
      .catch(() => {
        if (active) setNotFound(true);
      });
    return () => {
      active = false;
    };
  }, [tripId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const beginLongPress = (
    event: ReactPointerEvent<HTMLElement>,
    target: { kind: "day"; index: number } | { kind: "stop"; stopId: string; index: number },
  ) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearLongPress();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    longPressStart.current = { x: event.clientX, y: event.clientY, target };
    longPressOpened.current = false;
    suppressClick.current = false;
    longPressTimer.current = window.setTimeout(() => {
      longPressOpened.current = true;
      suppressClick.current = true;
      setContextTarget({ ...target, rect });
      longPressTimer.current = null;
    }, 420);
  };

  const moveLongPress = (event: ReactPointerEvent<HTMLElement>) => {
    const start = longPressStart.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
      clearLongPress();
      longPressStart.current = null;
    }
  };

  const endLongPress = () => {
    clearLongPress();
    longPressStart.current = null;
    if (longPressOpened.current) {
      window.setTimeout(() => {
        suppressClick.current = false;
        longPressOpened.current = false;
      }, 500);
    }
  };

  const consumeLongPressClick = () => {
    if (!suppressClick.current) return false;
    suppressClick.current = false;
    return true;
  };

  const day = trip?.days[dayIndex];
  const stops = day?.stops ?? [];
  const tripMode = trip ? tripTravelMode(trip) : defaultTransport;
  const editingStop = stops.find((stop) => stop.id === editingStopId) ?? null;
  const replacingStop = stops.find((stop) => stop.id === replaceStopId) ?? null;
  const displayStops = previewOrder
    ? previewOrder
        .map((id) => stops.find((stop) => stop.id === id))
        .filter((stop): stop is Stop => Boolean(stop))
    : stops;
  const dragSourceIndex = dragId ? stops.findIndex((stop) => stop.id === dragId) : -1;
  const rowDisplayIndex = (index: number): number => {
    if (!dragId || overIndex === null || dragSourceIndex < 0) return index;
    if (index === dragSourceIndex) return overIndex;
    if (overIndex > dragSourceIndex && index > dragSourceIndex && index <= overIndex) {
      return index - 1;
    }
    if (overIndex < dragSourceIndex && index >= overIndex && index < dragSourceIndex) {
      return index + 1;
    }
    return index;
  };
  const liveTimes =
    dragId && overIndex !== null
      ? new Map(
          reflowArrivalTimes(
            stops
              .map((stop, index) => ({ stop, visual: rowDisplayIndex(index) }))
              .sort((a, b) => a.visual - b.visual)
              .map((item) => item.stop),
          ).map((stop) => [stop.id, stop.arrivalTime]),
        )
      : null;
  const rowTransform = (index: number): string | undefined => {
    if (!dragId) return undefined;
    if (index === dragSourceIndex) return `translateY(${dragShift}px)`;
    if (overIndex === null || dragHeight === 0) return undefined;
    let shift = 0;
    if (overIndex > dragSourceIndex && index > dragSourceIndex && index <= overIndex) {
      shift = -dragHeight;
    } else if (overIndex < dragSourceIndex && index >= overIndex && index < dragSourceIndex) {
      shift = dragHeight;
    }
    return shift === 0 ? undefined : `translateY(${shift}px)`;
  };
  const systemReduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // FLIP: runs once on drop. Keeping the list stable during the drag avoids
  // repeated cancel/restart animations (the source of the previous flicker).
  useLayoutEffect(() => {
    const previous = flipRectsRef.current;
    if (!previous || !listRef.current) return;
    flipRectsRef.current = null;
    if (reduceMotion || systemReduceMotion) return;

    listRef.current.querySelectorAll<HTMLElement>("[data-stop-id]").forEach((element) => {
      const id = element.dataset.stopId;
      if (!id) return;
      const before = previous.get(id);
      if (before === undefined) return;
      const after = element.getBoundingClientRect().top;
      const delta = before - after;
      if (Math.abs(delta) < 1) return;
      element.getAnimations().forEach((animation) => animation.cancel());
      element.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
        { duration: 320, easing: "cubic-bezier(.22,1,.36,1)" },
      );
    });
  }, [previewOrder, reduceMotion, systemReduceMotion]);

  const markSaved = () => {
    setSaveState("saved");
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => setSaveState("idle"), 1600);
  };

  const commit = async (next: Trip) => {
    if (!trip) return;
    historyRef.current = [
      ...historyRef.current.slice(-19),
      historySnapshot(trip),
    ];
    setHistoryCount(historyRef.current.length);
    void storage.saveHistory(trip.id, historyRef.current).catch(() => {
      setToast(t("保存失败，请稍后再试"));
    });
    const updated = { ...next, updatedAt: new Date().toISOString() };
    setSaveState("saving");
    setPendingSave(null);
    try {
      await storage.saveTrip(updated);
      setTrip(updated);
      setPendingSave(null);
      markSaved();
    } catch {
      // Keep the user's edit visible and retryable instead of silently
      // reverting to the last persisted revision.
      setTrip(updated);
      setPendingSave(updated);
      setSaveState("error");
      setToast(t("保存失败，当前修改仍保留在页面，可点击状态重试。"));
    }
  };

  const retryPendingSave = async () => {
    if (!pendingSave) return;
    setSaveState("saving");
    try {
      await storage.saveTrip(pendingSave);
      setTrip(pendingSave);
      setPendingSave(null);
      markSaved();
    } catch {
      setSaveState("error");
      setToast(t("保存仍然失败，请检查浏览器存储空间后重试。"));
    }
  };

  const undo = async () => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    setHistoryCount(historyRef.current.length);
    setSaveState("saving");
    try {
      await storage.saveTrip(previous);
      await storage
        .saveHistory(previous.id, historyRef.current)
        .catch(() => setToast(t("保存失败，请稍后再试")));
      setTrip(previous);
      setEditingStopId(null);
      markSaved();
      setToast(t("已撤销"));
    } catch {
      setSaveState("error");
      setToast(t("保存失败，请稍后再试"));
    }
  };

  const withDay = (base: Trip, index: number, updater: (item: TripDay) => TripDay): Trip => ({
    ...base,
    days: base.days.map((item, i) => (i === index ? updater(item) : item)),
  });

  const deleteStop = (index: number) => {
    if (!trip || !day) return;
    const target = day.stops[index];
    if (!target) return;
    const nextStops = day.stops
      .filter((_, i) => i !== index)
      .map((stop, i) => ({ ...stop, order: i + 1 }));
    void commit(
      withDay(trip, dayIndex, (item) => ({
        ...item,
        stops: nextStops,
        segments: invalidateSegments(item.segments, new Set([target.id])),
      })),
    );
  };

  const updateStop = (stopId: string, patch: Partial<Stop>) => {
    if (!trip || !day) return;
    const current = day.stops.find((stop) => stop.id === stopId);
    if (!current) return;
    const nextStops = day.stops.map((stop) =>
      stop.id === stopId ? { ...stop, ...patch } : stop,
    );
    const coordinatesChanged =
      "coordinates" in patch &&
      JSON.stringify(patch.coordinates ?? null) !==
        JSON.stringify(current.coordinates ?? null);
    const poiChanged = "poiId" in patch && patch.poiId !== current.poiId;
    const transportChanged =
      "transportToNext" in patch &&
      patch.transportToNext !== current.transportToNext;
    void commit(
      withDay(trip, dayIndex, (item) => {
        let segments = item.segments;
        if (coordinatesChanged || poiChanged) {
          segments = invalidateSegments(segments, new Set([stopId]));
        } else if (transportChanged) {
          // Only the leg leaving this stop depends on its outgoing mode.
          segments = segments.filter((segment) => segment.fromStopId !== stopId);
        }
        return { ...item, stops: nextStops, segments };
      }),
    );
  };

  const moveStopToDay = (stopId: string, target: number) => {
    if (!trip || !day || target === dayIndex || target < 0 || target >= trip.days.length) return;
    const stop = day.stops.find((item) => item.id === stopId);
    if (!stop) return;
    const next: Trip = {
      ...trip,
      days: trip.days.map((item, index) => {
        if (index === dayIndex) {
          return {
            ...item,
            stops: item.stops
              .filter((s) => s.id !== stopId)
              .map((s, i) => ({ ...s, order: i + 1 })),
            segments: invalidateSegments(item.segments, new Set([stopId])),
          };
        }
        if (index === target) {
          return {
            ...item,
            stops: [...item.stops, { ...stop, order: item.stops.length + 1 }],
            segments: invalidateSegments(item.segments, new Set([stopId])),
          };
        }
        return item;
      }),
    };
    void commit(next);
    setEditingStopId(null);
    setToast(t("已移动"));
  };

  const updateDayDate = (value: string) => {
    if (!trip) return;
    const days = trip.days.map((item, index) =>
      index === dayIndex ? { ...item, date: value || null } : item,
    );
    const dated = days.filter((item) => item.date);
    void commit({
      ...trip,
      days,
      startDate: dated[0]?.date ?? null,
      endDate: dated[dated.length - 1]?.date ?? null,
    });
  };

  const moveStopBy = async (stopId: string, direction: -1 | 1) => {
    if (!trip || !day) return;
    const from = day.stops.findIndex((stop) => stop.id === stopId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= day.stops.length) return;
    const ordered = [...day.stops];
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    const reordered = ordered.map((stop, index) => ({ ...stop, order: index + 1 }));
    const timeLocked = reordered.some((stop) => stop.timeLocked);
    const reflowed = reflowArrivalTimes(reordered);
    const timesChanged = reflowed.some(
      (stop, index) => stop.arrivalTime !== reordered[index]?.arrivalTime,
    );
    await commit(withDay(trip, dayIndex, (item) => ({ ...item, stops: reflowed })));
    if (timesChanged) {
      setToast(t("顺序已更新，时间已按新顺序重排"));
    } else if (timeLocked) {
      setToast(t("有锁定时间的站点，时间未自动调整"));
    }
  };

  const addStop = async (candidate: PoiCandidate) => {
    if (!trip || !day || candidate.longitude === null || candidate.latitude === null) return;
    const stop: Stop = {
      id: `stop-${createId()}`,
      order: day.stops.length + 1,
      originalName: candidate.name,
      name: candidate.name,
      category: candidate.category,
      city: candidate.city ?? trip.cities[0] ?? null,
      address: candidate.address,
      poiId: candidate.poiId || null,
      coordinates: {
        longitude: candidate.longitude,
        latitude: candidate.latitude,
        coordinateSystem: "GCJ-02",
      },
      arrivalTime: null,
      departureTime: null,
      stayMinutes: null,
      transportToNext: tripMode,
      required: false,
      optional: false,
      orderLocked: false,
      timeLocked: false,
      status: "pending",
      matchStatus: "confirmed",
      sourceText: null,
      sourceDocumentId: null,
      informationSource: "user_confirmed",
      notes: "",
    };
    await commit(
      withDay(trip, dayIndex, (item) => ({ ...item, stops: [...item.stops, stop] })),
    );
    setAddStopOpen(false);
    setToast(`${t("已添加")} ${candidate.name}`);
  };

  const replaceStop = async (stopId: string, candidate: PoiCandidate) => {
    if (!trip || !day || candidate.longitude === null || candidate.latitude === null) return;
    const longitude = candidate.longitude;
    const latitude = candidate.latitude;
    const nextStops = day.stops.map((stop) =>
      stop.id === stopId
        ? {
            ...stop,
            originalName: candidate.name,
            name: candidate.name,
            category: candidate.category,
            city: candidate.city ?? trip.cities[0] ?? null,
            address: candidate.address,
            poiId: candidate.poiId || null,
            coordinates: {
              longitude,
              latitude,
              coordinateSystem: "GCJ-02" as const,
            },
            matchStatus: "confirmed" as const,
            informationSource: "user_confirmed" as const,
          }
        : stop,
    );
    await commit(
      withDay(trip, dayIndex, (item) => ({
        ...item,
        stops: nextStops,
        segments: invalidateSegments(item.segments, new Set([stopId])),
      })),
    );
    setReplaceStopId(null);
    setToast(`${t("已更换")} ${candidate.name}`);
  };

  const selectDay = (index: number) => {
    setDayIndex(index);
    setEditingStopId(null);
    setReplaceStopId(null);
    dragRef.current = null;
    setDragId(null);
    setOverIndex(null);
    setPreviewOrder(null);
    const params = new URLSearchParams(searchParams);
    params.set("day", String(index + 1));
    setSearchParams(params, { replace: true });
  };

  const deleteDayAt = async (index: number, ask = true) => {
    if (!trip || trip.days.length <= 1) return;
    const message = t("确定删除 Day {n}？该天的地点和路线会一起删除。").replace(
      "{n}",
      String(index + 1),
    );
    if (
      ask &&
      !(await askConfirm({
        title: "删除这一天？",
        message,
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    const remaining = trip.days
      .filter((_, itemIndex) => itemIndex !== index)
      .map((item, itemIndex) => {
        const generated =
          item.title === `第 ${item.dayNumber} 天` || item.title === `Day ${item.dayNumber}`;
        return {
          ...item,
          dayNumber: itemIndex + 1,
          title: generated ? formatDayTitle(itemIndex + 1) : item.title,
        };
      });
    const updated: Trip = {
      ...trip,
      days: remaining,
      startDate: remaining[0]?.date ?? null,
      endDate: remaining[remaining.length - 1]?.date ?? null,
    };
    await commit(updated);
    const nextIndex = Math.min(index, remaining.length - 1);
    setDayIndex(nextIndex);
    setEditingStopId(null);
    setReplaceStopId(null);
    setDragId(null);
    setOverIndex(null);
    setPreviewOrder(null);
    const params = new URLSearchParams(searchParams);
    params.set("day", String(nextIndex + 1));
    setSearchParams(params, { replace: true });
    setToast(t("已删除这一天"));
  };

  const deleteDay = () => deleteDayAt(dayIndex);

  const renameDayAt = (index: number, title: string) => {
    if (!trip) return;
    const next: Trip = {
      ...trip,
      days: trip.days.map((item, itemIndex) =>
        itemIndex === index ? { ...item, title } : item,
      ),
    };
    void commit(next);
    setToast(t("已重命名"));
  };

  const renameStop = (stopId: string, name: string) => {
    updateStop(stopId, { name });
    setToast(t("已重命名"));
  };

  const addDay = async () => {
    if (!trip) return;
    const last = trip.days[trip.days.length - 1];
    const dayNumber = trip.days.length + 1;
    const baseDate = last?.date ?? trip.startDate ?? isoDate(new Date());
    const next: TripDay = {
      id: `day-${createId()}`,
      dayNumber,
      date: addDays(baseDate, 1),
      title: formatDayTitle(dayNumber),
      city: trip.cities[0] ?? null,
      defaultTransport: tripMode,
      stops: [],
      segments: [],
      notes: "",
    };
    await commit({ ...trip, days: [...trip.days, next] });
    setDayIndex(trip.days.length);
    const params = new URLSearchParams(searchParams);
    params.set("day", String(trip.days.length + 1));
    setSearchParams(params, { replace: true });
  };

  const updateTitle = (title: string) => {
    if (!trip || title === trip.title) return;
    void commit({ ...trip, title });
  };

  const captureFlipRects = () => {
    if (!listRef.current) return;
    const rects = new Map<string, number>();
    listRef.current.querySelectorAll<HTMLElement>("[data-stop-id]").forEach((element) => {
      const id = element.dataset.stopId;
      if (id) rects.set(id, element.getBoundingClientRect().top);
    });
    flipRectsRef.current = rects;
  };

  const updateDragTarget = (pointerY: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const scrollDelta = (drag.scrollEl?.scrollTop ?? 0) - drag.startScroll;
    let bestIndex: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    drag.rows.forEach((row) => {
      if (row.id === drag.id) return;
      const distance = Math.abs(pointerY - (row.center - scrollDelta));
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = row.index;
      }
    });
    if (bestIndex !== null) setOverIndex(bestIndex);
  };

  const onHandleDown = (stopId: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const list = listRef.current;
    const rowElement = event.currentTarget.closest<HTMLElement>("[data-stop-id]");
    const scrollEl = event.currentTarget.closest<HTMLElement>(".rf-edit");
    const rows = list
      ? Array.from(list.querySelectorAll<HTMLElement>("[data-stop-id]")).map((row) => {
          const rect = row.getBoundingClientRect();
          return {
            id: row.dataset.stopId ?? "",
            index: Number(row.dataset.stopIndex),
            center: rect.top + rect.height / 2,
          };
        })
      : [];
    const height = rowElement?.getBoundingClientRect().height ?? 0;
    dragRef.current = {
      id: stopId,
      startY: event.clientY,
      pointerY: event.clientY,
      startScroll: scrollEl?.scrollTop ?? 0,
      height,
      scrollEl,
      rows,
    };
    setDragId(stopId);
    setDragShift(0);
    setDragHeight(height);
    setOverIndex(stops.findIndex((stop) => stop.id === stopId));
    setPreviewOrder(null);
  };

  const onHandleMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.pointerY = event.clientY;
    const scrollDelta = (drag.scrollEl?.scrollTop ?? 0) - drag.startScroll;
    setDragShift(event.clientY - drag.startY + scrollDelta);
    updateDragTarget(event.clientY);
  };

  const finishDrag = async () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const from = stops.findIndex((stop) => stop.id === drag.id);
    const to = overIndex ?? from;
    if (!trip || !day || from < 0 || to < 0 || to >= stops.length || from === to) {
      setDragId(null);
      setDragShift(0);
      setDragHeight(0);
      setOverIndex(null);
      setPreviewOrder(null);
      return;
    }
    const ids = stops.map((stop) => stop.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    const ordered = ids
      .map((id) => stops.find((stop) => stop.id === id))
      .filter((stop): stop is Stop => Boolean(stop))
      .map((stop, index) => ({ ...stop, order: index + 1 }));
    const timeLocked = ordered.some((stop) => stop.timeLocked);
    const reflowed = reflowArrivalTimes(ordered);
    const timesChanged = reflowed.some(
      (stop, index) => stop.arrivalTime !== ordered[index]?.arrivalTime,
    );
    // Capture before the list is reordered and before the lifted row snaps
    // back, so every row can animate from its real on-screen position.
    captureFlipRects();
    setDragId(null);
    setDragShift(0);
    setDragHeight(0);
    setOverIndex(null);
    setPreviewOrder(ids);
    try {
      await commit(withDay(trip, dayIndex, (item) => ({ ...item, stops: reflowed })));
      if (timesChanged) {
        setToast(t("顺序已更新，时间已按新顺序重排"));
      } else if (timeLocked) {
        setToast(t("有锁定时间的站点，时间未自动调整"));
      }
    } finally {
      setPreviewOrder(null);
    }
  };

  const cancelDrag = () => {
    dragRef.current = null;
    setDragId(null);
    setDragShift(0);
    setDragHeight(0);
    setOverIndex(null);
    setPreviewOrder(null);
  };

  const finishDragRef = useRef(finishDrag);
  finishDragRef.current = finishDrag;
  const cancelDragRef = useRef(cancelDrag);
  cancelDragRef.current = cancelDrag;

  // Reordering happens once on drop, but the pointer can still leave the
  // handle; listen on the window so a release always ends the drag.
  useEffect(() => {
    if (!dragId) return;
    const onEnd = () => void finishDragRef.current();
    const onCancel = () => cancelDragRef.current();
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [dragId]);

  // While the lifted block is held near the top/bottom edge, scroll the edit
  // page and keep the block under the finger all the way to far-away rows.
  useEffect(() => {
    if (!dragId) return;
    let frame = 0;
    const tick = () => {
      const drag = dragRef.current;
      if (drag?.scrollEl) {
        const rect = drag.scrollEl.getBoundingClientRect();
        const edge = 76;
        let step = 0;
        if (drag.pointerY < rect.top + edge) {
          step = -Math.ceil((rect.top + edge - drag.pointerY) / 6);
        } else if (drag.pointerY > rect.bottom - edge) {
          step = Math.ceil((drag.pointerY - (rect.bottom - edge)) / 6);
        }
        if (step !== 0) {
          const previous = drag.scrollEl.scrollTop;
          drag.scrollEl.scrollTop += step;
          if (drag.scrollEl.scrollTop !== previous) {
            const scrollDelta = drag.scrollEl.scrollTop - drag.startScroll;
            setDragShift(drag.pointerY - drag.startY + scrollDelta);
            updateDragTarget(drag.pointerY);
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [dragId]);

  if (notFound) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("行程不存在。")}</p>
        <button
          type="button"
          className="rf-btn rf-btn--primary"
          onClick={() => navigate("/", { viewTransition: true, flushSync: true })}
        >
          {t("返回首页")}
        </button>
      </div>
    );
  }

  if (!trip || !day) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("正在读取行程…")}</p>
      </div>
    );
  }

  const contextDay =
    contextTarget?.kind === "day" ? trip.days[contextTarget.index] ?? null : null;
  const contextStop =
    contextTarget?.kind === "stop"
      ? stops.find((stop) => stop.id === contextTarget.stopId) ?? null
      : null;
  const contextActions: ContextMenuAction[] = [];
  let contextRename:
    | { label: string; value: string; onSave: (value: string) => void }
    | undefined;

  if (contextTarget?.kind === "day" && contextDay) {
    const index = contextTarget.index;
    contextActions.push(
      {
        key: "open",
        label: t("打开这一天"),
        icon: "chevronRight",
        onSelect: () => selectDay(index),
      },
      {
        key: "rename",
        label: t("重命名这一天"),
        icon: "pen",
        onSelect: () => undefined,
      },
      {
        key: "delete",
        label: t("删除这一天"),
        icon: "trash",
        danger: true,
        onSelect: () => void deleteDayAt(index, false),
      },
    );
    contextRename = {
      label: t("重命名这一天"),
      value: contextDay.title,
      onSave: (value) => renameDayAt(index, value),
    };
  } else if (contextTarget?.kind === "stop" && contextStop) {
    const index = contextTarget.index;
    contextActions.push(
      {
        key: "open",
        label: t("编辑地点"),
        icon: "pen",
        onSelect: () => setEditingStopId(contextStop.id),
      },
      {
        key: "rename",
        label: t("重命名地点"),
        icon: "type",
        onSelect: () => undefined,
      },
      {
        key: "delete",
        label: t("删除地点"),
        icon: "trash",
        danger: true,
        onSelect: () => {
          deleteStop(index);
          setToast(t("已删除地点"));
        },
      },
    );
    contextRename = {
      label: t("重命名地点"),
      value: contextStop.name,
      onSave: (value) => renameStop(contextStop.id, value),
    };
  }

  return (
    <div className="rf-app">
      <div className="rf-edit">
        <header className="rf-edit__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate(`/trip/${trip.id}?day=${dayIndex + 1}`, { viewTransition: true, flushSync: true })}
            aria-label={t("完成")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          {saveState === "error" ? (
            <button
              type="button"
              className={`rf-edit__eyebrow rf-edit__save-state rf-edit__save-state--${saveState} rf-edit__save-retry`}
              onClick={() => void retryPendingSave()}
              disabled={!pendingSave}
            >
              {t("保存失败，点此重试")}
            </button>
          ) : (
            <span
              className={`rf-edit__eyebrow rf-edit__save-state rf-edit__save-state--${saveState}`}
              role="status"
              aria-live="polite"
            >
              {saveState === "saving"
                ? t("保存中…")
                : saveState === "saved"
                  ? t("已保存")
                  : t("编辑")}
            </span>
          )}
          <button
            type="button"
            className="rf-edit__undo"
            disabled={historyCount === 0}
            onClick={() => void undo()}
          >
            <Icon name="undo" size={14} />
            {t("撤销")}
          </button>
        </header>

        {remoteTripChange && (
          <div className="rf-remote-change" role="status">
            <span>{t("此行程已在另一个窗口中被修改。")}</span>
            <button type="button" onClick={() => window.location.reload()}>
              {t("重新加载")}
            </button>
            <button type="button" onClick={() => setRemoteTripChange(false)}>
              {t("保留当前")}
            </button>
          </div>
        )}

        <input
          key={trip.id}
          className="rf-edit__title"
          defaultValue={trip.title}
          maxLength={40}
          aria-label={t("行程名称")}
          onBlur={(event) => updateTitle(event.target.value.trim() || trip.title)}
        />

        <div className="rf-edit__days rf-glass" ref={editDayRailRef}>
          <div className="rf-edit__days__inner" ref={editDayInnerRef}>
            <span
              className="rf-day-switch__goo"
              style={{ left: editDayIndicator.left, width: editDayIndicator.width }}
              aria-hidden="true"
            />
            <span
              className="rf-day-switch__liquid"
              style={{ left: editDayIndicator.left, width: editDayIndicator.width }}
              aria-hidden="true"
            />
            {trip.days.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={index === dayIndex ? "is-active" : ""}
                onPointerDown={(event) =>
                  beginLongPress(event, { kind: "day", index })
                }
                onPointerMove={moveLongPress}
                onPointerUp={endLongPress}
                onPointerCancel={endLongPress}
                onPointerLeave={endLongPress}
                onContextMenu={(event) => event.preventDefault()}
                onClick={(event) => {
                  if (consumeLongPressClick()) {
                    event.preventDefault();
                    return;
                  }
                  selectDay(index);
                }}
              >
                Day {item.dayNumber}
              </button>
            ))}
            <button
              type="button"
              className="rf-edit__add-day"
              onClick={() => void addDay()}
              aria-label={t("添加日期")}
            >
              ＋
            </button>
          </div>
        </div>

        {trip.days.length > 1 && (
          <button
            type="button"
            className="rf-edit__delete-day"
            onClick={() => void deleteDay()}
          >
            <Icon name="trash" size={13} />
            {t("删除这一天")}
          </button>
        )}

        <label className="rf-edit__day-date">
          <span>{t("日期")}</span>
          <DatePicker
            value={day.date ?? ""}
            onChange={updateDayDate}
            ariaLabel={t("修改日期")}
          />
        </label>

        <ul className={`rf-edit__list ${dragId ? "is-reordering" : ""}`} ref={listRef}>
          {displayStops.map((stop, index) => (
            <li
              key={stop.id}
              data-stop-id={stop.id}
              data-stop-index={index}
              className={`rf-edit-stop ${dragId === stop.id ? "is-dragging" : ""} ${
                dragId && overIndex === index && dragId !== stop.id ? "is-over" : ""
              }`}
              style={
                rowTransform(index)
                  ? { transform: rowTransform(index) as string }
                  : undefined
              }
            >
              <button
                type="button"
                className="rf-edit-stop__handle"
                onPointerDown={onHandleDown(stop.id)}
                onPointerMove={onHandleMove}
                onPointerUp={() => void finishDrag()}
                onPointerCancel={cancelDrag}
                aria-label={t("拖动排序")}
              >
                <Icon name="grip" size={16} />
              </button>
              <span className="rf-edit-stop__num rf-glass-num">
                {rowDisplayIndex(index) + 1}
              </span>
              <button
                type="button"
                className="rf-edit-stop__main"
                onPointerDown={(event) =>
                  beginLongPress(event, {
                    kind: "stop",
                    stopId: stop.id,
                    index,
                  })
                }
                onPointerMove={moveLongPress}
                onPointerUp={endLongPress}
                onPointerCancel={endLongPress}
                onPointerLeave={endLongPress}
                onContextMenu={(event) => event.preventDefault()}
                onClick={(event) => {
                  if (consumeLongPressClick()) {
                    event.preventDefault();
                    return;
                  }
                  setEditingStopId(stop.id);
                }}
              >
                <span className="rf-edit-stop__text">
                  <span className="rf-edit-stop__name">{stop.name}</span>
                  <span className="rf-edit-stop__meta">
                    {(liveTimes?.get(stop.id) ?? stop.arrivalTime) ?? "--:--"} ·{" "}
                    {t(MODE_LABEL[stop.transportToNext])}
                    {stop.orderLocked ? ` · ${t("顺序锁定")}` : ""}
                    {stop.timeLocked ? ` · ${t("时间锁定")}` : ""}
                  </span>
                </span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
              <div className="rf-edit-stop__actions">
                <button
                  type="button"
                  onClick={() => void moveStopBy(stop.id, -1)}
                  disabled={index === 0}
                  aria-label={t("上移")}
                >
                  <Icon name="chevronUp" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => void moveStopBy(stop.id, 1)}
                  disabled={index === displayStops.length - 1}
                  aria-label={t("下移")}
                >
                  <Icon name="chevronDown" size={14} />
                </button>
              </div>
            </li>
          ))}
          {displayStops.length === 0 && (
            <li className="rf-edit__empty">{t("这一天还没有地点。")}</li>
          )}
        </ul>

        <button type="button" className="rf-edit__add" onClick={() => setAddStopOpen(true)}>
          <Icon name="plus" size={18} />
          {t("添加地点")}
        </button>
      </div>

      <StopEditorSheet
        open={Boolean(editingStop)}
        stop={editingStop}
        days={trip.days}
        currentDayIndex={dayIndex}
        onClose={() => setEditingStopId(null)}
        onSave={(patch) => {
          if (editingStop) updateStop(editingStop.id, patch);
        }}
        onDelete={() => {
          if (editingStop) {
            const index = day.stops.findIndex((stop) => stop.id === editingStop.id);
            if (index >= 0) deleteStop(index);
          }
        }}
        onMove={(target) => {
          if (editingStop) moveStopToDay(editingStop.id, target);
        }}
        onReplace={() => {
          if (editingStop) {
            setEditingStopId(null);
            setReplaceStopId(editingStop.id);
          }
        }}
      />

      <AddStopSheet
        open={addStopOpen}
        city={trip.cities[0] ?? day.city ?? ""}
        onClose={() => setAddStopOpen(false)}
        onAdd={(candidate) => void addStop(candidate)}
      />

      <AddStopSheet
        open={Boolean(replacingStop)}
        city={trip.cities[0] ?? day.city ?? ""}
        title={t("更换地点")}
        onClose={() => setReplaceStopId(null)}
        onAdd={(candidate) => {
          if (replacingStop) void replaceStop(replacingStop.id, candidate);
        }}
      />

      <ContextMenu
        open={Boolean(contextTarget)}
        rect={contextTarget?.rect ?? null}
        kindLabel={contextTarget?.kind === "day" ? "Day" : t("地点")}
        title={
          contextDay
            ? `Day ${contextDay.dayNumber} · ${contextDay.title}`
            : contextStop?.name ?? ""
        }
        subtitle={
          contextDay
            ? [contextDay.date, `${contextDay.stops.length} ${stopUnit(contextDay.stops.length)}`]
                .filter(Boolean)
                .join(" · ")
            : contextStop
              ? [contextStop.arrivalTime, contextStop.address].filter(Boolean).join(" · ")
              : undefined
        }
        actions={contextActions}
        rename={contextRename}
        onClose={() => setContextTarget(null)}
      />

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
