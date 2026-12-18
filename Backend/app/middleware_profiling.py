"""Profiling middleware for performance monitoring."""

import logging
import os
import time
from pathlib import Path

import psutil
from fastapi import Request
from pyinstrument import Profiler

logger = logging.getLogger(__name__)

PROFILE_DIR = Path("profiles")
PROFILE_DIR.mkdir(exist_ok=True)

process = psutil.Process(os.getpid())


async def profile_when_requested(request: Request, call_next):
    """Profile endpoint when ?profile=yes query param is present.
    
    Captures CPU time, memory usage, and generates a flamegraph.
    """
    if request.query_params.get("profile") != "yes":
        return await call_next(request)

    profiler = Profiler()
    # Before request
    mem_before = process.memory_info().rss / 1024 / 1024  # MB
    cpu_before = process.cpu_times()

    profiler.start()
    response = await call_next(request)
    profiler.stop()

    # After request
    mem_after = process.memory_info().rss / 1024 / 1024  # MB
    cpu_after = process.cpu_times()

    timestamp = time.strftime("%Y%m%d_%H%M%S")
    path = request.url.path.strip("/").replace("/", "_") or "root"

    filename = PROFILE_DIR / f"{path}_{timestamp}.txt"

    with open(filename, "w", encoding="utf-8") as f:
        f.write(f"Memory Before : {mem_before:.2f} MB\n")
        f.write(f"Memory After  : {mem_after:.2f} MB\n")
        f.write(f"Memory Delta  : {mem_after - mem_before:.2f} MB\n\n")

        f.write(f"CPU User Time   : {cpu_after.user - cpu_before.user:.3f} s\n")
        f.write(f"CPU System Time : {cpu_after.system - cpu_before.system:.3f} s\n\n")

        f.write(profiler.output_text(unicode=True, color=False))

    logger.info(f"Profile written to {filename}")

    return response
