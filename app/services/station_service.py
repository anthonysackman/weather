"""Station sensor history beside Open-Meteo estimates and the year before."""

import logging
import math
import time
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx

from app.services.rain_service import (
    ARCHIVE_URL,
    CACHE_SECONDS,
    FULL_DAY_HOURS,
    MM_PER_INCH,
    ONLINE_WINDOW,
    RETRY_SECONDS,
    RainReport,
    date_range,
    parse_utc,
    same_day_last_year,
)

logger = logging.getLogger(__name__)

INHG_PER_HPA = 0.0295300
METRICS = ("temperature", "humidity", "pressure")
# range name: (number of points, hourly or daily)
RANGES = {"24h": (24, True), "7d": (168, True), "30d": (30, False), "1y": (365, False)}
# Short ranges use the individual readings: name: (minutes shown, minutes per point)
SHORT_RANGES = {"1h": (60, 5), "3h": (180, 5), "6h": (360, 10), "12h": (720, 15)}
# Enough history to put a year of data beside the year before it
HISTORY_DAYS = 365 * 2 + 3

_cache: Dict[tuple, dict] = {}


def fahrenheit(celsius: Optional[float]) -> Optional[float]:
    return None if celsius is None else celsius * 9 / 5 + 32


def inches_of_mercury(hpa: Optional[float]) -> Optional[float]:
    return None if hpa is None else hpa * INHG_PER_HPA


def rounded(value: Optional[float], places: int = 2) -> Optional[float]:
    return None if value is None else round(value, places)


def mean(values: list) -> Optional[float]:
    values = [v for v in values if v is not None]
    return sum(values) / len(values) if values else None


def hour_key(when: datetime) -> str:
    return when.strftime("%Y-%m-%dT%H")


async def get_model_hours(
    lat: float, lon: float, today: date
) -> Optional[Dict[str, dict]]:
    """Hourly Open-Meteo values keyed by UTC hour, cached. None if unavailable."""
    key = (lat, lon)
    cached = _cache.get(key)
    now = time.monotonic()
    if cached and cached["today"] == today and now < cached["expires"]:
        return cached["data"]

    end = datetime.now(timezone.utc).date()
    start = today - timedelta(days=HISTORY_DAYS)

    async def fetch_span(client, first: date, last: date) -> dict:
        response = await client.get(
            ARCHIVE_URL,
            params={
                "latitude": f"{lat:.4f}",
                "longitude": f"{lon:.4f}",
                "start_date": first.isoformat(),
                "end_date": last.isoformat(),
                "hourly": "temperature_2m,relative_humidity_2m,surface_pressure,rain",
                "temperature_unit": "fahrenheit",
                "precipitation_unit": "inch",
                # Hours are requested in UTC, so ask through today's UTC date
                "timezone": "GMT",
            },
        )
        response.raise_for_status()
        hourly = response.json()["hourly"]
        return {
            stamp[:13]: {
                "temperature": temperature,
                "humidity": humidity,
                "pressure": inches_of_mercury(pressure),
                "rain": rain,
            }
            for stamp, temperature, humidity, pressure, rain in zip(
                hourly["time"],
                hourly["temperature_2m"],
                hourly["relative_humidity_2m"],
                hourly["surface_pressure"],
                hourly["rain"],
            )
        }

    # One two-year request is heavy enough that Open-Meteo sometimes answers
    # 502, so ask in pieces, newest first, and keep whatever arrives.
    spans = []
    last = end
    while last >= start:
        first = max(start, last - timedelta(days=89))
        spans.append((first, last))
        last = first - timedelta(days=1)

    data: Dict[str, dict] = dict(cached["data"]) if cached and cached["data"] else {}
    failed = 0
    async with httpx.AsyncClient(timeout=30) as client:
        for first, last in spans:
            for attempt in range(2):
                try:
                    data.update(await fetch_span(client, first, last))
                    break
                except Exception as e:
                    if attempt:
                        failed += 1
                        logger.error(f"Open-Meteo hourly request {first}..{last} failed: {e}")
    data = data or None
    # Retry soon if any piece is missing; otherwise settle into the normal cache
    expires = now + (max(RETRY_SECONDS, 300) if failed else CACHE_SECONDS)

    _cache[key] = {"today": today, "expires": expires, "data": data}
    return data


