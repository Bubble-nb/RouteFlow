import { createId } from "../lib/id";

export type DataChangePayload =
  | {
      entityType: "trip";
      entityId: string;
      revision?: number;
      action: "created" | "updated" | "deleted";
    }
  | {
      entityType: "preferences";
      entityId: "default";
      action: "updated";
    }
  | {
      entityType: "moment";
      entityId: string;
      action: "created" | "updated" | "deleted";
    };

export type DataChangeEvent = DataChangePayload & { sourceId: string };

const CHANNEL_NAME = "routeflow:data-v1";
export const dataTabId = createId();
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

export function publishDataChange(event: DataChangePayload): void {
  try {
    getChannel()?.postMessage({ ...event, sourceId: dataTabId });
  } catch {
    // BroadcastChannel is an enhancement; IndexedDB revision checks still
    // protect data when it is unavailable.
  }
}

export function subscribeDataChange(
  handler: (event: DataChangeEvent) => void,
): () => void {
  const bus = getChannel();
  if (!bus) return () => undefined;
  const listener = (message: MessageEvent<DataChangeEvent>) => {
    if (!message.data || message.data.sourceId === dataTabId) return;
    handler(message.data);
  };
  bus.addEventListener("message", listener);
  return () => bus.removeEventListener("message", listener);
}
