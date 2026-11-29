"""
Moon phase, rise and set, worked out locally.

Uses a short form of the lunar position series, which is good to within a few
minutes for rise and set and about an hour for the date of a full or new moon.
"""

import math
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

EPOCH = datetime(2000, 1, 1, 12, tzinfo=timezone.utc)
OBLIQUITY = math.radians(23.4397)
# Height of the Moon's centre as its upper edge crosses the horizon, in degrees
HORIZON = 0.125
NAMES = [
    "New moon",
    "Waxing crescent",
    "First quarter",
    "Waxing gibbous",
    "Full moon",
    "Waning gibbous",
    "Last quarter",
    "Waning crescent",
]


def sin(degrees: float) -> float:
    return math.sin(math.radians(degrees))


def days_since_epoch(when: datetime) -> float:
    return (when - EPOCH).total_seconds() / 86400


def sidereal_angle(d: float) -> float:
    """How far the Earth has turned against the stars at Greenwich, in degrees."""
    return (280.46061837 + 360.98564736629 * d) % 360


def sun_longitude(d: float) -> float:
    anomaly = 357.529 + 0.98560028 * d
    mean = 280.459 + 0.98564736 * d
    return (mean + 1.915 * sin(anomaly) + 0.020 * sin(2 * anomaly)) % 360


def moon_position(d: float) -> tuple:
    """Ecliptic (longitude, latitude) of the Moon in degrees."""
    mean = 218.316 + 13.176396 * d
    anomaly = 134.963 + 13.064993 * d
    node = 93.272 + 13.229350 * d
    apart = 297.850 + 12.190749 * d
    sun = 357.529 + 0.98560028 * d
    longitude = (
        mean
        + 6.289 * sin(anomaly)
        + 1.274 * sin(2 * apart - anomaly)
        + 0.658 * sin(2 * apart)
        + 0.214 * sin(2 * anomaly)
        - 0.186 * sin(sun)
        - 0.114 * sin(2 * node)
    )
    latitude = (
        5.128 * sin(node)
        + 0.281 * sin(anomaly + node)
        + 0.278 * sin(anomaly - node)
        + 0.173 * sin(2 * apart - node)
    )
    return longitude % 360, latitude


def elongation(when: datetime) -> float:
    """Degrees the Moon is ahead of the Sun: 0 is new, 180 is full."""
    d = days_since_epoch(when)
    return (moon_position(d)[0] - sun_longitude(d)) % 360


def altitude(when: datetime, lat: float, lon: float) -> float:
    d = days_since_epoch(when)
    longitude, latitude = (math.radians(v) for v in moon_position(d))
    right_ascension = math.atan2(
        math.sin(longitude) * math.cos(OBLIQUITY)
        - math.tan(latitude) * math.sin(OBLIQUITY),
        math.cos(longitude),
    )
    declination = math.asin(
        math.sin(latitude) * math.cos(OBLIQUITY)
        + math.cos(latitude) * math.sin(OBLIQUITY) * math.sin(longitude)
    )
    hour_angle = math.radians(sidereal_angle(d) + lon) - right_ascension
    phi = math.radians(lat)
    return math.degrees(
        math.asin(
            math.sin(phi) * math.sin(declination)
            + math.cos(phi) * math.cos(declination) * math.cos(hour_angle)
        )
    )


def next_crossing(
    value: Callable, start: datetime, step: timedelta, limit: timedelta, rising: bool
) -> Optional[datetime]:
    """When `value` next passes through zero in the given direction."""
    direction = 1 if rising else -1
    before = start
    while before < start + limit:
        after = before + step
        # A large jump is an angle wrapping around, not a crossing
        a, b = direction * value(before), direction * value(after)
        if a < 0 <= b and b - a < 180:
            for _ in range(20):
                middle = before + (after - before) / 2
                if direction * value(middle) < 0:
                    before = middle
                else:
                    after = middle
            return after
        before = after
    return None


def moon(now: datetime, lat: float, lon: float) -> dict:
    angle = elongation(now)

    def next_phase(target: float) -> Optional[str]:
        offset = lambda when: (elongation(when) - target + 180) % 360 - 180
        found = next_crossing(offset, now, timedelta(days=1), timedelta(days=31), True)
        return found.isoformat(timespec="minutes") if found else None

    def next_horizon(rising: bool) -> Optional[str]:
        height = lambda when: altitude(when, lat, lon) - HORIZON
        found = next_crossing(
            height, now, timedelta(minutes=20), timedelta(hours=48), rising
        )
        return found.isoformat(timespec="minutes") if found else None

    return {
        "phase": NAMES[int(angle / 45 + 0.5) % 8],
        "illumination": round((1 - math.cos(math.radians(angle))) / 2 * 100),
        "angle": round(angle, 1),
        "next_full": next_phase(180),
        "next_new": next_phase(0),
        "rise": next_horizon(True),
        "set": next_horizon(False),
    }