def dew_point(temperature_c: Optional[float], humidity: Optional[float]):
    """Dew point in Fahrenheit (Magnus formula)."""
    if temperature_c is None or not humidity:
        return None
    gamma = math.log(humidity / 100) + 17.62 * temperature_c / (243.12 + temperature_c)
    return fahrenheit(243.12 * gamma / (17.62 - gamma))


def rain_last_hour(readings: List[tuple], now: datetime) -> float:
    """
    Inches in the past hour from individual rows. Tips that arrive after a gap
    are left out because there is no telling when they fell.
    """
    total = 0.0
    previous = None
    for received_at, new_tips, mm_per_tip in readings:
        when = parse_utc(received_at)
        recent = now - timedelta(hours=1) <= when <= now
        if recent and previous and when - previous <= ONLINE_WINDOW:
            total += new_tips * mm_per_tip / MM_PER_INCH
        previous = when
    return total


# The temperature rate looks back this far, and needs at least this much
RATE_WINDOW = timedelta(hours=3)
RATE_MINIMUM = timedelta(hours=1)
# The model is compared with the station over this many hours, if it has enough
BIAS_HOURS = 24
BIAS_MINIMUM = 6


def temperature_rate(rows: List[dict], now: datetime) -> Optional[float]:
    """
    Degrees F per hour over up to the last three hours of unbroken readings.
    `rows` are individual sensor readings, oldest first. None when the station
    is quiet or has not been reporting for an hour since its last gap.
    """
    run = []
    for row in reversed(rows):
        if row.get("temperature_c") is None:
            continue
        when = parse_utc(row["received_at"])
        later = run[-1][0] if run else now
        if later - when > ONLINE_WINDOW or (run and run[0][0] - when > RATE_WINDOW):
            break
        run.append((when, fahrenheit(row["temperature_c"])))
    if not run:
        return None
    (end, last), (start, first) = run[0], run[-1]
    if end - start < RATE_MINIMUM:
        return None
    return rounded((last - first) / ((end - start).total_seconds() / 3600), 1)


def pressure_trend(change: Optional[float]) -> Optional[str]:
    """Describe a three hour pressure change in inHg."""
    if change is None:
        return None
    if abs(change) < 0.02:
        return "steady"
    direction = "rising" if change > 0 else "falling"
    return f"{direction} fast" if abs(change) >= 0.06 else direction


def current_values(reading: Optional[dict]) -> dict:
    """A stored or live sensor reading in display units."""
    reading = reading or {}
    at = parse_utc(reading["received_at"]) if reading else None
    return {
        "temperature": rounded(fahrenheit(reading.get("temperature_c")), 1),
        "humidity": rounded(reading.get("humidity"), 0),
        "pressure": rounded(inches_of_mercury(reading.get("pressure_hpa"))),
        "at": at.isoformat() if at else None,
    }


