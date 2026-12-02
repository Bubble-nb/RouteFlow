import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { DatePicker } from "../features/dialogs/DatePicker";
import { addDays, formatDayTitle, isoDate } from "../lib/format";
import { useT } from "../lib/i18n";
import { createId } from "../lib/id";
import { TRAVEL_MODES, type TripTravelMode } from "../lib/travelModes";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { Trip, TripDay } from "../types/trip";

export default function NewTripPage() {
  const navigate = useNavigate();
  const t = useT();
  const defaultTransport = useSettings((state) => state.defaultTransport);
  const language = useSettings((state) => state.language);
  const [title, setTitle] = useState(() => t("我的行程"));
  const [city, setCity] = useState("");
  const [startDate, setStartDate] = useState(isoDate(new Date()));
  const [days, setDays] = useState(1);
  const [travelMode, setTravelMode] = useState<TripTravelMode>(() =>
    defaultTransport === "unknown" ? "walking" : defaultTransport,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (!startDate) {
      setError(t("请选择出发日期"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const cleanCity = city.trim();
      const newDays: TripDay[] = Array.from({ length: days }, (_, index) => ({
        id: `day-${createId()}`,
        dayNumber: index + 1,
        date: addDays(startDate, index),
        title: formatDayTitle(index + 1),
        city: cleanCity || null,
        defaultTransport: travelMode,
        stops: [],
        segments: [],
        notes: "",
      }));
      const trip: Trip = {
        id: `trip-${createId()}`,
        schemaVersion: 1,
        title: title.trim() || t("我的行程"),
        travelMode,
        cities: cleanCity ? [cleanCity] : [],
        startDate,
        endDate: addDays(startDate, days - 1),
        days: newDays,
        unassignedStops: [],
        sourceDocuments: [],
        createdAt: now,
        updatedAt: now,
      };
      await storage.saveTrip(trip);
      navigate(`/trip/${trip.id}`, { viewTransition: true, flushSync: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setSaving(false);
    }
  };

  return (
    <div className="rf-app">
      <div className="rf-new">
        <header className="rf-new__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate("/new", { viewTransition: true, flushSync: true })}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-new__eyebrow">RouteFlow</span>
          <span style={{ width: 40 }} />
        </header>

        <h1 className="rf-display rf-new__title">{t("手动新建")}</h1>

        <div className="rf-form">
          <label className="rf-field">
            <span>{t("行程名称")}</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={40}
            />
          </label>
          <label className="rf-field">
            <span>{t("城市")}</span>
            <input
              value={city}
              onChange={(event) => setCity(event.target.value)}
              placeholder={language === "en" ? "Xi'an" : "西安"}
              maxLength={20}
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
          <div className="rf-field">
            <span>{t("天数")}</span>
            <div className="rf-stepper">
              <button
                type="button"
                onClick={() => setDays((value) => Math.max(1, value - 1))}
                disabled={days <= 1}
                aria-label={t("减少一天")}
              >
                −
              </button>
              <span className="rf-stepper__value">
                {days} {language === "en" ? (days === 1 ? "day" : "days") : t("天")}
              </span>
              <button
                type="button"
                onClick={() => setDays((value) => Math.min(7, value + 1))}
                disabled={days >= 7}
                aria-label={t("增加一天")}
              >
                +
              </button>
            </div>
          </div>

          <div className="rf-field">
            <span>{t("出行方式")}</span>
            <div className="rf-mode-picker" role="group" aria-label={t("出行方式")}>
              {TRAVEL_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  className={`rf-mode ${travelMode === mode.value ? "is-active" : ""}`}
                  aria-pressed={travelMode === mode.value}
                  onClick={() => setTravelMode(mode.value)}
                >
                  <Icon name={mode.icon} size={17} />
                  <span>{t(mode.shortKey)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="rf-note rf-note--danger">{error}</p>}

        <button
          type="button"
          className="rf-btn rf-btn--primary rf-new__submit"
          disabled={saving}
          onClick={() => void create()}
        >
          {saving ? t("创建中…") : t("创建行程")}
        </button>
      </div>
    </div>
  );
}
