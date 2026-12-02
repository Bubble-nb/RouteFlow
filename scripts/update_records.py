from pathlib import Path

path = Path("D:/RouteFlow/frontend/src/pages/RecordsPage.tsx")
s = path.read_text(encoding="utf-8")
start = s.index('      <div className="rf-records">')
end = s.index('      <MomentComposer', start)
replacement = '''      <div className="rf-records rf-records-v2">
        <section className="rf-records-hero">
          <img
            className="rf-records-hero__image"
            src="/images/records-hero.svg"
            alt=""
            aria-hidden="true"
          />
          <div className="rf-records-hero__shade" aria-hidden="true" />
          <header className="rf-records-hero__head">
            <h1>{t("记录")}</h1>
            <div className="rf-records__head-actions">
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--glass"
                onClick={() => navigate("/journals")}
                aria-label={t("旅行日志")}
              >
                <Icon name="book" size={19} />
              </button>
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--glass"
                onClick={() => navigate("/memories")}
                aria-label={t("旅行回忆")}
              >
                <Icon name="route" size={19} />
              </button>
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--add"
                onClick={() => openComposer()}
                aria-label={t("记录 Moment")}
              >
                <Icon name="plus" size={22} />
              </button>
            </div>
          </header>

          <div
            className="rf-record-filters"
            style={{ "--rf-filter-index": filterIndex } as CSSProperties}
            role="tablist"
            aria-label={t("记录分类")}
          >
            <span className="rf-record-filters__thumb" aria-hidden="true" />
            {RECORD_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={recordFilter === item.value}
                className={recordFilter === item.value ? "is-active" : ""}
                onClick={() => setRecordFilter(item.value)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        </section>

        <main className="rf-records-content">
          {(tripFilter || dayFilter || stopFilter) && (
            <div className="rf-moment-filter">
              <span>
                {filterTrip ? filterTrip.title : t("当前筛选")}
                {filterDay ? ` · Day ${filterDay.dayNumber}` : ""}
                {filterStop ? ` · ${filterStop.name}` : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete("tripId");
                  next.delete("dayId");
                  next.delete("stopId");
                  setSearchParams(next, { replace: true });
                }}
              >
                {t("查看全部")}
              </button>
            </div>
          )}

          {loading ? (
            <p className="rf-travel-muted">{t("正在读取记录…")}</p>
          ) : visibleMoments.length === 0 ? (
            <section className="rf-records-empty">
              <span className="rf-records-empty__icon">
                <Icon name="camera" size={28} />
              </span>
              <h2>{t("记录第一段旅行")}</h2>
              <p
                className="rf-records-empty__hand"
                aria-label={t("一张照片、一句话，都会成为以后回来的路。")}
              >
                {Array.from(t("一张照片、一句话，都会成为以后回来的路。")).map(
                  (character, index) => (
                    <span
                      key={`${character}-${index}`}
                      className="rf-handwriting-char"
                      style={{ animationDelay: `${index * 62}ms` }}
                      aria-hidden="true"
                    >
                      {character}
                    </span>
                  ),
                )}
              </p>
              <button type="button" onClick={() => openComposer()}>
                {t("开始记录")}
              </button>
            </section>
          ) : filteredMoments.length === 0 &&
            !(recordFilter === "all" && drafts.length > 0) ? (
            <p className="rf-record-filter-empty">{t("这个分类还没有记录。")}</p>
          ) : (
            <>
              {recordFilter === "all" && drafts.length > 0 && (
                <section className="rf-moment-drafts" aria-label={t("未完成记录")}>
                  {drafts.map((moment) => (
                    <button
                      key={moment.id}
                      type="button"
                      className="rf-moment-draft-card rf-record-draft"
                      onClick={() => openComposer(moment)}
                    >
                      <span>{t("草稿")}</span>
                      <strong>{moment.text || t("继续添加照片或文字")}</strong>
                      <Icon name="chevronRight" size={16} />
                    </button>
                  ))}
                </section>
              )}

              <div className="rf-record-feed">
                {filteredMoments.map((moment) => {
                  const association = associationLabel(moment);
                  const hasMedia = moment.mediaIds.length > 0;
                  return (
                    <article
                      className={`rf-moment-card rf-record-card ${
                        hasMedia ? "has-media" : "is-text"
                      }`}
                      key={moment.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setDetailMoment(moment)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setDetailMoment(moment);
                        }
                      }}
                    >
                      {hasMedia && (
                        <div className="rf-record-card__media">
                          <MomentImage mediaId={moment.mediaIds[0]} alt="" />
                          {moment.mediaIds.length > 1 && (
                            <span className="rf-record-card__count">
                              +{moment.mediaIds.length - 1}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="rf-record-card__body">
                        <div className="rf-record-card__meta">
                          <time>
                            {dayLabel(moment.occurredAt)} · {timeLabel(moment.occurredAt)}
                          </time>
                          {moment.location && (
                            <span className="rf-record-card__place">
                              <Icon name="location" size={13} />
                              {moment.location.placeName ||
                                moment.location.address ||
                                t("已记录位置")}
                            </span>
                          )}
                        </div>
                        {moment.text && <p>{moment.text}</p>}
                        {association && (
                          <span className="rf-record-card__association">
                            {association}
                          </span>
                        )}
                        <Icon
                          name="chevronRight"
                          size={17}
                          className="rf-record-card__chevron"
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </main>
      </div>

'''
path.write_text(s[:start] + replacement + s[end:], encoding="utf-8")
print("records page updated")
