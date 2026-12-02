"""Public weather station dashboard and its data."""

import asyncio
import json as jsonlib
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from sanic import Blueprint
from sanic.request import Request
from sanic.response import html, json

from app.api.rain import build_report
from app.database.db import db
from app.services import live
from app.services.outlook_service import build_outlook
from app.services.rain_service import get_zone
from app.services.station_service import (
    HISTORY_DAYS,
    RANGES,
    SHORT_RANGES,
    StationReport,
    device_health,
    get_model_hours,
)

station_bp = Blueprint("station", url_prefix="")

# A quiet connection gets a comment this often so proxies don't close it
KEEPALIVE_SECONDS = 25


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
    latest: Optional[dict] = live.get_latest_sensor(
        device_id
    ) or await db.get_latest_sensor_reading(device_id)
    return report, latest


# These routes are public. They must not include the device ID, name, address
# or coordinates.
@station_bp.get("/api/station")
async def station_current(request: Request):
    """Current conditions, small enough for a display."""
    report, latest = await build_station()
    if not report:
        return json({"success": True, "configured": False})

    # Two hours of rows is enough to know what fell in the last one
    device_id = await db.get_rain_device_id()
    since = (report.now - timedelta(hours=2)).replace(tzinfo=None)
    recent = await db.get_rain_since(device_id, since.isoformat(timespec="seconds"))

    # A little over the three hours the temperature rate looks back
    since = (report.now - timedelta(hours=3, minutes=15)).replace(tzinfo=None)
    sensors = await db.get_sensor_since(device_id, since.isoformat(timespec="seconds"))

    return json(
        {
            "success": True,
            "configured": True,
            **report.current(latest),
            "insights": report.insights(latest, recent, sensors),
        }
    )


@station_bp.get("/api/station/outlook")
async def station_outlook(request: Request):
    """Forecast, official alerts, air quality, river, radar and moon."""
    device_id = await db.get_rain_device_id()
    device = await db.get_device(device_id) if device_id else None
    if not device or device.lat is None or device.lon is None:
        return json({"success": True, "configured": False})
    outlook = await build_outlook(device.lat, device.lon, get_zone(device.timezone))
    return json({"success": True, "configured": True, **outlook})


@station_bp.get("/api/station/history")
async def station_history(request: Request):
    """Temperature, humidity, pressure and rain over a chosen range."""
    name = request.args.get("range", "24h")
    allowed = [*SHORT_RANGES, *RANGES]
    if name not in allowed:
        return json(
            {"success": False, "error": f"range must be one of {', '.join(allowed)}"},
            status=400,
        )
    report, _ = await build_station()
    if not report:
        return json({"success": True, "configured": False})
    if name in SHORT_RANGES:
        device_id = await db.get_rain_device_id()
        # One extra step so the first bucket is complete
        minutes, step = SHORT_RANGES[name]
        since = (report.now - timedelta(minutes=minutes + step)).replace(tzinfo=None)
        stamp = since.isoformat(timespec="seconds")
        return json(
            {
                "success": True,
                "configured": True,
                **report.recent(
                    name,
                    await db.get_sensor_since(device_id, stamp),
                    await db.get_rain_since(device_id, stamp),
                ),
            }
        )
    return json({"success": True, "configured": True, **report.history(name)})


@station_bp.get("/api/station/health")
async def station_health(request: Request):
    """When the station last reported, when it should next, and what it missed."""
    device_id = await db.get_rain_device_id()
    if not device_id:
        return json({"success": True, "configured": False})
    now = datetime.now(timezone.utc)
    since = (now - timedelta(days=7)).replace(tzinfo=None)
    rows = await db.get_sensor_since(device_id, since.isoformat(timespec="seconds"))
    rain_log = await db.get_rain_log_since(device_id, since.isoformat(timespec="seconds"))
    return json({"success": True, "configured": True, **device_health(rows, now, rain_log)})


@station_bp.get("/api/station/stream")
async def station_stream(request: Request):
    """Push each new upload to the browser as a Server-Sent Event."""
    queue = live.subscribe()
    if queue is None:
        return json({"success": False, "error": "Too many connections"}, status=503)

    try:
        response = await request.respond(
            content_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",  # Tells nginx to pass events straight on
            },
        )
        await response.send("retry: 5000\n\n")
        while True:
            try:
                message = await asyncio.wait_for(queue.get(), KEEPALIVE_SECONDS)
                await response.send(f"data: {jsonlib.dumps(message)}\n\n")
            except asyncio.TimeoutError:
                await response.send(": keepalive\n\n")
    finally:
        live.unsubscribe(queue)


@station_bp.get("/station")
async def station_page(request: Request):
    """Serve the public dashboard: the built app, or the old page if not built."""
    app_dir = os.path.dirname(os.path.dirname(__file__))
    built = os.path.join(app_dir, "static", "station", "index.html")
    template_path = (
        built
        if os.path.exists(built)
        else os.path.join(app_dir, "templates", "station.html")
    )
    with open(template_path, "r", encoding="utf-8") as f:
        return html(f.read())
