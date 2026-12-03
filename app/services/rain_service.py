"""Daily rainfall totals from the gauge, with Open-Meteo filling the gaps."""

import logging
import time
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx

logger = logging.getLogger(__name__)

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
MM_PER_INCH = 25.4

# A past day needs uploads in at least this many hours to count as fully measured
FULL_DAY_HOURS = 20
# The gauge is shown as online if it uploaded this recently
ONLINE_WINDOW = timedelta(minutes=15)

CACHE_SECONDS = 3600
RETRY_SECONDS = 60
_history_cache: Dict[tuple, dict] = {}


async def get_model_history(
    lat: float, lon: float, tz_name: str, start: date, end: date
) -> Optional[Dict[date, float]]:
    """Daily modelled rain in inches from Open-Meteo, cached. None if unavailable."""
    key = (lat, lon, tz_name)
    cached = _history_cache.get(key)
    now = time.monotonic()
    if cached and cached["range"] == (start, end) and now < cached["expires"]:
        return cached["data"]

    params = {
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "daily": "rain_sum",
        "precipitation_unit": "inch",
        "timezone": tz_name,
    }
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.get(ARCHIVE_URL, params=params)
            response.raise_for_status()
            daily = response.json()["daily"]
        data = {
            date.fromisoformat(day): value
            for day, value in zip(daily["time"], daily["rain_sum"])
            if value is not None
        }
        expires = now + CACHE_SECONDS
    except Exception as e:
        logger.error(f"Open-Meteo history request failed: {e}")
        data = cached["data"] if cached else None  # Fall back to older data
        expires = now + RETRY_SECONDS

    _history_cache[key] = {"range": (start, end), "expires": expires, "data": data}
    return data


def get_zone(tz_name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name)
    except Exception:
        logger.warning(f"Unknown timezone {tz_name!r}, using UTC")
        return ZoneInfo("UTC")


def parse_utc(value: str) -> datetime:
    return datetime.fromisoformat(value).replace(tzinfo=timezone.utc)


def same_day_last_year(day: date) -> date:
    try:
        return day.replace(year=day.year - 1)
    except ValueError:  # 29 February
        return day.replace(year=day.year - 1, day=28)


def date_range(start: date, end: date) -> List[date]:
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]


