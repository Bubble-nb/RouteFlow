import { Outlet, useLocation } from "react-router-dom";

import { DesktopRail } from "./DesktopRail";
import { TabBar } from "./TabBar";

export function MainTabsLayout() {
  const location = useLocation();
  return (
    <>
      <DesktopRail />
      <div className="rf-tabs-content rf-tab-page-enter" key={location.pathname}>
        <Outlet />
      </div>
      <TabBar />
    </>
  );
}
