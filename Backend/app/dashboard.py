"""Internal dashboard for daily traffic and current reservation quotas."""

import asyncio
import logging
import os
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from itertools import groupby
from operator import itemgetter
from pathlib import Path
from typing import Literal

import asyncpg
from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.catalog import QUOTAS_SQL
from app.database import fetch_rows, get_database

logger = logging.getLogger(__name__)
APP_DIR = Path(__file__).resolve().parent
templates = Jinja2Templates(directory=APP_DIR / "dashboard_templates")
EVENT_CODE = "RD2027"
TRAFFIC_DAYS = 7
TRAFFIC_HOST_PREFIX = "10.7.120."
TRAFFIC_HOSTS = frozenset(f"{TRAFFIC_HOST_PREFIX}{host}" for host in range(100, 120))
TRAFFIC_HOST_RANGE = f"{TRAFFIC_HOST_PREFIX}100–{TRAFFIC_HOST_PREFIX}119"
TEST_TRAFFIC_HOST = "KORLWH000847"
QuotaFilter = Literal["all", "available", "low", "sold-out", "inactive"]
QUOTA_FILTERS: tuple[tuple[QuotaFilter, str], ...] = (
    ("all", "All quotas"),
    ("available", "Available"),
    ("low", "Low capacity"),
    ("sold-out", "Sold out"),
    ("inactive", "Inactive"),
)
REDIS_BATCH_SIZE = 250
NO_CACHE = {"Cache-Control": "no-store"}
QUOTA_DASHBOARD_EVENT = "KRD2027"
EVENT_QUOTA_DASHBOARD_SQL = """
SELECT name, quota_type, total AS capacity, reserved, total - reserved AS remaining, is_active
FROM quotas
WHERE event_code = $1
ORDER BY quota_type, lower(name), name, id
"""
PICKUP_QUOTA_DASHBOARD_SQL = """
SELECT sr.pickup_id, pickup.name AS pickup_name, quota.name, sr.quota_type,
       sr.capacity, sr.reserved, sr.capacity - sr.reserved AS remaining, sr.is_provisional
FROM serving_round_quotas AS sr
LEFT JOIN quotas AS quota ON quota.event_code = sr.event_code AND quota.id = sr.quota_id
LEFT JOIN quotas AS pickup ON pickup.event_code = sr.event_code AND pickup.id = sr.pickup_id
WHERE sr.event_code = $1
ORDER BY sr.pickup_id NULLS LAST, sr.id
"""


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def escape_redis_glob(value: str) -> str:
    return "".join(f"\\{char}" if char in "\\*?[]" else char for char in value)


async def daily_counts(
    redis: Redis, app_name: str, days: list[date], *, include_test_host: bool = False
) -> dict[date, dict[str, int]]:
    prefix = f"icare:{app_name}:host:"
    separator = ":metric:request_count:route:"
    host_patterns = [f"{TRAFFIC_HOST_PREFIX}1[01][0-9]"]
    allowed_hosts = TRAFFIC_HOSTS
    if include_test_host:
        host_patterns.append(TEST_TRAFFIC_HOST)
        allowed_hosts = allowed_hosts | {TEST_TRAFFIC_HOST}
    days_by_label = {day.isoformat(): day for day in days}
    totals = {day: defaultdict(int) for day in days}
    seen = set()
    batch: dict[str, tuple[date, str]] = {}

    async def read_batch() -> None:
        for (day, route), value in zip(batch.values(), await redis.mget(list(batch)), strict=True):
            # Keys can expire between SCAN and MGET.
            if value is not None:
                totals[day][route] += int(value)
        batch.clear()

    for host_pattern in host_patterns:
        pattern = f"{escape_redis_glob(prefix)}{host_pattern}{separator}*"
        async for key in redis.scan_iter(match=pattern, count=REDIS_BATCH_SIZE):
            if not key.startswith(prefix) or key in seen:
                continue
            host, _, route_and_hour = key[len(prefix):].partition(separator)
            if host not in allowed_hosts:
                continue
            route, _, hour = route_and_hour.rpartition(":")
            day = days_by_label.get(hour[:10])
            if not route or day is None or len(hour) != 13:
                continue
            if hour[10] != "T" or not hour[11:].isdigit() or int(hour[11:]) > 23:
                continue
            seen.add(key)  # SCAN can return the same key more than once.
            batch[key] = day, route
            if len(batch) == REDIS_BATCH_SIZE:
                await read_batch()
    if batch:
        await read_batch()

    return {day: dict(routes) for day, routes in totals.items()}


async def traffic_context(request: Request, app_name: str, day: date | None) -> dict:
    today = utc_now().date()
    days = [today - timedelta(days=offset) for offset in reversed(range(TRAFFIC_DAYS))]
    selected = day if day in days else today
    counter_host = getattr(request.app.state, "request_counter_host", "")
    include_test_host = counter_host == TEST_TRAFFIC_HOST
    host_range = f"{TRAFFIC_HOST_RANGE}, {TEST_TRAFFIC_HOST}" if include_test_host else TRAFFIC_HOST_RANGE
    context = {"selected": selected, "host_range": host_range}
    try:
        async with asyncio.timeout(3):
            totals = await daily_counts(
                request.app.state.request_counter_redis, app_name, days,
                include_test_host=include_test_host,
            )
    except (RedisError, OSError, TimeoutError, ValueError) as exc:
        logger.warning("Dashboard traffic unavailable: %s", type(exc).__name__)
        return {**context, "error": True}

    chart = [(day, sum(totals[day].values()) if totals[day] else None) for day in days]
    recorded = [(day, total) for day, total in chart if total is not None]
    return {
        **context,
        "chart": chart,
        "chart_max": max(1, *(total or 0 for _, total in chart)),
        "retained_total": sum(total for _, total in recorded) if recorded else None,
        "recorded_days": len(recorded),
        "peak": max(recorded, key=lambda item: item[1], default=None),
        "selected_total": sum(totals[selected].values()) if totals[selected] else None,
        "routes": sorted(totals[selected].items(), key=lambda item: (-item[1], item[0])),
        "today": today,
    }


