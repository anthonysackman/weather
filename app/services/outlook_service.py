"""
What's coming and what's around: forecast, official alerts, air quality, river
level, radar and moon.

Each source is cached and fails on its own, so one outage only blanks one part
of the dashboard.
"""

import asyncio
import logging
import math
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

import httpx

from app.services.air_quality_client import AirQualityClient

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
NWS_URL = "https://api.weather.gov"
RIVER_URL = "https://api.water.noaa.gov/nwps/v1/gauges"
RADAR_URL = "https://radar.weather.gov/ridge/standard/{}_loop.gif"
# The National Weather Service asks automated clients to name themselves
HEADERS = {"User-Agent": "weather-station-dashboard"}

# NOAA gauge ID. The default is the Skagit River near Mount Vernon, WA.
# Set RIVER_GAUGE to another ID, or to nothing to hide the river.
DEFAULT_RIVER_GAUGE = "MVEW1"

RETRY_SECONDS = 60
_cache: dict = {}


async def cached(key: tuple, ttl: int, max_age: int, fetch):
    """
    Result of `fetch`, reused for `ttl` seconds. After a failure the previous
    result is served until it is `max_age` old, then None.
    """
    now = time.monotonic()
    entry = _cache.get(key)
    if not entry or now >= entry["next"]:
        try:
            entry = {"data": await fetch(), "at": now, "next": now + ttl}
        except Exception as e:
            logger.error(f"Could not fetch {key[0]}: {e}")
            entry = {
                "data": entry["data"] if entry else None,
                "at": entry["at"] if entry else now,
                "next": now + RETRY_SECONDS,
            }
        _cache[key] = entry
    return entry["data"] if now - entry["at"] <= max_age else None


async def get_json(url: str, params: dict = None) -> dict:
    async with httpx.AsyncClient(
        timeout=15, headers=HEADERS, follow_redirects=True
    ) as client:
        response = await client.get(url, params=params)
        response.raise_for_status()
        return response.json()


# ---- Forecast -------------------------------------------------------------


def condition(code: Optional[int]) -> tuple:
    """(description, kind) for a WMO weather code."""
    table = {
        0: ("Clear", "clear"),
        1: ("Mostly clear", "clear"),
        2: ("Partly cloudy", "partly"),
        3: ("Overcast", "cloudy"),
        45: ("Fog", "fog"),
        48: ("Freezing fog", "fog"),
        51: ("Light drizzle", "drizzle"),
        53: ("Drizzle", "drizzle"),
        55: ("Heavy drizzle", "drizzle"),
        56: ("Freezing drizzle", "drizzle"),
        57: ("Freezing drizzle", "drizzle"),
        61: ("Light rain", "rain"),
        63: ("Rain", "rain"),
        65: ("Heavy rain", "rain"),
        66: ("Freezing rain", "rain"),
        67: ("Heavy freezing rain", "rain"),
        71: ("Light snow", "snow"),
        73: ("Snow", "snow"),
        75: ("Heavy snow", "snow"),
        77: ("Snow grains", "snow"),
        80: ("Light showers", "rain"),
        81: ("Showers", "rain"),
        82: ("Heavy showers", "rain"),
        85: ("Snow showers", "snow"),
        86: ("Heavy snow showers", "snow"),
        95: ("Thunderstorm", "storm"),
        96: ("Thunderstorm with hail", "storm"),
        99: ("Thunderstorm with hail", "storm"),
    }
    return table.get(code, ("Unknown", "cloudy"))


def compass(degrees: Optional[float]) -> Optional[str]:
    if degrees is None:
        return None
    points = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()
    return points[round(degrees / 22.5) % 16]


def rows(block: dict) -> list:
    """Turn Open-Meteo's parallel lists into one dict per time."""
    keys = list(block)
    return [dict(zip(keys, values)) for values in zip(*(block[k] for k in keys))]


