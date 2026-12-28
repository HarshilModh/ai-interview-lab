"""The current time. Services ask this module, so tests can move time by hand."""

from datetime import datetime, timezone
from typing import Protocol


class Clock(Protocol):
    def now(self) -> datetime: ...


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(timezone.utc)


_current: Clock = SystemClock()


def now() -> datetime:
    return _current.now()


def use(clock: Clock) -> Clock:
    """Replace the clock and return the previous one."""
    global _current
    previous, _current = _current, clock
    return previous
