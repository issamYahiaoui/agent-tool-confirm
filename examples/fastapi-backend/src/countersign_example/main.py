"""Entry point: `uvicorn countersign_example.main:app`."""

import json

from .api import create_app
from .config import Settings
from .telemetry_sdk import start_telemetry

settings = Settings()  # pyright: ignore[reportCallIssue]
app = create_app(settings)
print(
    json.dumps({"level": "info", "msg": f"telemetry {'on' if start_telemetry(app, settings) else 'off'}"}),
    flush=True,
)
