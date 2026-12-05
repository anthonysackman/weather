"""
What's coming and what's around: forecast, official alerts, air quality, river
level, radar, tides, sun and moon.

Each source is cached and fails on its own, so one outage only blanks one part
of the dashboard.
"""

import asyncio
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

import httpx

from app.services import tide_service
from app.services.air_quality_client import AirQualityClient
from app.services.moon_service import moon
from app.services.sun_service import sun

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
            "wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,uv_index",
            "hourly": "temperature_2m,precipitation_probability,precipitation,"
            "weather_code,wind_gusts_10m,is_day,uv_index",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,"
            "precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,"
            "sunrise,sunset,uv_index_max",
        },
    )
    return {
        "current": data["current"],
        "hourly": rows(data["hourly"]),
        "daily": rows(data["daily"]),
    }


# Ground and sky extras ride on their own request, so a field Open-Meteo
# changes can never break the main forecast
async def fetch_ground(lat: float, lon: float, tz_name: str) -> dict:
    data = await get_json(
        FORECAST_URL,
        {
            "latitude": f"{lat:.4f}",
            "longitude": f"{lon:.4f}",
            "timezone": tz_name,
            "temperature_unit": "fahrenheit",
            "precipitation_unit": "inch",
            "forecast_days": 3,
            "hourly": "freezing_level_height,snowfall,snow_depth,"
            "soil_temperature_0cm,soil_moisture_0_to_1cm,cloud_cover",
        },
    )
    return {"units": data.get("hourly_units", {}), "hourly": rows(data["hourly"])}


def shape_ground(ground: dict, local_now: datetime) -> dict:
    """Freezing level, snow and soil, in feet, inches, degrees F and percent."""
    units = ground["units"]
    start = local_now.strftime("%Y-%m-%dT%H:00")
    hours = [h for h in ground["hourly"] if h["time"] >= start][:24]
    if not hours:
        return {}

    def feet(v):
        return None if v is None else v * (3.28084 if units.get("freezing_level_height") == "m" else 1)

    def snow_inches(v):
        if v is None:
            return None
        return v * {"m": 39.3701, "ft": 12}.get(units.get("snow_depth"), 1)

    def snowfall_inches(v):
        return None if v is None else (v / 2.54 if units.get("snowfall") == "cm" else v)

    def degrees_f(v):
        return None if v is None else (v * 9 / 5 + 32 if units.get("soil_temperature_0cm") == "°C" else v)

    levels = [feet(h["freezing_level_height"]) for h in hours if h["freezing_level_height"] is not None]
    now = hours[0]
    moisture = now["soil_moisture_0_to_1cm"]
    return {
        "freezing_level": round(levels[0]) if levels else None,
        "freezing_low": round(min(levels)) if levels else None,
        "freezing_high": round(max(levels)) if levels else None,
        "snowfall_24h": round(sum(snowfall_inches(h["snowfall"]) or 0 for h in hours), 1),
        "snow_depth": None if now["snow_depth"] is None else round(snow_inches(now["snow_depth"]), 1),
        "soil_temperature": None if now["soil_temperature_0cm"] is None else round(degrees_f(now["soil_temperature_0cm"])),
        "soil_moisture": None if moisture is None else round(moisture * 100),
    }


KP_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json"


async def fetch_kp() -> list:
    return await get_json(KP_URL)


OVATION_URL = "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json"


async def fetch_ovation(lat: float, lon: float) -> dict:
    """NOAA's aurora model: chance of seeing aurora, on a 1 degree grid."""
    data = await get_json(OVATION_URL)
    east = round(lon) % 360
    row_lat = round(lat)
    # Keep only the cells at and just north of the station
    near = {
        (cell[1]): cell[2]
        for cell in data["coordinates"]
        if cell[0] == east and row_lat <= cell[1] <= row_lat + 3
    }
    return {
        "chance": near.get(row_lat),
        "chance_north": max(near.values()) if near else None,
        "forecast_for": data.get("Forecast Time"),
    }