class StationReport:
    def __init__(
        self,
        sensor_hours: List[dict],
        model: Optional[Dict[str, dict]],
        rain_readings: List[tuple],
        rain: RainReport,
        zone: ZoneInfo,
        now: datetime,
    ):
        self.now = now
        self.zone = zone
        self.today = now.astimezone(zone).date()
        self.history_available = model is not None
        self.rain = rain
        current_hour = hour_key(now)

        # The model includes forecast hours, which are not history
        self.model = {k: v for k, v in (model or {}).items() if k <= current_hour}

        self.station = {
            row["hour"]: {
                "temperature": fahrenheit(row["temperature_c"]),
                "humidity": row["humidity"],
                "pressure": inches_of_mercury(row["pressure_hpa"]),
                "low": fahrenheit(row["low_c"]),
                "high": fahrenheit(row["high_c"]),
            }
            for row in sensor_hours
        }

        self.gauge_hours: Dict[str, float] = {}
        previous = None
        for received_at, new_tips, mm_per_tip in rain_readings:
            when = parse_utc(received_at)
            inches = new_tips * mm_per_tip / MM_PER_INCH
            # Catch-up tips after a long outage don't belong to this hour
            if previous and when - previous > timedelta(hours=24):
                inches = 0.0
            key = hour_key(when)
            self.gauge_hours[key] = self.gauge_hours.get(key, 0.0) + inches
            previous = when

        self.station_days = self._by_local_day(self.station)
        self.model_days = self._by_local_day(self.model)

    def _by_local_day(self, hours: Dict[str, dict]) -> Dict[date, list]:
        days: Dict[date, list] = {}
        for key, values in hours.items():
            when = parse_utc(key + ":00")
            days.setdefault(when.astimezone(self.zone).date(), []).append(values)
        return days

    def _station_day(self, day: date, metric: str) -> Optional[float]:
        """Daily average, only for days the station covered (or today so far)."""
        values = [h[metric] for h in self.station_days.get(day, [])]
        values = [v for v in values if v is not None]
        if day != self.today and len(values) < FULL_DAY_HOURS:
            return None
        return mean(values)

    def _model_day(self, day: date, metric: str) -> Optional[float]:
        return mean([h[metric] for h in self.model_days.get(day, [])])

    def current(self, latest: Optional[dict]) -> dict:
        values = current_values(latest)
        at = parse_utc(latest["received_at"]) if latest else None
        today = self.station_days.get(self.today, [])
        lows = [h["low"] for h in today if h["low"] is not None]
        highs = [h["high"] for h in today if h["high"] is not None]
        estimate = self.model.get(max(self.model)) if self.model else None

        return {
            "units": {"temperature": "F", "humidity": "%", "pressure": "inHg", "rain": "in"},
            "gauge_online": self.rain.online,
            "history_available": self.history_available,
            "current": {
                **values,
                "online": bool(at and self.now - at <= ONLINE_WINDOW),
            },
            "estimate": {
                metric: rounded(estimate.get(metric) if estimate else None)
                for metric in METRICS
            },
            "today": {
                "high": rounded(max(highs), 1) if highs else None,
                "low": rounded(min(lows), 1) if lows else None,
                "rain": self.rain.total(self.today, self.today),
            },
        }

    def model_bias(self) -> Optional[dict]:
        """How far the model has run above the station over the last day."""
        differences = []
        for offset in range(BIAS_HOURS):
            key = hour_key(self.now - timedelta(hours=offset))
            measured = self.station.get(key, {}).get("temperature")
            modelled = self.model.get(key, {}).get("temperature")
            if measured is not None and modelled is not None:
                differences.append(modelled - measured)
        if len(differences) < BIAS_MINIMUM:
            return None
        return {"degrees": rounded(mean(differences), 1), "hours": len(differences)}

    def insights(
        self,
        latest: Optional[dict],
        recent_rain: List[tuple],
        recent_sensor: Optional[List[dict]] = None,
    ) -> dict:
        """What the station's own readings say."""
        latest = latest or {}
        pressure = inches_of_mercury(latest.get("pressure_hpa"))
        earlier = self.station.get(hour_key(self.now - timedelta(hours=3)), {})
        change = None
        # Only meaningful when the latest reading is current
        if pressure is not None and earlier.get("pressure") is not None:
            if self.now - parse_utc(latest["received_at"]) <= ONLINE_WINDOW:
                change = pressure - earlier["pressure"]

        rain = self.rain.summary()
        year, before = rain["year"], rain["last_year"]["year"]
        return {
            "pressure_change_3h": rounded(change),
            "pressure_trend": pressure_trend(change),
            "temperature_rate": temperature_rate(recent_sensor or [], self.now),
            "model_bias": self.model_bias(),
            "dew_point": rounded(
                dew_point(latest.get("temperature_c"), latest.get("humidity")), 0
            ),
            "rain_last_hour": rounded(rain_last_hour(recent_rain, self.now), 3),
            "rain_year": year,
            "rain_year_gauge_days": rain["year_gauge_days"],
            "rain_year_days": rain["year_days"],
            "rain_year_difference": None
            if year is None or before is None
            else rounded(year - before),
        }

    def history(self, name: str) -> dict:
        count, hourly = RANGES[name]
        points = self._hourly(count) if hourly else self._daily(count)
        return {
            "range": name,
            "resolution": "hour" if hourly else "day",
            "history_available": self.history_available,
            "points": points,
        }

    def recent(self, name: str, sensor_rows: List[dict], rain_rows: List[tuple]) -> dict:
        """
        A short range from individual readings. Each point is one time bucket;
        a bucket with no reading stays empty so outages show as gaps.
        """
        minutes, step = SHORT_RANGES[name]
        step_seconds = step * 60
        end = int(self.now.timestamp()) // step_seconds * step_seconds
        count = minutes // step
        start = end - (count - 1) * step_seconds

        def bucket(when: datetime) -> Optional[int]:
            index = (int(when.timestamp()) - start) // step_seconds
            return index if 0 <= index < count else None

        sums = [{m: [] for m in METRICS} for _ in range(count)]
        for row in sensor_rows:
            index = bucket(parse_utc(row["received_at"]))
            if index is None:
                continue
            sums[index]["temperature"].append(fahrenheit(row["temperature_c"]))
            sums[index]["humidity"].append(row["humidity"])
            sums[index]["pressure"].append(inches_of_mercury(row["pressure_hpa"]))

        rain = [0.0] * count
        seen = [False] * count
        previous = None
        for received_at, new_tips, mm_per_tip in rain_rows:
            when = parse_utc(received_at)
            index = bucket(when)
            # Tips that arrive after a long gap can't be placed in time
            if index is not None and previous and when - previous <= ONLINE_WINDOW:
                rain[index] += new_tips * mm_per_tip / MM_PER_INCH
            if index is not None:
                seen[index] = True
            previous = when

        def blend(source: dict, when: datetime, metric: str) -> Optional[float]:
            """Hourly values are blended linearly to a time between hours."""
            floor = when.replace(minute=0, second=0, microsecond=0)
            a = source.get(hour_key(floor), {}).get(metric)
            b = source.get(hour_key(floor + timedelta(hours=1)), {}).get(metric)
            if a is None or b is None:
                return a if a is not None else b
            return a + (b - a) * (when - floor).total_seconds() / 3600

        def hourly_rain(source: dict, when: datetime) -> Optional[float]:
            """Hourly rain spread evenly over the buckets in that hour."""
            value = source.get(hour_key(when))
            return None if value is None else value * step / 60

        points = []
        for i in range(count):
            when = datetime.fromtimestamp(start + i * step_seconds, timezone.utc)
            before = datetime.combine(
                same_day_last_year(when.date()), when.timetz()
            )
            point = {"time": when.isoformat()}
            for metric in METRICS:
                last = blend(self.station, before, metric)
                if last is None:
                    last = blend(self.model, before, metric)
                point[metric] = {
                    "station": rounded(mean(sums[i][metric])),
                    "estimate": rounded(blend(self.model, when, metric)),
                    "last_year": rounded(last),
                }
            last_rain = hourly_rain(self.gauge_hours, before)
            if last_rain is None:
                last_rain = hourly_rain(
                    {k: v.get("rain") for k, v in self.model.items()}, before
                )
            point["rain"] = {
                "station": rounded(rain[i], 3) if seen[i] else None,
                "estimate": rounded(
                    hourly_rain(
                        {k: v.get("rain") for k, v in self.model.items()}, when
                    ),
                    3,
                ),
                "last_year": rounded(last_rain, 3),
            }
            points.append(point)
        return {
            "range": name,
            "resolution": "minutes",
            "step_minutes": step,
            "history_available": self.history_available,
            "points": points,
        }

    def _hourly(self, count: int) -> list:
        end = self.now.replace(minute=0, second=0, microsecond=0)
        points = []
        for offset in range(count - 1, -1, -1):
            when = end - timedelta(hours=offset)
            key = hour_key(when)
            before = datetime.combine(
                same_day_last_year(when.date()), when.timetz()
            )
            before_key = hour_key(before)
            point = {"time": when.isoformat()}
            for metric in METRICS:
                last = self.station.get(before_key, {}).get(metric)
                if last is None:
                    last = self.model.get(before_key, {}).get(metric)
                point[metric] = {
                    "station": rounded(self.station.get(key, {}).get(metric)),
                    "estimate": rounded(self.model.get(key, {}).get(metric)),
                    "last_year": rounded(last),
                }
            last_rain = self.gauge_hours.get(before_key)
            if last_rain is None:
                last_rain = self.model.get(before_key, {}).get("rain")
            point["rain"] = {
                "station": rounded(self.gauge_hours.get(key), 3),
                "estimate": rounded(self.model.get(key, {}).get("rain"), 3),
                "last_year": rounded(last_rain, 3),
            }
            points.append(point)
        return points

    def _daily(self, count: int) -> list:
        points = []
        for day in date_range(self.today - timedelta(days=count - 1), self.today):
            before = same_day_last_year(day)
            point = {"time": day.isoformat()}
            for metric in METRICS:
                last = self._station_day(before, metric)
                if last is None:
                    last = self._model_day(before, metric)
                point[metric] = {
                    "station": rounded(self._station_day(day, metric)),
                    "estimate": rounded(self._model_day(day, metric)),
                    "last_year": rounded(last),
                }
            # Both are shown, so a partly measured day keeps its gauge amount.
            # The daily archive stops at yesterday, so today's model is hourly.
            modelled = self.rain.model.get(day)
            if day == self.today:
                hourly = [h.get("rain") for h in self.model_days.get(day, [])]
                hourly = [v for v in hourly if v is not None]
                modelled = sum(hourly) if hourly else None
            point["rain"] = {
                "station": rounded(self.rain.gauge.get(day), 3),
                "estimate": rounded(modelled, 3),
                "last_year": self.rain.total(before, before),
            }
            points.append(point)
        return points


