"""Per-process request cap for the model agent."""

import time
from collections import deque
from collections.abc import Callable


class SlidingWindowRateLimiter:
    """Sliding one-minute window shared by every caller of one process.

    The example has one card and no users, so a per-process cap is what bounds what a running demo
    can spend.
    """

    def __init__(
        self, limit: int, window_seconds: float = 60.0, now: Callable[[], float] = time.monotonic
    ) -> None:
        self._limit = limit
        self._window = window_seconds
        self._now = now
        self._calls: deque[float] = deque()

    def try_acquire(self) -> bool:
        """Counts a call and returns True, or returns False when the window is full."""
        now = self._now()
        while self._calls and now - self._calls[0] >= self._window:
            self._calls.popleft()
        if len(self._calls) >= self._limit:
            return False
        self._calls.append(now)
        return True
