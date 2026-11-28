"""
Pushes new station readings to open dashboards.

Everything here is held in memory, which works because the app runs as a single
process. A restart clears it and browsers reconnect on their own.
"""

import asyncio
from typing import Dict, Optional

# Enough for personal use, and stops connections piling up without limit
MAX_LISTENERS = 50
# A listener this far behind misses messages rather than using more memory
QUEUE_SIZE = 10

_listeners: set = set()
# Newest sensor reading per device, which may not be saved to history yet
_latest_sensor: Dict[str, dict] = {}


def subscribe() -> Optional[asyncio.Queue]:
    """A queue that receives every published message. None if full."""
    if len(_listeners) >= MAX_LISTENERS:
        return None
    queue = asyncio.Queue(maxsize=QUEUE_SIZE)
    _listeners.add(queue)
    return queue


def unsubscribe(queue: asyncio.Queue) -> None:
    _listeners.discard(queue)


def publish(message: dict) -> None:
    for queue in _listeners:
        if not queue.full():
            queue.put_nowait(message)


def set_latest_sensor(device_id: str, reading: dict) -> None:
    _latest_sensor[device_id] = reading


def get_latest_sensor(device_id: str) -> Optional[dict]:
    return _latest_sensor.get(device_id)
