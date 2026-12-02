import type { IconName } from "../components/Icon";
import type { TransportMode } from "../types/trip";

export type TripTravelMode = Exclude<TransportMode, "unknown">;

export interface TravelModeOption {
  value: TripTravelMode;
  key: string;
  shortKey: string;
  icon: IconName;
}

/** Mirrors the AMap route planner tabs: drive / transit / walk / ride. */
export const TRAVEL_MODES: TravelModeOption[] = [
  { value: "driving", key: "自驾", shortKey: "自驾", icon: "car" },
  { value: "transit", key: "公共交通", shortKey: "公交", icon: "transit" },
  { value: "walking", key: "步行", shortKey: "步行", icon: "walk" },
  { value: "cycling", key: "骑行", shortKey: "骑行", icon: "bike" },
];

export function tripTravelMode(trip: {
  travelMode?: TransportMode;
  days?: { defaultTransport?: TransportMode }[];
}): TripTravelMode {
  const value = trip.travelMode ?? trip.days?.[0]?.defaultTransport ?? "walking";
  return value === "unknown" ? "walking" : value;
}
