import { useLocation, useNavigate } from "react-router-dom";

import { useT } from "../lib/i18n";
import { Icon } from "./Icon";
import { isPrimaryPath, PRIMARY_TABS } from "./TabBar";

export function DesktopRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();

  return (
    <aside className="rf-desktop-rail liquid-glass-clear" aria-label={t("主导航")}>
      <span className="rf-desktop-rail__mark" aria-hidden="true">
        R
      </span>
      <nav>
        {PRIMARY_TABS.map((tab) => {
          const active = isPrimaryPath(location.pathname, tab.path);
          return (
            <button
              key={tab.path}
              type="button"
              className={active ? "is-active" : ""}
              aria-current={active ? "page" : undefined}
              aria-label={t(tab.label)}
              title={t(tab.label)}
              onClick={() => {
                if (!active) navigate(tab.path);
              }}
            >
              <Icon name={tab.icon} size={20} />
              <span>{t(tab.label)}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
