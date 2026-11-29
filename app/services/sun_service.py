"""
Today's sun: light, rise and set, height and the change in day length.

Worked out locally and good to within a couple of minutes.
"""

import math
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from app.services.moon_service import (
    OBLIQUITY,
    days_since_epoch,
    next_crossing,
    sidereal_angle,
    sun_longitude,
)

# Heights of the Sun's centre in degrees that mark each event
RISE_SET = -0.833  # upper edge on the horizon, allowing for refraction
TWILIGHT = -6  # first and last usable light (civil twilight)
GOLDEN = 6  # low, warm light below this height
STEP = timedelta(minutes=20)


def position(when: datetime, lon: float) -> tuple:
    """(declination in radians, hour angle in degrees) of the Sun."""
    d = days_since_epoch(when)
    longitude = math.radians(sun_longitude(d))
    right_ascension = math.atan2(
        math.cos(OBLIQUITY) * math.sin(longitude), math.cos(longitude)
    )
    declination = math.asin(math.sin(OBLIQUITY) * math.sin(longitude))
    hour_angle = sidereal_angle(d) + lon - math.degrees(right_ascension)
    return declination, (hour_angle + 180) % 360 - 180


def altitude(when: datetime, lat: float, lon: float) -> float:
    declination, hour_angle = position(when, lon)
    phi = math.radians(lat)
    return math.degrees(
        math.asin(
            math.sin(phi) * math.sin(declination)
            + math.cos(phi) * math.cos(declination) * math.cos(math.radians(hour_angle))
        )
    )


def solar_day(date, lat: float, lon: float, zone: ZoneInfo) -> dict:
    """Events on one local date. An event that does not happen is None."""
    start = datetime(date.year, date.month, date.day, tzinfo=zone).astimezone(timezone.utc)
    whole = timedelta(hours=24)

    def crossing(height: float, rising: bool) -> Optional[datetime]:
        above = lambda when: altitude(when, lat, lon) - height
        return next_crossing(above, start, STEP, whole, rising)

    # The Sun is highest when its hour angle passes through zero
    noon = next_crossing(lambda when: position(when, lon)[1], start, STEP, whole, True)
    rise, sets = crossing(RISE_SET, True), crossing(RISE_SET, False)
    if rise and sets and sets > rise:
        length = (sets - rise).total_seconds()
    elif not rise and not sets:
        # Polar day or night
        length = 86400 if altitude(start + whole / 2, lat, lon) > RISE_SET else 0
    else:
        length = None
    return {
        "dawn": crossing(TWILIGHT, True),
        "sunrise": rise,
        "golden_morning_end": crossing(GOLDEN, True),
        "noon": noon,
        "golden_evening_start": crossing(GOLDEN, False),
        "sunset": sets,
        "dusk": crossing(TWILIGHT, False),
        "noon_altitude": round(altitude(noon, lat, lon), 1) if noon else None,
        "day_length": length,
    }


def next_solstice(now: datetime, lat: float) -> Optional[dict]:
    found = []
    for longitude, northern, southern in (
        (90, "summer", "winter"),
        (270, "winter", "summer"),
    ):
        offset = lambda when: (sun_longitude(days_since_epoch(when)) - longitude + 180) % 360 - 180
        when = next_crossing(offset, now, timedelta(days=5), timedelta(days=370), True)
        if when:
            found.append((when, northern if lat >= 0 else southern))
    if not found:
        return None
    when, season = min(found)
    return {"season": season, "time": when.isoformat(timespec="minutes")}


def sun(now: datetime, lat: float, lon: float, zone: ZoneInfo) -> dict:
    today = now.astimezone(zone).date()
    day = solar_day(today, lat, lon, zone)
    yesterday = solar_day(today - timedelta(days=1), lat, lon, zone)
    tomorrow = solar_day(today + timedelta(days=1), lat, lon, zone)

    def stamp(value):
        return value.isoformat(timespec="minutes") if isinstance(value, datetime) else value

    change = None
    if day["day_length"] is not None and yesterday["day_length"] is not None:
        change = round(day["day_length"] - yesterday["day_length"])
    length = day.pop("day_length")
    return {
        **{name: stamp(value) for name, value in day.items()},
        "day_length": None if length is None else round(length),
        "change": change,
        "tomorrow_sunrise": stamp(tomorrow["sunrise"]),
        "solstice": next_solstice(now, lat),
    }