def shape_nights(kp: list, ground: dict, now: datetime, zone) -> list:
    """Per night (6 PM to 6 AM local): the highest forecast Kp and how cloudy it is."""
    local_now = now.astimezone(zone).replace(tzinfo=None)
    kp_local = [
        (
            datetime.fromisoformat(r["time_tag"]).replace(tzinfo=timezone.utc).astimezone(zone).replace(tzinfo=None),
            float(r["kp"]),
        )
        for r in kp
        if r.get("kp") is not None
    ]
    clouds = [
        (datetime.fromisoformat(h["time"]), h["cloud_cover"])
        for h in ground["hourly"]
        if h.get("cloud_cover") is not None
    ]
    nights = []
    for offset in range(-1, 4):
        start = (local_now + timedelta(days=offset)).replace(hour=18, minute=0, second=0, microsecond=0)
        end = start + timedelta(hours=12)
        if end <= local_now or len(nights) == 3:
            continue
        begin = max(start, local_now)
        # Each Kp value covers the 3 hours that start at its time
        values = [k for t, k in kp_local if begin - timedelta(hours=3) < t < end]
        sky = [c for t, c in clouds if begin <= t < end]
        if not values:
            continue
        nights.append(
            {
                "date": start.date().isoformat(),
                "max_kp": max(values),
                "cloud_cover": round(sum(sky) / len(sky)) if sky else None,
            }
        )
    return nights


def shape_kp(kp: list, now: datetime) -> dict:
    """Planetary Kp now and the highest forecast in the next 24 hours (UTC times)."""
    stamp = now.replace(tzinfo=None)
    rows_ = [
        (datetime.fromisoformat(r["time_tag"]), float(r["kp"]))
        for r in kp
        if r.get("kp") is not None
    ]
    # Each value covers the 3 hours that start at its time
    current = [kp_ for t, kp_ in rows_ if t <= stamp < t + timedelta(hours=3)]
    ahead = [(t, kp_) for t, kp_ in rows_ if stamp <= t < stamp + timedelta(hours=24)]
    peak = max(ahead, key=lambda r: r[1], default=None)
    return {
        "now": current[0] if current else None,
        "max_24h": peak[1] if peak else None,
        "max_at": peak[0].replace(tzinfo=timezone.utc).isoformat() if peak else None,
    }


def next_hours(forecast: dict, local_now: datetime, count: int = 24) -> list:
    start = local_now.strftime("%Y-%m-%dT%H:00")
    return [h for h in forecast["hourly"] if h["time"] >= start][:count]


def clock(stamp: str, local_now: datetime) -> str:
    """'4 PM', or '4 AM tomorrow', for a local forecast time."""
    when = datetime.fromisoformat(stamp)
    text = f"{when.hour % 12 or 12} {'AM' if when.hour < 12 else 'PM'}"
    return text if when.date() == local_now.date() else f"{text} tomorrow"


def day_name(date: str, local_now: datetime) -> str:
    """'tomorrow', or the weekday, for a forecast date."""
    when = datetime.fromisoformat(date).date()
    if when == local_now.date() + timedelta(days=1):
        return "tomorrow"
    return when.strftime("%A")


def value(item: dict, key: str, missing=0):
    return missing if item.get(key) is None else item[key]


def next_day_notes(days: list, local_now: datetime, said: set) -> list:
    """
    (rank, icon, text) for notable weather on the days after today. `said` holds
    the icons already used by the next 24 hours, which cover most of tomorrow.
    """
    notes = []
    later = [d for d in days if d["time"] > local_now.date().isoformat()]
    tomorrow = (local_now.date() + timedelta(days=1)).isoformat()

    # Back to back wet days are one storm, so report them together
    wet = []
    for d in later:
        if value(d, "precipitation_sum") >= 0.5:
            wet.append(d)
        elif wet:
            break
    repeated = len(wet) == 1 and wet[0]["time"] == tomorrow and "cloud-rain" in said
    if wet and not repeated:
        when = day_name(wet[0]["time"], local_now)
        if len(wet) > 1:
            joiner = "and" if len(wet) == 2 else "to"
            when += f" {joiner} {day_name(wet[-1]['time'], local_now)}"
        total = sum(d["precipitation_sum"] for d in wet)
        notes.append((3, "cloud-rain", f"Heavy rain {when}: {total:.1f} in expected"))

    windy = next(
        (
            d
            for d in later
            if value(d, "wind_gusts_10m_max") >= 35
            and not (d["time"] == tomorrow and "wind" in said)
        ),
        None,
    )
    if windy:
        notes.append(
            (
                6,
                "wind",
                f"Windy {day_name(windy['time'], local_now)}, "
                f"gusts to {windy['wind_gusts_10m_max']:.0f} mph",
            )
        )

    snowy = next((d for d in later if condition(d.get("weather_code"))[1] == "snow"), None)
    if snowy:
        notes.append((6, "cloud-snow", f"Snow possible {day_name(snowy['time'], local_now)}"))

    # Tomorrow's low is already covered by the next 24 hours
    cold = next((d for d in later[1:] if value(d, "temperature_2m_min", 999) <= 32), None)
    if cold:
        notes.append(
            (
                7,
                "snowflake",
                f"Freezing {day_name(cold['time'], local_now)}, "
                f"low {cold['temperature_2m_min']:.0f}°",
            )
        )
    return notes