# The station sends about every minute (every 5 when it has to upload over Wi-Fi
# itself); a reading is saved at most every 50 seconds
EXPECTED_SECONDS = 60
LATE_SECONDS = 150  # 2.5 intervals: a couple of missed reports
OUTAGE_SECONDS = 360  # Longer than the 5 minute Wi-Fi fallback, so it is listed as an outage


def device_health(rows: List[dict], now: datetime, rain_log: Optional[List[tuple]] = None) -> dict:
    """
    How the station itself is doing, from when its readings arrived.
    `rows` are sensor readings from the last 7 days, oldest first.
    `rain_log` is the gauge's (received_at, new_tips, total_tips) uploads
    over the same days, so each reading can show the tips it carried.

    The state is "sensor_fault" when rain uploads keep arriving but
    temperature, humidity and pressure have stopped.
    """
    times = [parse_utc(r["received_at"]) for r in rows]
    heard = parse_utc(rain_log[-1][0]) if rain_log else None
    alive = heard is not None and now - heard <= ONLINE_WINDOW
    if not times:
        return {
            "state": "sensor_fault" if alive else "never",
            "expected_seconds": EXPECTED_SECONDS,
            "heard_at": heard.isoformat() if heard else None,
        }

    last = times[-1]
    sensor_age = (now - last).total_seconds()
    # How often the station reports counts every upload, rain-only ones too
    readings = dict(zip(times, rows))
    times = sorted(set(times) | {parse_utc(at) for at, _, _ in (rain_log or [])})
    age = (now - times[-1]).total_seconds()
    state = (
        "offline"
        if sensor_age > ONLINE_WINDOW.total_seconds()
        else "late"
        if sensor_age > LATE_SECONDS
        else "on_time"
    )
    # The gauge has checked in well after the last sensor reading
    if state == "offline" and alive and (heard - last).total_seconds() > OUTAGE_SECONDS:
        state = "sensor_fault"
    next_expected = times[-1] + timedelta(seconds=EXPECTED_SECONDS)

    def window(hours: int) -> dict:
        start = now - timedelta(hours=hours)
        # Readings can't have been expected before the first one existed
        span = (now - max(start, times[0])).total_seconds()
        expected = max(1, round(span / EXPECTED_SECONDS))
        received = sum(1 for t in times if t >= start)
        return {
            "received": received,
            "expected": expected,
            "percent": rounded(min(100.0, received / expected * 100), 1),
        }

    day_start = now - timedelta(hours=24)
    day = [t for t in times if t >= day_start]
    gaps = [(a, b) for a, b in zip(day, day[1:]) if (b - a).total_seconds() > OUTAGE_SECONDS]
    outages = [
        {"start": a.isoformat(), "end": b.isoformat(),
         "seconds": int((b - a).total_seconds()), "ongoing": False}
        for a, b in gaps
    ]
    if age > OUTAGE_SECONDS:
        outages.append({
            "start": times[-1].isoformat(), "end": None, "seconds": int(age), "ongoing": True,
        })
    outages.reverse()

    steps = [(b - a).total_seconds() for a, b in zip(day, day[1:])]
    hour = now.replace(minute=0, second=0, microsecond=0)
    counts = {hour_key(hour - timedelta(hours=i)): 0 for i in range(23, -1, -1)}
    for t in day:
        key = hour_key(t)
        if key in counts:
            counts[key] += 1

    # Tips carried by each reading: those uploaded after the previous reading
    # up to and including this one. Both are saved with the same timestamp.
    log = [(parse_utc(at), new, total) for at, new, total in (rain_log or [])]

    def tips_between(start: Optional[datetime], end: datetime) -> int:
        return sum(new for at, new, _ in log if (start is None or at > start) and at <= end)

    def counter_at(end: datetime) -> Optional[int]:
        seen = [total for at, _, total in log if at <= end]
        return seen[-1] if seen else None

    day_tips = sum(new for at, new, _ in log if at >= day_start)

    recent = []
    for i in range(len(times) - 1, max(len(times) - 13, -1), -1):
        row = readings.get(times[i], {})
        recent.append({
            "tips": tips_between(times[i - 1] if i else None, times[i]) if rain_log is not None else None,
            "counter": counter_at(times[i]),
            "at": times[i].isoformat(),
            "gap_seconds": int((times[i] - times[i - 1]).total_seconds()) if i else None,
            "temperature": rounded(fahrenheit(row.get("temperature_c")), 1),
            "humidity": rounded(row.get("humidity"), 0),
            "pressure": rounded(inches_of_mercury(row.get("pressure_hpa")), 2),
        })

    return {
        "state": state,
        "heard_at": heard.isoformat() if heard else None,
        "expected_seconds": EXPECTED_SECONDS,
        "late_after_seconds": LATE_SECONDS,
        "offline_after_seconds": int(ONLINE_WINDOW.total_seconds()),
        "last_at": last.isoformat(),
        "age_seconds": int(sensor_age),
        "next_expected_at": next_expected.isoformat(),
        "overdue_seconds": max(0, int((now - next_expected).total_seconds())),
        "first_at": times[0].isoformat(),
        "day": window(24),
        "week": window(24 * 7),
        "tips_24h": day_tips if rain_log is not None else None,
        "average_seconds": int(sorted(steps)[len(steps) // 2]) if steps else None,  # the typical gap, not skewed by outages
        "longest_gap_seconds": int(max(steps)) if steps else None,
        "outages": outages[:12],
        "hourly": [{"hour": k, "count": v} for k, v in counts.items()],
        "recent": recent,
    }
