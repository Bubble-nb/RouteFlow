import { useEffect } from "react";

import { subscribeDataChange, type DataChangeEvent } from "../services/dataEvents";

export function useRemoteDataChange(
  handler: (event: DataChangeEvent) => void,
): void {
  useEffect(() => subscribeDataChange(handler), [handler]);
}
