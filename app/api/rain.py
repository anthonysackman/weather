"""Rain gauge upload, public rain data and the rain page."""

import logging
import os
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sanic import Blueprint
from sanic.request import Request
from sanic.response import html, json

from app.auth.flexible_auth import require_auth
from app.database.db import db
from app.services import live
from app.services.rain_service import RainReport, get_model_history, get_zone
from app.services.station_service import current_values

logger = logging.getLogger(__name__)

rain_bp = Blueprint("rain", url_prefix="")

MAX_TOTAL_TIPS = 10_000_000
MAX_MM_PER_TIP = 10

# History needs a row about every five minutes (a change in the rain count is
# always saved). Kept under five minutes so that a station reporting on that
# schedule never has a reading skipped for arriving a little early
HISTORY_SECONDS = 240

# Optional sensor values and the ranges the chip can actually measure
SENSOR_LIMITS = {
    "temperature_c": (-40, 85),
    "humidity": (0, 100),
    "pressure_hpa": (300, 1100),
}


@rain_bp.post("/api/device/<device_id>/rain")
@require_auth()  # Accept both session and API key auth
async def upload_rain(request: Request, device_id: str):
    """Receive the station's running tip count and optional sensor values."""
    device = await db.get_device(device_id)
    if not device:
        return json({"success": False, "error": "Device not found"}, status=404)

    if request.ctx.user.id != device.user_id and request.ctx.user.role != "admin":
        return json(
            {"success": False, "error": "Unauthorized - you don't own this device"},
            status=403,
        )

    try:
        data = request.json
        total_tips = data["total_tips"]
        mm_per_tip = data["mm_per_tip"]
        valid = (
            type(total_tips) is int
            and 0 <= total_tips <= MAX_TOTAL_TIPS
            and type(mm_per_tip) in (int, float)
            and 0 < mm_per_tip <= MAX_MM_PER_TIP
        )
    except Exception:
        valid = False

    if not valid:
        return json(
            {
                "success": False,
                "error": "Send JSON with total_tips (whole number) and mm_per_tip",
            },
            status=400,
        )

    now = datetime.now(timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds")
    new_tips, rain_saved = await db.add_rain_reading(
        device_id, total_tips, mm_per_tip, now, HISTORY_SECONDS
    )
    # A bad sensor value is dropped so it never blocks the rain upload
    sensor = {
        name: data[name]
        for name, (low, high) in SENSOR_LIMITS.items()
        if type(data.get(name)) in (int, float) and low <= data[name] <= high
    }
    sensor_saved = False
    reading = None
    if sensor:
        reading = {"received_at": now, **sensor}
        live.set_latest_sensor(device_id, reading)
        sensor_saved = await db.add_sensor_reading(
            device_id, now, sensor, HISTORY_SECONDS
        )

    await db.update_device_heartbeat(device_id)

    # Sent to open dashboards, so it must not identify the device
    live.publish(
        {
            "current": current_values(reading) if reading else None,
            "new_tips": new_tips,
            "history_changed": rain_saved or sensor_saved,
        }
    )

    return json({"success": True, "new_tips": new_tips, "sensor_saved": sorted(sensor)})


async def build_report() -> Optional[RainReport]:
    """Report for the gauge that uploaded most recently. None before any upload."""
    device_id = await db.get_rain_device_id()
    if not device_id:
        return None
    device = await db.get_device(device_id)
    if not device:
        return None

    zone = get_zone(device.timezone)
    now = datetime.now(timezone.utc)
    today = now.astimezone(zone).date()

    model = None
    if device.lat is not None and device.lon is not None:
        # Far enough back to compare a full year with the year before it
        model = await get_model_history(
            device.lat,
            device.lon,
            zone.key,
            today - timedelta(days=732),
            today - timedelta(days=1),
        )

    readings = await db.get_rain_readings(device_id)
    return RainReport(readings, model, zone, now)


# The routes below are public. They must not include the device ID, name,
# address or coordinates.
@rain_bp.get("/api/rain")
async def rain_summary(request: Request):
    """Small summary for displays."""
    report = await build_report()
    if not report:
        return json({"success": True, "configured": False})
    return json({"success": True, "configured": True, **report.summary()})


@rain_bp.get("/api/rain/history")
async def rain_history(request: Request):
    """Daily, monthly and running totals for the graphs."""
    report = await build_report()
    if not report:
        return json({"success": True, "configured": False})
    return json({"success": True, "configured": True, **report.history()})


@rain_bp.get("/rain")
async def rain_page(request: Request):
    """Serve the public rain page."""
    template_path = os.path.join(
        os.path.dirname(os.path.dirname(__file__)), "templates", "rain.html"
    )
    with open(template_path, "r", encoding="utf-8") as f:
        return html(f.read())
