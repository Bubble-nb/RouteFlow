import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../components/Icon";
import { useT } from "../../lib/i18n";
import { useFocusTrap } from "../../lib/useFocusTrap";
import { useSheetDismiss } from "../../lib/useSheetDismiss";
import { useSheetDrag } from "../../lib/useSheetDrag";
import { useHardwareBack } from "../../lib/useHardwareBack";
import { api, type CityOption } from "../../services/api";
import type { PoiCandidate } from "../../types/api";
import { CITIES, HOT_CITIES } from "./cities";
import "./city-sheet.css";

interface CityPickerSheetProps {
  open: boolean;
  selected: string;
  currentCity?: string | null;
  onClose: () => void;
  onSelect: (city: string) => void;
  onUseCurrent?: () => void;
  /** Enables POI search inside the selected city, for range-based pages. */
  onSelectPlace?: (place: PoiCandidate) => void;
  placeCity?: string | null;
  keepOpenOnCitySelect?: boolean;
}

const FALLBACK_CITIES: CityOption[] = CITIES.map((name) => ({
  name,
  fullName: name,
  adcode: "",
  province: "",
}));

export function CityPickerSheet({
  open,
  selected,
  currentCity,
  onClose,
  onSelect,
  onUseCurrent,
  onSelectPlace,
  placeCity,
  keepOpenOnCitySelect,
}: CityPickerSheetProps) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [cities, setCities] = useState<CityOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [places, setPlaces] = useState<PoiCandidate[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeNote, setPlaceNote] = useState("");
  const { closing, dismiss } = useSheetDismiss(open, onClose);
  useFocusTrap(open, sheetRef, { initialFocus: sheetRef, onEscape: dismiss });
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing });
  useHardwareBack(open, dismiss, 140);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setQuery("");
    setNote("");
    setLoading(true);
    api
      .cityList()
      .then((result) => {
        if (!active) return;
        setCities(result.cities);
        if (result.cities.length === 0) {
          setCities(FALLBACK_CITIES);
          setNote(t("城市列表暂时不可用，显示常用城市。"));
        }
      })
      .catch(() => {
        if (!active) return;
        setCities(FALLBACK_CITIES);
        setNote(t("城市列表暂时不可用，显示常用城市。"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const placeSearchEnabled = Boolean(onSelectPlace);

  useEffect(() => {
    if (!open || !placeSearchEnabled) {
      setPlaces([]);
      setPlaceLoading(false);
      setPlaceNote("");
      return;
    }
    const needle = query.trim();
    if (!needle) {
      setPlaces([]);
      setPlaceLoading(false);
      setPlaceNote("");
      return;
    }
    let active = true;
    setPlaceLoading(true);
    setPlaceNote("");
    const timer = window.setTimeout(() => {
      api
        .searchPoi({
          keyword: needle,
          city: placeCity || selected || undefined,
          limit: 8,
        })
        .then((result) => {
          if (!active) return;
          const found = result.candidates.filter(
            (candidate) =>
              candidate.latitude !== null && candidate.longitude !== null,
          );
          setPlaces(found);
          if (found.length === 0) setPlaceNote(t("没有找到这个地点"));
        })
        .catch(() => {
          if (!active) return;
          setPlaces([]);
          setPlaceNote(t("地点搜索暂时不可用"));
        })
        .finally(() => {
          if (active) setPlaceLoading(false);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, placeSearchEnabled, query, placeCity, selected]);

  const source = cities.length > 0 ? cities : FALLBACK_CITIES;
  const normalized = query.trim();
  const filtered = useMemo(() => {
    if (!normalized) return source;
    const needle = normalized.toLocaleLowerCase();
    return source.filter(
      (city) =>
        city.name.toLocaleLowerCase().includes(needle) ||
        city.fullName.toLocaleLowerCase().includes(needle) ||
        city.province.toLocaleLowerCase().includes(needle),
    );
  }, [source, normalized]);

  const groups = useMemo(() => {
    const map = new Map<string, CityOption[]>();
    for (const city of filtered) {
      const key = city.province || t("全部城市");
      const list = map.get(key) ?? [];
      list.push(city);
      map.set(key, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, "zh-CN"));
  }, [filtered, t]);

  const exactMatch = source.some(
    (city) => city.name === normalized || city.fullName === normalized,
  );

  const choose = (city: string) => {
    const value = city.trim();
    if (!value) return;
    onSelect(value);
    if (keepOpenOnCitySelect) {
      setQuery("");
    } else {
      dismiss();
    }
  };

  const choosePlace = (place: PoiCandidate) => {
    if (place.latitude === null || place.longitude === null) return;
    onSelectPlace?.(place);
    dismiss();
  };

  if (!open) return null;

  return createPortal(
    <div
      className={`rf-modal is-open rf-city-modal ${closing ? "is-closing" : ""}`}
    >
      <button
        type="button"
        className="rf-modal__backdrop"
        onClick={dismiss}
        aria-label={t("关闭")}
      />
      <div
        ref={sheetRef}
        className="rf-sheet rf-city-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={placeSearchEnabled ? t("选择范围") : t("选择城市")}
        tabIndex={-1}
      >
        <div className="rf-sheet__grab" data-sheet-handle aria-hidden="true">
          <span />
        </div>
        <header className="rf-city-sheet__head" data-sheet-drag-zone>
          <div>
            <h2>{placeSearchEnabled ? t("选择范围") : t("选择城市")}</h2>
            <p>
              {placeSearchEnabled
                ? t("先选城市，也可以直接搜索城市里的地点")
                : t("先选城市，再搜索这个城市里的地点")}
            </p>
          </div>
          <button type="button" onClick={dismiss} aria-label={t("关闭")}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <label className="rf-city-sheet__search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              placeSearchEnabled
                ? t("搜索城市或地点，如万达")
                : t("搜索城市")
            }
            aria-label={t("搜索城市或地点")}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("清空")}
            >
              <Icon name="close" size={13} />
            </button>
          )}
        </label>

        {onUseCurrent && (
          <button
            type="button"
            className="rf-city-use-current"
            onClick={() => {
              onUseCurrent();
              dismiss();
            }}
          >
            <Icon name="location" size={17} />
            {t("使用当前位置")}
          </button>
        )}

        <div className="rf-city-sheet__scroll">
          {currentCity && !normalized && (
            <div className="rf-city-current">
              <span>{t("当前定位")}</span>
              <button
                type="button"
                className={`rf-city-chip ${
                  selected === currentCity ? "is-active" : ""
                }`}
                onClick={() => choose(currentCity)}
              >
                {currentCity}
              </button>
            </div>
          )}

          {normalized && !exactMatch && !placeSearchEnabled && (
            <button
              type="button"
              className="rf-city-custom"
              onClick={() => choose(normalized)}
            >
              {t("使用")}「{normalized}」{t("搜索")}
            </button>
          )}

          {placeSearchEnabled && normalized && (
            <section className="rf-city-section rf-city-place-section">
              <h3>
                {t("地点")} · {placeCity || selected || t("当前城市")}
              </h3>
              {placeLoading && (
                <p className="rf-city-loading">{t("正在搜索地点…")}</p>
              )}
              {!placeLoading && places.length > 0 && (
                <div className="rf-city-place-list">
                  {places.map((place) => (
                    <button
                      type="button"
                      key={`${place.poiId}-${place.latitude}-${place.longitude}`}
                      className="rf-city-place"
                      onClick={() => choosePlace(place)}
                    >
                      <span className="rf-city-place__icon">
                        <Icon name="location" size={16} />
                      </span>
                      <span className="rf-city-place__text">
                        <strong>{place.name}</strong>
                        <small>{place.address || place.city || ""}</small>
                      </span>
                      <Icon name="chevronRight" size={14} />
                    </button>
                  ))}
                </div>
              )}
              {!placeLoading && placeNote && (
                <p className="rf-city-note">{placeNote}</p>
              )}
            </section>
          )}

          {!normalized && (
            <section className="rf-city-section">
              <h3>{t("热门城市")}</h3>
              <div className="rf-city-hot">
                {HOT_CITIES.map((city) => (
                  <button
                    type="button"
                    key={city}
                    className={`rf-city-chip ${
                      selected === city ? "is-active" : ""
                    }`}
                    onClick={() => choose(city)}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </section>
          )}

          {loading && cities.length === 0 && (
            <p className="rf-city-loading">{t("城市加载中…")}</p>
          )}
          {note && <p className="rf-city-note">{note}</p>}

          {groups.map(([province, list]) => (
            <section className="rf-city-section" key={province}>
              <h3>{province}</h3>
              <div className="rf-city-grid">
                {list.map((city) => (
                  <button
                    type="button"
                    key={`${city.province}-${city.name}`}
                    className={`rf-city-option ${
                      selected === city.name ? "is-active" : ""
                    }`}
                    title={city.fullName}
                    onClick={() => choose(city.name)}
                  >
                    <span>{city.name}</span>
                    {selected === city.name && (
                      <Icon name="check" size={13} />
                    )}
                  </button>
                ))}
              </div>
            </section>
          ))}

          {!loading && filtered.length === 0 && !placeSearchEnabled && (
            <p className="rf-city-empty">{t("没有找到这个城市，可直接使用上面的搜索。")}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
