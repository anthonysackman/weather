"""High and low tide predictions from NOAA."""

import math
from datetime import datetime, timedelta, timezone
from typing import Optional

STATIONS_URL = (
    "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json"
    "?type=tidepredictions"
)
DATA_URL = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
# Farther than this from any tide station counts as inland
MAX_DISTANCE_KM = 60


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    a, b, c, d = (math.radians(v) for v in (lat1, lon1, lat2, lon2))
    half = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 12742 * math.asin(math.sqrt(half))


def pick_station(stations: list, lat: float, lon: float, wanted: str = None) -> Optional[dict]:
    """The station with ID `wanted`, or else the closest one within range."""
    if wanted:
        found = next((s for s in stations if s["id"] == wanted), None)
    else:
        found = min(
            stations,
            key=lambda s: distance_km(lat, lon, s["lat"], s["lng"]),
            default=None,
        )
        if found and distance_km(lat, lon, found["lat"], found["lng"]) > MAX_DISTANCE_KM:
            found = None
    return {"id": found["id"], "name": found["name"]} if found else None


def prediction_params(station_id: str, now: datetime) -> dict:
    # Only the station is sent. The list is searched here, not by NOAA.
    return {
        "product": "predictions",
        "station": station_id,
        "begin_date": (now - timedelta(days=1)).strftime("%Y%m%d"),
        "range": 216,
        "datum": "MLLW",
        "time_zone": "gmt",
        "units": "english",
        "interval": "hilo",
        "format": "json",
        "application": "weather-station-dashboard",
    }


def shape_tides(name: str, data: dict, now: datetime) -> Optional[dict]:
    """The last high or low before `now`, and every one in the week after."""
    events = []
    for p in data.get("predictions", []):
        when = datetime.strptime(p["t"], "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
        events.append(
            {
                "time": when,
                "height": round(float(p["v"]), 1),
                "type": "high" if p["type"] == "H" else "low",
            }
        )
    past = [e for e in events if e["time"] <= now]
    ahead = [e for e in events if now < e["time"] <= now + timedelta(days=7)]
    if not past or not ahead:
        return None
    return {
        "name": name,
        "unit": "ft",
        "events": [
            {**e, "time": e["time"].isoformat(timespec="minutes")}
            for e in past[-1:] + ahead
        ],
    }
