export {};

declare global {
  interface Window {
    RouteFlowGlass?: {
      setBounds(
        left: number,
        top: number,
        width: number,
        height: number,
        viewportWidth: number,
        iconCenterY: number,
        labelBaseline: number,
      ): void;
      selectTab(index: number, count: number, animate: boolean): void;
      hideIndicator(index: number): void;
      setTheme(dark: boolean): void;
      setFont(kind: "wenkai" | "system"): void;
      hide(): void;
    };
    RouteFlowFootprint?: {
      show(
        left: number,
        top: number,
        width: number,
        height: number,
        viewportWidth: number,
        distanceKm: number,
        journeys: number,
        cities: number,
        places: number,
        dark: boolean,
      ): void;
      setBounds(
        left: number,
        top: number,
        width: number,
        height: number,
        viewportWidth: number,
      ): void;
      setData(
        distanceKm: number,
        journeys: number,
        cities: number,
        places: number,
      ): void;
      setTheme(dark: boolean): void;
      hide(): void;
    };
  }
}
