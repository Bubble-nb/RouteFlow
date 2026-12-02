export interface AMapMapOptions {
  zoom?: number;
  center?: [number, number];
  viewMode?: "2D" | "3D";
  mapStyle?: string;
}

export interface AMapMap {
  add(overlay: unknown): void;
  remove(overlay: unknown): void;
  clearMap(): void;
  setFitView(overlays?: unknown[], immediately?: boolean, avoid?: number[]): void;
  setZoomAndCenter(zoom: number, center: [number, number]): void;
  setMapStyle(style: string): void;
  getZoom?(): number;
  on?(event: string, handler: (event: unknown) => void): void;
  getSize?(): { width: number; height: number };
  resize?(): void;
  destroy(): void;
}

export interface AMapMarker {
  on(event: string, handler: () => void): void;
  setPosition?(position: [number, number]): void;
}

export interface AMapNamespace {
  Map: new (container: HTMLElement | string, options?: AMapMapOptions) => AMapMap;
  Marker: new (options: Record<string, unknown>) => AMapMarker;
  Pixel: new (x: number, y: number) => unknown;
  Polyline: new (options: Record<string, unknown>) => unknown;
}

declare global {
  interface Window {
    AMap?: AMapNamespace;
    _AMapSecurityConfig?: {
      serviceHost?: string;
      securityJsCode?: string;
    };
  }
}

export {};
