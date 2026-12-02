import type { AMapNamespace } from "../types/amap";

let loadPromise: Promise<AMapNamespace> | null = null;

export function loadAmap(): Promise<AMapNamespace> {
  if (window.AMap) {
    return Promise.resolve(window.AMap);
  }
  if (loadPromise) {
    return loadPromise;
  }

  const key = import.meta.env.VITE_AMAP_JS_KEY;
  if (!key) {
    return Promise.reject(new Error("未配置 VITE_AMAP_JS_KEY"));
  }

  // JS API 2.0 security: route its REST calls through our backend proxy.
  window._AMapSecurityConfig = {
    serviceHost: `${window.location.origin}/_AMapService`,
  };

  loadPromise = new Promise<AMapNamespace>((resolve, reject) => {
    let settled = false;
    let timer = 0;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      callback();
    };

    timer = window.setTimeout(() => {
      finish(() => reject(new Error("高德地图脚本加载超时（15 秒）")));
    }, 15000);

    const script = document.createElement("script");
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;
    script.async = true;
    script.onload = () =>
      finish(() => {
        if (window.AMap) {
          resolve(window.AMap);
        } else {
          reject(new Error("高德脚本已加载，但未找到 AMap"));
        }
      });
    script.onerror = () => finish(() => reject(new Error("高德地图 JS API 加载失败")));
    document.head.appendChild(script);
  });

  return loadPromise;
}