class RainReport:
    """Combines gauge readings and model history into one value per day."""

    def __init__(
        self,
        readings: List[tuple],
        model: Optional[Dict[date, float]],
        zone: ZoneInfo,
        now: datetime,
    ):
        self.now = now
        self.zone = zone
        self.today = now.astimezone(zone).date()
        self.model = model or {}
        self.history_available = model is not None
        self.gauge: Dict[date, float] = {}
        self.hours: Dict[date, set] = {}
        self.last_24h = 0.0
        self.last_reading_at: Optional[datetime] = None

        previous: Optional[datetime] = None
        for received_at, new_tips, mm_per_tip in readings:
            when = parse_utc(received_at)
            local = when.astimezone(zone)
            day = local.date()
            inches = new_tips * mm_per_tip / MM_PER_INCH

            # After an outage covering whole days, the catch-up tips belong to
            # days the model already fills, so counting them would double up.
            if previous and (day - previous.astimezone(zone).date()).days > 1:
                inches = 0.0

            self.gauge[day] = self.gauge.get(day, 0.0) + inches
            self.hours.setdefault(day, set()).add(local.hour)

            recent = when >= now - timedelta(hours=24)
            gap_ok = previous is None or when - previous <= timedelta(hours=24)
            if recent and gap_ok:
                self.last_24h += inches

            previous = when
        self.last_reading_at = previous

    @property
    def online(self) -> bool:
        return bool(
            self.last_reading_at and self.now - self.last_reading_at <= ONLINE_WINDOW
        )

    def day(self, day: date) -> tuple:
        """(inches, source) where source is 'gauge', 'estimate' or None."""
        measured = self.gauge.get(day)
        modelled = self.model.get(day) if day < self.today else None
        full = len(self.hours.get(day, ())) >= FULL_DAY_HOURS

        if measured is not None and (day == self.today or full):
            return measured, "gauge"
        # A partly measured day is a lower bound, so keep the larger value
        if modelled is not None and (measured is None or modelled >= measured):
            return modelled, "estimate"
        if measured is not None:
            return measured, "gauge"
        return None, None

    def total(self, start: date, end: date) -> Optional[float]:
        values = [self.day(d)[0] for d in date_range(start, end)]
        values = [v for v in values if v is not None]
        return round(sum(values), 3) if values else None

    def summary(self) -> dict:
        today = self.today
        week = today - timedelta(days=6)
        month = today.replace(day=1)
        year = today.replace(month=1, day=1)
        last = same_day_last_year

        year_days = [self.day(d)[1] for d in date_range(year, today)]
        return {
            "units": "in",
            # How much of the year's total is the gauge, the rest being model estimates
            "year_gauge_days": year_days.count("gauge"),
            "year_days": len(year_days),
            "gauge": {
                "online": self.online,
                "last_reading_at": self.last_reading_at.isoformat()
                if self.last_reading_at
                else None,
            },
            "history_available": self.history_available,
            "today": self.total(today, today),
            "last_24h": round(self.last_24h, 3),
            "last_7_days": self.total(week, today),
            "month": self.total(month, today),
            "year": self.total(year, today),
            "last_year": {
                "same_day": self.total(last(today), last(today)),
                "last_7_days": self.total(last(week), last(today)),
                "month": self.total(last(month), last(today)),
                "year": self.total(last(year), last(today)),
            },
        }

    def history(self) -> dict:
        today = self.today

        daily = []
        for d in date_range(today - timedelta(days=29), today):
            inches, source = self.day(d)
            daily.append(
                {
                    "date": d.isoformat(),
                    "inches": None if inches is None else round(inches, 3),
                    "source": source,
                    # What the gauge caught on a day where the estimate counts
                    "partial": round(self.gauge[d], 3)
                    if source != "gauge" and d in self.gauge
                    else None,
                    "last_year": self.total(
                        same_day_last_year(d), same_day_last_year(d)
                    ),
                }
            )

        monthly = []
        for month in range(1, 13):
            sums = {"gauge": 0.0, "estimate": 0.0}
            if month <= today.month:
                start = date(today.year, month, 1)
                end = min(self._month_end(today.year, month), today)
                for d in date_range(start, end):
                    inches, source = self.day(d)
                    if source:
                        sums[source] += inches
            monthly.append(
                {
                    "month": month,
                    "gauge": round(sums["gauge"], 3),
                    "estimate": round(sums["estimate"], 3),
                    "last_year": self.total(
                        date(today.year - 1, month, 1),
                        self._month_end(today.year - 1, month),
                    ),
                }
            )

        # Running totals for every day of this year, beside the same date last year
        cumulative = []
        this_total = 0.0
        last_total = 0.0
        next_last_day = date(today.year - 1, 1, 1)
        for d in date_range(date(today.year, 1, 1), date(today.year, 12, 31)):
            target = same_day_last_year(d)
            while next_last_day <= target:
                last_total += self.day(next_last_day)[0] or 0.0
                next_last_day += timedelta(days=1)
            if d <= today:
                this_total += self.day(d)[0] or 0.0
            cumulative.append(
                {
                    "date": d.isoformat(),
                    "this_year": round(this_total, 3) if d <= today else None,
                    "last_year": round(last_total, 3),
                }
            )

        return {
            "units": "in",
            "history_available": self.history_available,
            "daily": daily,
            "monthly": monthly,
            "cumulative": cumulative,
        }

    @staticmethod
    def _month_end(year: int, month: int) -> date:
        following = date(year + month // 12, month % 12 + 1, 1)
        return following - timedelta(days=1)