async def fetch_forecast(lat: float, lon: float, tz_name: str) -> dict:
    data = await get_json(
        FORECAST_URL,
        {
            "latitude": f"{lat:.4f}",
            "longitude": f"{lon:.4f}",
            "timezone": tz_name,
            "temperature_unit": "fahrenheit",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "forecast_days": 7,
            "current": "temperature_2m,apparent_temperature,weather_code,is_day,"
            "wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation",
            "hourly": "temperature_2m,precipitation_probability,precipitation,"
            "weather_code,wind_gusts_10m,is_day",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,"
            "precipitation_sum,precipitation_probability_max,sunrise,sunset,"
            "uv_index_max",
        },
    )
    return {
        "current": data["current"],
        "hourly": rows(data["hourly"]),
        "daily": rows(data["daily"]),
    }


def next_hours(forecast: dict, local_now: datetime, count: int = 24) -> list:
    start = local_now.strftime("%Y-%m-%dT%H:00")
    return [h for h in forecast["hourly"] if h["time"] >= start][:count]


def clock(stamp: str, local_now: datetime) -> str:
    """'4 PM', or 'tomorrow 4 AM', for a local forecast time."""
    when = datetime.fromisoformat(stamp)
    text = f"{when.hour % 12 or 12} {'AM' if when.hour < 12 else 'PM'}"
    return text if when.date() == local_now.date() else f"tomorrow {text}"


def callouts(forecast: dict, local_now: datetime) -> list:
    """Short statements about what's coming in the next 24 hours."""
    hours = next_hours(forecast, local_now)
    if not hours:
        return []
    notes = []

    def first(test):
        return next((h for h in hours if test(h)), None)

    def value(h, key, missing=0):
        return missing if h.get(key) is None else h[key]

    storm = first(lambda h: h["weather_code"] in (95, 96, 99))
    if storm:
        notes.append(
            {"icon": "storm", "text": f"Thunderstorms possible {clock(storm['time'], local_now)}"}
        )

    def wet(h):
        return value(h, "precipitation") >= 0.01 and value(h, "precipitation_probability") >= 50

    raining = (forecast["current"].get("precipitation") or 0) > 0
    if raining:
        dry = first(lambda h: value(h, "precipitation_probability", 100) < 30)
        text = (
            f"Rain easing around {clock(dry['time'], local_now)}"
            if dry
            else "Rain continuing for the next 24 hours"
        )
        notes.append({"icon": "umbrella", "text": text})
    else:
        start = first(wet)
        text = (
            f"Rain likely from {clock(start['time'], local_now)}"
            if start
            else "No significant rain in the next 24 hours"
        )
        notes.append({"icon": "umbrella", "text": text})

    heavy = first(lambda h: value(h, "precipitation") >= 0.15)
    if heavy:
        notes.append(
            {"icon": "cloud-rain", "text": f"Heavy rain around {clock(heavy['time'], local_now)}"}
        )

    total = sum(value(h, "precipitation") for h in hours)
    if total >= 0.5:
        notes.append({"icon": "droplet", "text": f"{total:.1f} in of precipitation in 24 hours"})

    gusty = max(hours, key=lambda h: value(h, "wind_gusts_10m"))
    if value(gusty, "wind_gusts_10m") >= 30:
        notes.append(
            {
                "icon": "wind",
                "text": f"Gusts to {gusty['wind_gusts_10m']:.0f} mph "
                f"around {clock(gusty['time'], local_now)}",
            }
        )

    coldest = min(hours, key=lambda h: value(h, "temperature_2m", 999))
    low = value(coldest, "temperature_2m", 999)
    if low <= 36:
        word = "Freezing" if low <= 32 else "Frost possible"
        notes.append(
            {
                "icon": "snowflake",
                "text": f"{word}, {low:.0f}° around {clock(coldest['time'], local_now)}",
            }
        )
    return notes