def callouts(forecast: dict, local_now: datetime, limit: int = 3) -> list:
    """What's coming, most important first. The first one is the headline."""
    hours = next_hours(forecast, local_now)
    if not hours:
        return []

    def first(test):
        return next((h for h in hours if test(h)), None)

    notes = []

    storm = first(lambda h: h["weather_code"] in (95, 96, 99))
    if storm:
        notes.append((0, "storm", f"Thunderstorms possible around {clock(storm['time'], local_now)}"))

    # One line always says whether it is, or soon will be, raining
    total = sum(value(h, "precipitation") for h in hours)
    amount = f", {total:.1f} in over 24 hours" if total >= 0.25 else ""
    start = first(
        lambda h: value(h, "precipitation") >= 0.01
        and value(h, "precipitation_probability") >= 50
    )
    if (forecast["current"].get("precipitation") or 0) > 0:
        dry = first(lambda h: value(h, "precipitation_probability", 100) < 30)
        text = (
            f"Rain easing around {clock(dry['time'], local_now)}"
            if dry
            else "Rain continuing for the next 24 hours"
        )
        rain = (2, "umbrella", text + amount)
    elif start:
        rain = (2, "umbrella", f"Rain likely from {clock(start['time'], local_now)}{amount}")
    elif total >= 0.05:
        # No hour is likely to be wet, but the amounts add up to something
        rain = (8, "umbrella", f"Light rain possible, {total:.1f} in over 24 hours")
    else:
        rain = (9, "umbrella", "Dry for the next 24 hours")
    notes.append(rain)

    heavy = first(lambda h: value(h, "precipitation") >= 0.15)
    if heavy:
        notes.append((1, "cloud-rain", f"Heavy rain around {clock(heavy['time'], local_now)}"))

    gusty = max(hours, key=lambda h: value(h, "wind_gusts_10m"))
    if value(gusty, "wind_gusts_10m") >= 30:
        notes.append(
            (
                4,
                "wind",
                f"Gusts to {gusty['wind_gusts_10m']:.0f} mph "
                f"around {clock(gusty['time'], local_now)}",
            )
        )

    coldest = min(hours, key=lambda h: value(h, "temperature_2m", 999))
    low = value(coldest, "temperature_2m", 999)
    if low <= 36:
        word = "Freezing" if low <= 32 else "Frost possible"
        notes.append(
            (5, "snowflake", f"{word}, {low:.0f}° around {clock(coldest['time'], local_now)}")
        )

    said = {icon for _, icon, _ in notes}
    notes += next_day_notes(forecast["daily"], local_now, said)

    ordered = sorted(notes, key=lambda n: n[0])
    chosen = ordered[:limit]
    if rain not in chosen:
        chosen[-1] = rain
    return [{"icon": icon, "text": text} for _, icon, text in chosen]


