"""Public weather station dashboard and its data."""

import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from sanic import Blueprint
from sanic.request import Request
from sanic.response import html, json

from app.api.rain import build_report
from app.database.db import db
from app.services.station_service import (
    HISTORY_DAYS,
    RANGES,
    StationReport,
    get_model_hours,
)

station_bp = Blueprint("station", url_prefix="")


async def build_station() -> tuple:
    """(report, latest sensor reading). The report is None before any upload."""
    device_id = await db.get_rain_device_id()
    rain = await build_report()
    if not device_id or not rain:
        return None, None
    device = await db.get_device(device_id)

    now = datetime.now(timezone.utc)
    model = None
    if device.lat is not None and device.lon is not None:
        model = await get_model_hours(device.lat, device.lon, rain.today)

    since = (now - timedelta(days=HISTORY_DAYS)).replace(tzinfo=None)
    report = StationReport(
        await db.get_sensor_hours(device_id, since.isoformat(timespec="seconds")),
        model,
        await db.get_rain_readings(device_id),
        rain,
        rain.zone,
        now,
    )
    latest: Optional[dict] = await db.get_latest_sensor_reading(device_id)
    return report, latest


# These routes are public. They must not include the device ID, name, address
# or coordinates.
@station_bp.get("/api/station")
async def station_current(request: Request):
    """Current conditions, small enough for a display."""
    report, latest = await build_station()
    if not report:
        return json({"success": True, "configured": False})
    return json({"success": True, "configured": True, **report.current(latest)})


@station_bp.get("/api/station/history")
async def station_history(request: Request):
    """Temperature, humidity, pressure and rain over a chosen range."""
    name = request.args.get("range", "24h")
    if name not in RANGES:
        return json(
            {"success": False, "error": f"range must be one of {', '.join(RANGES)}"},
            status=400,
        )
    report, _ = await build_station()
    if not report:
        return json({"success": True, "configured": False})
    return json({"success": True, "configured": True, **report.history(name)})


@station_bp.get("/station")
async def station_page(request: Request):
    """Serve the public dashboard."""
    template_path = os.path.join(
        os.path.dirname(os.path.dirname(__file__)), "templates", "station.html"
    )
    with open(template_path, "r", encoding="utf-8") as f:
        return html(f.read())
