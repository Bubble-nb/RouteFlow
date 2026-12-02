import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { AuthSheet } from "../features/auth/AuthSheet";
import { useAuthStore } from "../features/auth/authStore";
import { FootprintCard } from "../features/profile/footprint/FootprintCard";
import { useT } from "../lib/i18n";
import { travelerLevelName } from "../lib/levels";
import { totalStops, visitedStops } from "../lib/format";
import { storage } from "../services/storage";
import { getDatabase } from "../database/database";
import type { TrackPoint } from "../database/types";
import { haversineMeters } from "../features/journey/services/geo";
import type { JournalEntry } from "../types/journal";
import type { Trip } from "../types/trip";

function realTrackMeters(points: TrackPoint[]): number {
  const bySegment = new Map<string, TrackPoint[]>();
  for (const point of points) {
    if (point.quality !== "accepted" || !point.display) continue;
    const key = `${point.journeyId}:${point.segmentId}`;
    const list = bySegment.get(key) ?? [];
    list.push(point);
    bySegment.set(key, list);
  }
  let total = 0;
  for (const list of bySegment.values()) {
    list.sort((a, b) => a.seq - b.seq);
    for (let index = 1; index < list.length; index += 1) {
      const previous = list[index - 1].display;
      const current = list[index].display;
      if (previous && current) total += haversineMeters(previous, current);
    }
  }
  return total;
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const t = useT();
  const account = useAuthStore((state) => state.account);
  const [authOpen, setAuthOpen] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [distanceMeters, setDistanceMeters] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([storage.listTrips(), storage.listJournalEntries()])
      .then(([tripList, journalEntries]) => {
        if (!active) return;
        setTrips(tripList);
        setEntries(journalEntries);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const places = trips.reduce((sum, trip) => sum + totalStops(trip), 0);
    const visited = trips.reduce((sum, trip) => sum + visitedStops(trip), 0);
    const cityCounts = new Map<string, number>();
    const addCity = (value: string | null | undefined, count = 1) => {
      const city = value?.trim().replace(/市$/u, "");
      if (city) cityCounts.set(city, (cityCounts.get(city) ?? 0) + count);
    };
    for (const trip of trips) {
      for (const city of trip.cities) addCity(city, 0);
      for (const day of trip.days) {
        for (const stop of day.stops) addCity(stop.city);
      }
    }
    const ranked = [...cityCounts.entries()].sort((a, b) => b[1] - a[1]);
    const topCity = ranked[0]?.[0] ?? null;
    return {
      trips: trips.length,
      places,
      visited,
      journals: entries.length,
      cities: [...cityCounts.keys()],
      topCity,
      topCityShare:
        topCity && places > 0
          ? Math.round(((cityCounts.get(topCity) ?? 0) / places) * 1000) / 10
          : 0,
    };
  }, [trips, entries]);

  useEffect(() => {
    let active = true;
    void getDatabase()
      .then((db) => db.getAll("track_points"))
      .then((points) => {
        if (active) setDistanceMeters(realTrackMeters(points));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const badges = [
    { label: "第一程", unlocked: stats.trips > 0 },
    { label: "城市漫游", unlocked: stats.cities.length >= 2 },
    { label: "十处风景", unlocked: stats.places >= 10 },
    { label: "记录者", unlocked: stats.journals > 0 },
  ];

  return (
    <div className="rf-app rf-travel-app rf-profile-app">
      <div className="rf-profile">
        <header className="rf-profile__hero">
          <button
            type="button"
            className="rf-profile__identity"
            onClick={() => setAuthOpen(true)}
            aria-label={account ? t("账号") : t("登录或创建账号")}
          >
            <span className="rf-profile__avatar">
              {account?.avatarUrl ? (
                <img src={account.avatarUrl} alt="" />
              ) : (
                (account?.displayName || account?.username || "旅").slice(0, 1)
              )}
            </span>
            <div>
              <h1>{account?.displayName || t("本地旅行者")}</h1>
              <p>
                {account
                  ? `@${account.username} · Lv.${account.level} ${travelerLevelName(account.level)}`
                  : t("登录或创建账号")}
              </p>
              {account?.bio && (
                <p className="rf-profile__bio">{account.bio}</p>
              )}
              {account?.uid && (
                <span className="rf-profile__uid">UID {account.uid}</span>
              )}
            </div>
          </button>
        </header>

        <FootprintCard
          distanceKm={distanceMeters / 1000}
          journeys={stats.trips}
          cities={stats.cities.length}
          places={stats.places}
          busy={loading}
        />

        <section className="rf-profile-section">
          <div className="rf-profile-section__head">
            <h2>{t("旅行徽章")}</h2>
          </div>
          <div className="rf-profile-badges">
            {badges.map((badge) => (
              <div
                key={badge.label}
                className={`rf-profile-badge ${badge.unlocked ? "is-unlocked" : ""}`}
              >
                <span>
                  <Icon name={badge.unlocked ? "check" : "shield"} size={17} />
                </span>
                <strong>{t(badge.label)}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="rf-profile-links">
          <button type="button" onClick={() => navigate("/records")}>
            <span className="rf-profile-links__icon">
              <Icon name="camera" size={18} />
            </span>
            <strong>{t("我的记录")}</strong>
            <span className="rf-profile-links__count">{stats.journals}</span>
            <Icon name="chevronRight" size={16} className="rf-chev" />
          </button>
          <button type="button" onClick={() => navigate("/journeys")}>
            <span className="rf-profile-links__icon">
              <Icon name="route" size={18} />
            </span>
            <strong>{t("我的旅程")}</strong>
            <span className="rf-profile-links__count">{stats.trips}</span>
            <Icon name="chevronRight" size={16} className="rf-chev" />
          </button>
          <button type="button" onClick={() => navigate("/settings", { state: { from: window.location.pathname + window.location.search } })}>
            <span className="rf-profile-links__icon">
              <Icon name="sliders" size={18} />
            </span>
            <strong>{t("设置")}</strong>
            <Icon name="chevronRight" size={16} className="rf-chev" />
          </button>
        </section>
      </div>

      <AuthSheet open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  );
}
