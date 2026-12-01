"""Entry point: `uvicorn countersign_example.main:app`."""

from .api import create_app
from .config import Settings

app = create_app(Settings())  # pyright: ignore[reportCallIssue]