def quota_status(row: dict) -> str:
    if not row["is_active"]:
        return "inactive"
    if row["remaining"] <= 0:
        return "sold-out"
    if row["remaining"] * 10 <= row["total"]:
        return "low"
    return "available"


async def quota_context(request: Request, quota_filter: QuotaFilter) -> dict:
    context = {"filter": quota_filter}
    try:
        rows = await fetch_rows(get_database(request), QUOTAS_SQL, EVENT_CODE, None)
    except (HTTPException, asyncpg.PostgresError) as exc:
        if isinstance(exc, HTTPException) and exc.status_code != 503:
            raise
        logger.warning("Dashboard quotas unavailable: %s", type(exc).__name__)
        return {**context, "error": True}
    items = [dict(row) for row in rows]
    for item in items:
        item["status"] = quota_status(item)
    counts = Counter(item["status"] for item in items)
    counts["all"] = len(items)
    return {
        **context,
        "rows": [item for item in items if quota_filter == "all" or item["status"] == quota_filter],
        "filters": [(key, label, counts[key]) for key, label in QUOTA_FILTERS],
        "status_labels": dict(QUOTA_FILTERS),
        "total": len(items),
        "refreshed_at": utc_now().strftime("%Y-%m-%d %H:%M:%S UTC"),
    }


async def reservation_quota_response(request: Request, *, pickup_rounds: bool, fragment: bool):
    page_route = "pickup_round_quotas_page" if pickup_rounds else "event_quotas_page"
    context = {
        "event_code": QUOTA_DASHBOARD_EVENT,
        "pickup_rounds": pickup_rounds,
        "title": "Pickup-round quotas" if pickup_rounds else "Event quotas",
        "page_url": request.url_for(page_route),
    }
    template = "reservation_quota_snapshot.html" if fragment else "reservation_quotas.html"
    query = PICKUP_QUOTA_DASHBOARD_SQL if pickup_rounds else EVENT_QUOTA_DASHBOARD_SQL

    try:
        rows = await fetch_rows(get_database(request), query, QUOTA_DASHBOARD_EVENT)
    except (HTTPException, asyncpg.PostgresError) as exc:
        if isinstance(exc, HTTPException) and exc.status_code != 503:
            raise
        logger.warning("Reservation quota dashboard unavailable: %s", type(exc).__name__)
        context["error"] = True
        return templates.TemplateResponse(request, template, context, status_code=503, headers=NO_CACHE)

    group_field = "pickup_id" if pickup_rounds else "quota_type"
    context["groups"] = [
        (key, list(items)) for key, items in groupby(rows, key=itemgetter(group_field))
    ]
    context["updated_at"] = utc_now()
    return templates.TemplateResponse(request, template, context, headers=NO_CACHE)


def setup_dashboard(app: FastAPI, app_name: str) -> None:
    if os.getenv("DASHBOARD_ENABLED", "1").lower() not in {"1", "true"}:
        return

    router = APIRouter(prefix="/dashboard", include_in_schema=False)

    @router.get("", response_class=HTMLResponse)
    async def dashboard_page(request: Request, day: date | None = None, quota_filter: QuotaFilter = "all"):
        traffic, quotas = await asyncio.gather(
            traffic_context(request, app_name, day), quota_context(request, quota_filter)
        )
        return templates.TemplateResponse(
            request,
            "dashboard.html",
            {"traffic": traffic, "quotas": quotas, "event_code": EVENT_CODE},
            headers=NO_CACHE,
        )

    @router.get("/traffic", response_class=HTMLResponse)
    async def dashboard_traffic(request: Request, day: date | None = None):
        # Render recoverable source errors as part of the fragment so HTMX swaps them in.
        traffic = await traffic_context(request, app_name, day)
        return templates.TemplateResponse(
            request, "traffic.html", {"traffic": traffic}, headers=NO_CACHE
        )

    @router.get("/quotas", response_class=HTMLResponse)
    async def dashboard_quotas(request: Request, quota_filter: QuotaFilter = "all"):
        quotas = await quota_context(request, quota_filter)
        return templates.TemplateResponse(
            request, "quotas.html", {"quotas": quotas, "event_code": EVENT_CODE}, headers=NO_CACHE
        )

    @router.get("/reservation-quotas", response_class=HTMLResponse)
    async def event_quotas_page(request: Request, fragment: bool = False):
        return await reservation_quota_response(request, pickup_rounds=False, fragment=fragment)

    @router.get("/reservation-quotas/pickup-rounds", response_class=HTMLResponse)
    async def pickup_round_quotas_page(request: Request, fragment: bool = False):
        return await reservation_quota_response(request, pickup_rounds=True, fragment=fragment)

    app.include_router(router)
    app.mount("/dashboard/assets", StaticFiles(directory=APP_DIR / "dashboard_static"), name="dashboard_assets")
