import { useEffect, useState, type CSSProperties } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { formatCommentTime } from "../lib/commentTime";
import { useT } from "../lib/i18n";
import { travelerLevelName } from "../lib/levels";
import { api } from "../services/api";
import { useSettings } from "../stores/settingsStore";
import type { PublicAccountProfile } from "../types/api";

function formatDateLines(
  iso: string,
  language: "zh" | "en",
): { monthDay: string; year: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { monthDay: "", year: "" };
  const locale = language === "en" ? "en-US" : "zh-CN";
  return {
    monthDay: new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
    }).format(date),
    year: new Intl.DateTimeFormat(locale, { year: "numeric" }).format(date),
  };
}

type PublicPanel = "records" | "traces";

export default function AccountProfilePage() {
  const t = useT();
  const navigate = useNavigate();
  const { accountId = "" } = useParams();
  const language = useSettings((state) => state.language);
  const [profile, setProfile] = useState<PublicAccountProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<PublicPanel>("records");
  const [dropTick, setDropTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .accountProfile(accountId)
      .then((result) => {
        if (active) setProfile(result);
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(caught instanceof Error ? caught.message : "这个旅行者不存在。");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accountId]);

  useEffect(() => {
    if (!profile) return;
    if (profile.records.length === 0 && profile.traces.length > 0) {
      setPanel("traces");
    } else if (profile.records.length > 0) {
      setPanel("records");
    }
  }, [profile]);

  const account = profile?.account;
  const initial = (account?.displayName || account?.username || "旅").slice(0, 1);
  const joined = account ? formatDateLines(account.createdAt, language) : null;
  const panelIndex = panel === "records" ? 0 : 1;
  const selectPanel = (next: PublicPanel) => {
    if (next === panel) return;
    setPanel(next);
    setDropTick((value) => value + 1);
  };

  return (
    <div className="rf-app rf-travel-app rf-account-app">
      <div className="rf-account">
        <header className="rf-account__nav">
          <button
            type="button"
            className="rf-travel-round rf-travel-round--glass"
            onClick={() => navigate(-1)}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={19} />
          </button>
          <span>{t("旅行者")}</span>
          <span className="rf-account__nav-space" aria-hidden="true" />
        </header>

        {loading ? (
          <div className="rf-account__state">
            <span className="rf-account__spinner" aria-hidden="true" />
            <p>{t("正在打开旅行者的主页…")}</p>
          </div>
        ) : error || !account || !profile ? (
          <div className="rf-account__state">
            <span className="rf-account__state-icon">
              <Icon name="users" size={24} />
            </span>
            <p>{error || t("这个旅行者不存在。")}</p>
            <button type="button" onClick={() => navigate("/community")}>
              {t("回到留痕")}
            </button>
          </div>
        ) : (
          <>
            <section className="rf-account__hero">
              <span className="rf-account__avatar">
                {account.avatarUrl ? (
                  <img src={account.avatarUrl} alt="" />
                ) : (
                  initial
                )}
              </span>
              <h1>{account.displayName}</h1>
              <p className="rf-account__handle">
                @{account.username} · Lv.{account.level} {travelerLevelName(account.level)}
              </p>
              <p className="rf-account__uid">UID {account.uid}</p>
              {account.bio && (
                <p className="rf-account__bio">{account.bio}</p>
              )}
              <div className="rf-account__stats">
                <div>
                  <strong>{profile.recordCount}</strong>
                  <span>{t("公开记录")}</span>
                </div>
                <div>
                  <strong>{profile.traceCount}</strong>
                  <span>{t("公开留痕")}</span>
                </div>
                <div>
                  <strong className="rf-account__join-date">
                    <span>{joined?.monthDay}</span>
                    <small>{joined?.year}</small>
                  </strong>
                  <span>{t("加入")}</span>
                </div>
              </div>
            </section>

            <div
              className="rf-account-tabs"
              role="tablist"
              aria-label={t("公开内容")}
              style={{ "--rf-account-tab-index": panelIndex } as CSSProperties}
            >
              <span className="rf-account-tabs__trail" aria-hidden="true" />
              <span className="rf-account-tabs__thumb" aria-hidden="true" />
              {dropTick > 0 && (
                <span
                  key={dropTick}
                  className="rf-account-tabs__drop"
                  aria-hidden="true"
                  style={{ "--rf-account-drop-index": panelIndex } as CSSProperties}
                />
              )}
              <button
                type="button"
                role="tab"
                aria-selected={panel === "records"}
                className={panel === "records" ? "is-active" : ""}
                onClick={() => selectPanel("records")}
              >
                {t("记录")}
                <span>{profile.recordCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panel === "traces"}
                className={panel === "traces" ? "is-active" : ""}
                onClick={() => selectPanel("traces")}
              >
                {t("留痕")}
                <span>{profile.traceCount}</span>
              </button>
            </div>

            <section
              key={panel}
              className={`rf-account-panel ${
                panel === "records" ? "rf-account__records" : "rf-account__traces"
              }`}
              role="tabpanel"
            >
              {panel === "records" ? (
                profile.records.length === 0 ? (
                  <p className="rf-account__empty">{t("还没有公开的记录。")}</p>
                ) : (
                  profile.records.map((record) => {
                    const date = formatDateLines(record.occurredAt, language);
                    return (
                      <article key={record.id} className="rf-account-record">
                        {record.coverUrl && (
                          <div className="rf-account-record__cover">
                            <img src={record.coverUrl} alt="" loading="lazy" decoding="async" />
                            {record.mediaCount > 1 && (
                              <span>+{record.mediaCount - 1}</span>
                            )}
                          </div>
                        )}
                        <div className="rf-account-record__body">
                          <div className="rf-account-record__meta">
                            <time className="rf-account-record__date" dateTime={record.occurredAt}>
                              <span>{date.monthDay}</span>
                              <span>{date.year}</span>
                            </time>
                            {record.placeName && (
                              <span>
                                <Icon name="location" size={12} />
                                {record.placeName}
                              </span>
                            )}
                          </div>
                          {record.text && <p>{record.text}</p>}
                        </div>
                      </article>
                    );
                  })
                )
              ) : profile.traces.length === 0 ? (
                <p className="rf-account__empty">{t("还没有公开的留痕。")}</p>
              ) : (
                profile.traces.map((trace) => (
                  <article key={trace.id} className="rf-account__trace">
                    <p>{trace.content}</p>
                    <footer>
                      <time dateTime={trace.publishedAt || trace.visitedAt}>
                        {formatCommentTime(trace.publishedAt || trace.visitedAt)}
                      </time>
                      <span>♡ {trace.likeCount}</span>
                      <span>{t("我也遇见了")} {trace.encounterCount}</span>
                      <span>{t("评论")} {trace.commentCount}</span>
                    </footer>
                  </article>
                ))
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
