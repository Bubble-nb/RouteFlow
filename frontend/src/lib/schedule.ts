import type { Stop } from "../types/trip";

/**
 * Keep the day's original time slots, but assign them to the new order after
 * a manual reorder. Times stay chronological without inventing travel times
 * that we cannot know before the road segments are recalculated.
 *
 * Stops with a locked time are deliberately left untouched: moving a locked
 * appointment would violate the user's constraint, so the caller can show a
 * short note instead of silently changing it.
 */
export function reflowArrivalTimes(stops: Stop[]): Stop[] {
  if (stops.some((stop) => stop.timeLocked)) return stops;

  const slots = stops
    .map((stop) => stop.arrivalTime)
    .filter((time): time is string => Boolean(time))
    .sort((a, b) => a.localeCompare(b));

  if (slots.length < 2) return stops;

  let slotIndex = 0;
  return stops.map((stop) => {
    if (!stop.arrivalTime) return stop;
    const time = slots[slotIndex];
    slotIndex += 1;
    return time === stop.arrivalTime ? stop : { ...stop, arrivalTime: time };
  });
}
