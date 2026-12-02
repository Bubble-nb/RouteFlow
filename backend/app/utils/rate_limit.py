from __future__ import annotations

import time
from collections import deque
from typing import Callable


class SlidingWindowLimiter:
    """Small in-process limiter for a single-user/local-first deployment."""

    def __init__(
        self,
        limit: int = 300,
        window_seconds: int = 60,
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.limit = max(1, limit)
        self.window_seconds = max(1, window_seconds)
        self._clock = clock
        self._events: dict[str, deque[float]] = {}

    def allow(self, key: str) -> tuple[bool, int]:
        now = self._clock()
        bucket = self._events.setdefault(key, deque())
        while bucket and now - bucket[0] >= self.window_seconds:
            bucket.popleft()

        if len(bucket) >= self.limit:
            retry_after = max(
                1,
                int(self.window_seconds - (now - bucket[0])) + 1,
            )
            return False, retry_after

        bucket.append(now)
        if len(self._events) > 2048:
            stale = [
                item
                for item, events in self._events.items()
                if not events or now - events[-1] >= self.window_seconds
            ]
            for item in stale:
                self._events.pop(item, None)
        return True, 0

    def clear(self) -> None:
        self._events.clear()
