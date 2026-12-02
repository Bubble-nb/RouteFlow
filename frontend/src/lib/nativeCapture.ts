/**
 * The Android wrapper appends RouteFlowAPK/1.0 to its user agent. In the APK
 * the camera buttons carry extra accept tokens so the native file chooser can
 * recognise them even on WebView builds that do not report isCaptureEnabled().
 * In a normal browser the standard accept value is used.
 */
export function isRouteFlowApk(): boolean {
  return (
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes("RouteFlowAPK/")
  );
}

export function cameraAccept(kind: "image" | "video"): string {
  return isRouteFlowApk()
    ? `${kind}/*,${kind}/x-routeflow-camera`
    : `${kind}/*`;
}