def shape_forecast(forecast: dict, local_now: datetime) -> dict:
    current = forecast["current"]
    description, kind = condition(current.get("weather_code"))
    today = local_now.date().isoformat()
    days = [d for d in forecast["daily"] if d["time"] >= today]
    first_day = days[0] if days else {}

    return {
        "conditions": {
            "temperature": current.get("temperature_2m"),
            "feels_like": current.get("apparent_temperature"),
            "description": description,
            "kind": kind,
            "is_day": bool(current.get("is_day")),
            "wind_speed": current.get("wind_speed_10m"),
            "wind_gusts": current.get("wind_gusts_10m"),
            "wind_degrees": current.get("wind_direction_10m"),
            "wind_from": compass(current.get("wind_direction_10m")),
            "high": first_day.get("temperature_2m_max"),
            "low": first_day.get("temperature_2m_min"),
            "sunrise": first_day.get("sunrise"),
            "sunset": first_day.get("sunset"),
            "uv_max": first_day.get("uv_index_max"),
        },
        "callouts": callouts(forecast, local_now),
        "hourly": [
            {
                "time": h["time"],
                "temperature": h["temperature_2m"],
                "chance": h["precipitation_probability"],
                "precipitation": h["precipitation"],
                "kind": condition(h["weather_code"])[1],
                "is_day": bool(h["is_day"]),
            }
            for h in next_hours(forecast, local_now)
        ],
        "daily": [
            {
                "date": d["time"],
                "high": d["temperature_2m_max"],
                "low": d["temperature_2m_min"],
                "precipitation": d["precipitation_sum"],
                "chance": d["precipitation_probability_max"],
                "description": condition(d["weather_code"])[0],
                "kind": condition(d["weather_code"])[1],
            }
            for d in days
        ],
    }


# ---- Official alerts ------------------------------------------------------


async def fetch_alerts(lat: float, lon: float) -> list:
    data = await get_json(f"{NWS_URL}/alerts/active", {"point": f"{lat:.4f},{lon:.4f}"})
    return [feature["properties"] for feature in data["features"]]


def shape_alerts(alerts: list, now: datetime) -> list:
    """Alerts still in effect, most severe first. Area names are left out."""
    rank = {"Extreme": 0, "Severe": 1, "Moderate": 2, "Minor": 3}
    current = []
    for a in alerts:
        if a.get("status") != "Actual" or a.get("messageType") == "Cancel":
            continue
        ends = a.get("ends") or a.get("expires")
        if ends and datetime.fromisoformat(ends) <= now:
            continue
        current.append(
            {
                "event": a.get("event"),
                "severity": a.get("severity"),
                "starts": a.get("onset") or a.get("effective"),
                "ends": ends,
                "headline": a.get("headline"),
                "description": a.get("description"),
                "instruction": a.get("instruction"),
            }
        )
    return sorted(current, key=lambda a: rank.get(a["severity"], 4))


# ---- Radar ----------------------------------------------------------------


async def fetch_radar_station(lat: float, lon: float) -> str:
    data = await get_json(f"{NWS_URL}/points/{lat:.4f},{lon:.4f}")
    station = data["properties"]["radarStation"]
    if not station or not station.isalnum():
        raise ValueError("No radar station for this location")
    return station


# ---- River ----------------------------------------------------------------


async def fetch_river(gauge: str) -> dict:
    info, flow = await asyncio.gather(
        get_json(f"{RIVER_URL}/{gauge}"), get_json(f"{RIVER_URL}/{gauge}/stageflow")
    )
    return {"info": info, "flow": flow}


def usable(stage: Optional[float]) -> Optional[float]:
    """NOAA uses -999 and -9999 for missing values."""
    return None if stage is None or stage <= -999 else stage


