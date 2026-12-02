/**
 * The app opens on the 留痕 (Trace) tab. Replace the root URL before the
 * browser router is created so the first frame is already Trace: no flash of
 * Explore, no extra history entry, and the Android back stack stays clean.
 * Deep links and the Explore tab itself are untouched.
 */
if (typeof window !== "undefined") {
  const { pathname, search, hash } = window.location;
  const navigatorWithStandalone = window.navigator as Navigator & {
    standalone?: boolean;
  };
  const standalone =
    navigatorWithStandalone.standalone === true ||
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches);
  // Old installed PWAs still have /records as their saved start URL. Send
  // that launch to Trace once; in-app Records navigation remains untouched.
  const isColdStart =
    pathname === "/" ||
    pathname === "/index.html" ||
    (standalone && pathname === "/records");
  if (isColdStart && !search && !hash) {
    window.history.replaceState(null, "", "/community");
  }
}