def shape_forecast(forecast: dict, local_now: datetime) -> dict:
    current = forecast["current"]
    description, kind = condition(current.get("weather_code"))
    today = local_now.date().isoformat()
    days = [d for d in forecast["daily"] if d["time"] >= today]
    first_day = days[0] if days else {}
    # When today's sun is strongest, from the hourly model values
    sun_hours = [h for h in forecast["hourly"] if h["time"].startswith(today) and h.get("uv_index") is not None]
    uv_peak = max(sun_hours, key=lambda h: h["uv_index"], default=None)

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
            "uv_now": current.get("uv_index"),
            "uv_peak_time": uv_peak["time"] if uv_peak and uv_peak["uv_index"] > 0 else None,
            "uv_hours": [
                {"time": h["time"], "uv": h["uv_index"]}
                for h in sun_hours
            ],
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


# ---- Tides ----------------------------------------------------------------


async def fetch_tide_station(lat: float, lon: float, wanted: str = None) -> dict:
    data = await get_json(tide_service.STATIONS_URL)
    # An empty result means there is no station nearby, which is worth caching
    return tide_service.pick_station(data["stations"], lat, lon, wanted) or {}


async def tides_for(lat: float, lon: float) -> Optional[dict]:
    """Predictions for the nearest station, or the one named by TIDE_STATION."""
    wanted = os.environ.get("TIDE_STATION")
    if wanted is not None:
        wanted = wanted.strip()
        if not wanted.isalnum():
            return None

    here = (round(lat, 4), round(lon, 4))
    station = await cached(
        ("tide station", here, wanted), 7 * 86400, 30 * 86400,
        lambda: fetch_tide_station(lat, lon, wanted),
    )
    if not station:
        return None

    async def fetch():
        params = tide_service.prediction_params(station["id"], datetime.now(timezone.utc))
        data = await get_json(tide_service.DATA_URL, params)
        if "predictions" not in data:
            raise ValueError("No tide predictions")
        return data

    data = await cached(("tides", station["id"]), 3 * 3600, 36 * 3600, fetch)
    return {"name": station["name"], "data": data} if data else None


# ---- Air ------------------------------------------------------------------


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


# ---- Everything together --------------------------------------------------


async def build_outlook(lat: float, lon: float, zone: ZoneInfo) -> dict:
    here = (round(lat, 4), round(lon, 4))
    gauge = os.environ.get("RIVER_GAUGE", DEFAULT_RIVER_GAUGE).strip()

    async def nothing():
        return None

    # (name, seconds to reuse, seconds an old copy stays good enough, fetch)
    forecast, alerts, air, radar, river, tides, ground, kp, ovation = await asyncio.gather(
        cached(("forecast", here), 900, 3 * 3600, lambda: fetch_forecast(lat, lon, zone.key)),
        cached(("alerts", here), 180, 900, lambda: fetch_alerts(lat, lon)),
        cached(("air", here), 1800, 6 * 3600, lambda: fetch_air(lat, lon, zone.key)),
        cached(("radar", here), 86400, 30 * 86400, lambda: fetch_radar_station(lat, lon)),
        cached(("river", gauge), 900, 6 * 3600, lambda: fetch_river(gauge))
        if gauge.isalnum()
        else nothing(),
        tides_for(lat, lon),
        cached(("ground", here), 900, 3 * 3600, lambda: fetch_ground(lat, lon, zone.key)),
        cached(("kp",), 1800, 6 * 3600, fetch_kp),
        cached(("ovation", here), 900, 3 * 3600, lambda: fetch_ovation(lat, lon)),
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
        "ground": safely("ground", lambda: shape_ground(ground, now.astimezone(zone).replace(tzinfo=None))) if ground else None,
        "aurora": safely("aurora", lambda: {
            **shape_kp(kp, now),
            "chance": ovation.get("chance") if ovation else None,
            "chance_north": ovation.get("chance_north") if ovation else None,
            "nights": shape_nights(kp, ground, now, zone) if ground else [],
        }) if kp else None,
        "sun": safely("sun", lambda: sun(now, lat, lon, zone)),
        "moon": safely("moon", lambda: moon(now, lat, lon)),
        "radar": RADAR_URL.format(radar) if radar else None,
        "river": safely("river", lambda: shape_river(river, now)) if river else None,
        "tides": safely(
            "tide", lambda: tide_service.shape_tides(tides["name"], tides["data"], now)
        )
        if tides
        else None,
    }