def shape_river(river: dict, now: datetime) -> Optional[dict]:
    info, flow = river["info"], river["flow"]

    def series(name):
        points = flow.get(name, {}).get("data", [])
        parsed = (
            (datetime.fromisoformat(p["validTime"].replace("Z", "+00:00")), usable(p["primary"]))
            for p in points
        )
        return [(when, stage) for when, stage in parsed if stage is not None]

    observed = [p for p in series("observed") if p[0] >= now - timedelta(days=7)]
    if not observed:
        return None
    forecast = [p for p in series("forecast") if p[0] > observed[-1][0]]
    latest_at, latest = observed[-1]

    earlier = [stage for when, stage in observed if when <= latest_at - timedelta(hours=3)]
    change = latest - earlier[-1] if earlier else 0
    trend = "rising" if change > 0.1 else "falling" if change < -0.1 else "steady"

    categories = info.get("flood", {}).get("categories", {})
    stages = {
        name: usable(categories.get(name, {}).get("stage"))
        for name in ("action", "minor", "moderate", "major")
    }
    peak = max(forecast, key=lambda p: p[1]) if forecast else None
    reached = [n for n, stage in stages.items() if stage is not None and latest >= stage]

    return {
        "name": info.get("name"),
        "stage": latest,
        "unit": "ft",
        "observed_at": latest_at.isoformat(),
        "trend": trend,
        "level": reached[-1] if reached else "normal",
        "stages": stages,
        "forecast_peak": {"stage": peak[1], "time": peak[0].isoformat()} if peak else None,
        # One observation an hour is plenty for the graph
        "observed": [
            [when.isoformat(), stage] for when, stage in observed if when.minute == 0
        ]
        + ([] if latest_at.minute == 0 else [[latest_at.isoformat(), latest]]),
        "forecast": [[when.isoformat(), stage] for when, stage in forecast],
    }


# ---- Air and moon ---------------------------------------------------------


async def fetch_air(lat: float, lon: float, tz_name: str) -> dict:
    air = await AirQualityClient().get_air_quality(lat, lon, tz_name)
    if not air:
        raise ValueError("No air quality data")
    return {
        "aqi": air.aqi,
        "category": air.category,
        "main_pollutant": air.dominant_pollutant,
        "pm2_5": air.pm2_5,
    }


def moon(now: datetime) -> dict:
    """Approximate phase from the average length of a lunar month."""
    month = 29.530588853
    known_new_moon = datetime(2000, 1, 6, 18, 14, tzinfo=timezone.utc)
    age = ((now - known_new_moon).total_seconds() / 86400) % month
    names = [
        "New moon",
        "Waxing crescent",
        "First quarter",
        "Waxing gibbous",
        "Full moon",
        "Waning gibbous",
        "Last quarter",
        "Waning crescent",
    ]
    return {
        "phase": names[int(age / month * 8 + 0.5) % 8],
        "illumination": round((1 - math.cos(2 * math.pi * age / month)) / 2 * 100),
    }


# ---- Everything together --------------------------------------------------


async def build_outlook(lat: float, lon: float, zone: ZoneInfo) -> dict:
    here = (round(lat, 4), round(lon, 4))
    gauge = os.environ.get("RIVER_GAUGE", DEFAULT_RIVER_GAUGE).strip()

    async def nothing():
        return None

    # (name, seconds to reuse, seconds an old copy stays good enough, fetch)
    forecast, alerts, air, radar, river = await asyncio.gather(
        cached(("forecast", here), 900, 3 * 3600, lambda: fetch_forecast(lat, lon, zone.key)),
        cached(("alerts", here), 180, 900, lambda: fetch_alerts(lat, lon)),
        cached(("air", here), 1800, 6 * 3600, lambda: fetch_air(lat, lon, zone.key)),
        cached(("radar", here), 86400, 30 * 86400, lambda: fetch_radar_station(lat, lon)),
        cached(("river", gauge), 900, 6 * 3600, lambda: fetch_river(gauge))
        if gauge.isalnum()
        else nothing(),
    )

    now = datetime.now(timezone.utc)

    def safely(name, build):
        try:
            return build()
        except Exception as e:
            logger.error(f"Could not read {name} data: {e}")
            return None

    shaped = None
    if forecast:
        shaped = safely("forecast", lambda: shape_forecast(forecast, now.astimezone(zone).replace(tzinfo=None)))

    return {
        "forecast": shaped,
        # None means alerts could not be checked, which differs from no alerts
        "alerts": None if alerts is None else safely("alert", lambda: shape_alerts(alerts, now)),
        "air": air,
        "moon": moon(now),
        "radar": RADAR_URL.format(radar) if radar else None,
        "river": safely("river", lambda: shape_river(river, now)) if river else None,
    }
