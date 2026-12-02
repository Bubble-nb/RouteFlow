import type {
  Stop,
  StopStatus,
  TransportMode,
  Trip,
  TripDay,
} from "../types/trip";
import { storage } from "../services/storage";

import rawPois from "./xian-sample-pois.json";

interface Poi {
  poiId: string;
  name: string;
  address: string | null;
  city: string | null;
  longitude: number;
  latitude: number;
  category: string | null;
}

type PoiMap = Record<string, Poi[]>;

const pois = rawPois as unknown as PoiMap;

function poi(key: string): Poi {
  const first = pois[key]?.[0];
  if (!first) throw new Error(`Missing sample POI: ${key}`);
  return first;
}

function makeStop(
  key: string,
  dayNumber: number,
  order: number,
  originalName: string,
  arrivalTime: string,
  stayMinutes: number,
  transportToNext: TransportMode,
  status: StopStatus,
): Stop {
  const point = poi(key);
  return {
    id: `stop-xian-${dayNumber}-${order}`,
    order,
    originalName,
    name: point.name,
    category: point.category,
    city: point.city ?? "西安",
    address: point.address,
    poiId: point.poiId,
    coordinates: {
      longitude: point.longitude,
      latitude: point.latitude,
      coordinateSystem: "GCJ-02",
    },
    arrivalTime,
    departureTime: null,
    stayMinutes,
    transportToNext,
    required: false,
    optional: false,
    orderLocked: false,
    timeLocked: false,
    status,
    matchStatus: "confirmed",
    sourceText: null,
    sourceDocumentId: null,
    informationSource: "user_confirmed",
    notes: "",
  };
}

function makeDay(
  dayNumber: number,
  date: string,
  title: string,
  defaultTransport: TransportMode,
  stops: Stop[],
): TripDay {
  return {
    id: `day-xian-${dayNumber}`,
    dayNumber,
    date,
    title,
    city: "西安",
    defaultTransport,
    stops,
    segments: [],
    notes: "",
  };
}

const day1 = makeDay(1, "2026-11-28", "城墙以内", "walking", [
  makeStop("zhonglou", 1, 1, "钟楼", "09:00", 30, "walking", "visited"),
  makeStop("huimin", 1, 2, "回民街", "09:40", 60, "walking", "visited"),
  makeStop("yongningmen", 1, 3, "西安城墙 · 永宁门", "11:00", 90, "walking", "en_route"),
  makeStop("shuyuanmen", 1, 4, "书院门", "13:00", 40, "walking", "pending"),
  makeStop("beilin", 1, 5, "碑林博物馆", "13:40", 60, "unknown", "pending"),
]);

const day2 = makeDay(2, "2026-11-29", "雁塔以南", "walking", [
  makeStop("shaanxi", 2, 1, "陕西历史博物馆", "09:30", 120, "walking", "pending"),
  makeStop("dayanta", 2, 2, "大雁塔 · 北广场", "11:30", 150, "walking", "pending"),
  makeStop("furongyuan", 2, 3, "大唐芙蓉园", "14:00", 240, "walking", "pending"),
  makeStop("buyecheng", 2, 4, "大唐不夜城", "18:30", 90, "unknown", "pending"),
]);

const day3 = makeDay(3, "2026-11-30", "临潼以东", "driving", [
  makeStop("bingmayong", 3, 1, "秦始皇帝陵博物院", "08:30", 240, "driving", "pending"),
  makeStop("huaqing", 3, 2, "华清宫", "13:30", 180, "unknown", "pending"),
]);

export const SAMPLE_TRIP: Trip = {
  id: "trip-xian-3d",
  schemaVersion: 1,
  title: "西安 · 三日",
  travelMode: "walking",
  cities: ["西安"],
  startDate: "2026-11-28",
  endDate: "2026-11-30",
  days: [day1, day2, day3],
  unassignedStops: [],
  sourceDocuments: [],
  createdAt: "2026-11-28T01:00:00.000Z",
  updatedAt: "2026-11-28T01:00:00.000Z",
};

const SEED_KEY = "routeflow:seeded-v1";

export async function ensureSampleTrip(): Promise<void> {
  if (localStorage.getItem(SEED_KEY)) return;
  const trips = await storage.listTrips();
  if (trips.length === 0) {
    await storage.saveTrip(SAMPLE_TRIP);
  }
  localStorage.setItem(SEED_KEY, "1");
}
