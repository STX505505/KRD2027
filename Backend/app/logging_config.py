"""
Custom hourly rotating log handler.

Writes logs to fixed hourly files.

    L00.log = 00:00 - 00:59   (INFO, WARNING)
    L01.log = 01:00 - 01:59
    ...
    L23.log = 23:00 - 23:59

    E00.log = 00:00 - 00:59   (ERROR, EXCEPTION, CRITICAL)
    E01.log = 01:00 - 01:59
    ...
    E23.log = 23:00 - 23:59

Files are truncated when the same hour slot is hit on a new day.
"""

import logging
import os
import threading
from datetime import datetime, date
from typing import IO


class HourlyFileHandler(logging.Handler):
    """Routes log records to hourly L/E files based on level and current hour."""

    def __init__(self, log_dir: str = "logs") -> None:
        super().__init__()
        self.log_dir = log_dir
        self._lock = threading.Lock()

        # Per-prefix state: open file handle, tracked hour, tracked date
        self._handles: dict[str, IO[str] | None] = {"L": None, "E": None}
        self._tracked_hour: dict[str, int | None] = {"L": None, "E": None}
        self._tracked_date: dict[str, date | None] = {"L": None, "E": None}

    def _get_prefix(self, level: int) -> str:
        return "L" if level <= logging.WARNING else "E"

    def _get_handle(self, prefix: str, now: datetime) -> IO[str]:
        current_hour = now.hour
        current_date = now.date()

        handle = self._handles[prefix]
        tracked_hour = self._tracked_hour[prefix]
        tracked_date = self._tracked_date[prefix]

        # Open or rotate: new hour OR new day (truncate on new day)
        needs_rotation = (
            handle is None
            or tracked_hour != current_hour
            or tracked_date != current_date
        )

        if needs_rotation:
            if handle is not None:
                try:
                    handle.close()
                except Exception:
                    pass

            file_name = f"{prefix}{current_hour:02d}.log"
            file_path = os.path.join(self.log_dir, file_name)

            # Truncate when the day changes (new daily cycle), append within same hour
            if tracked_date != current_date:
                mode = "w"
            else:
                mode = "a"

            handle = open(file_path, mode, encoding="utf-8")  # noqa: WPS515
            self._handles[prefix] = handle
            self._tracked_hour[prefix] = current_hour
            self._tracked_date[prefix] = current_date

        return handle  # type: ignore[return-value]

    def emit(self, record: logging.LogRecord) -> None:
        try:
            now = datetime.now()
            prefix = self._get_prefix(record.levelno)
            msg = self.format(record)

            with self._lock:
                handle = self._get_handle(prefix, now)
                handle.write(msg + "\n")
                handle.flush()
        except Exception:
            self.handleError(record)

    def close(self) -> None:
        with self._lock:
            for prefix in ("L", "E"):
                handle = self._handles[prefix]
                if handle is not None:
                    try:
                        handle.close()
                    except Exception:
                        pass
                    self._handles[prefix] = None
        super().close()


def configure_logging(log_dir: str = "logs") -> None:
    """Attach HourlyFileHandler (+ console StreamHandler) to the root logger."""
    os.makedirs(log_dir, exist_ok=True)

    fmt = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # File handler — routes to Lxx / Exx by level
    file_handler = HourlyFileHandler(log_dir=log_dir)
    file_handler.setLevel(logging.DEBUG)
    file_handler.setFormatter(fmt)

    # Console handler — INFO and above for dev convenience
    console_handler = logging.StreamHandler()
    console_handler.setLevel(logging.INFO)
    console_handler.setFormatter(fmt)

    root = logging.getLogger()
    root.setLevel(logging.DEBUG)
    root.addHandler(file_handler)
    root.addHandler(console_handler)
