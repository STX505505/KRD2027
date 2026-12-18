import asyncio
import logging
import os
import socket
from collections import defaultdict
from datetime import datetime, timezone

import redis.asyncio as redis
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from redis.maint_notifications import MaintNotificationsConfig


logger = logging.getLogger(__name__)


def setup_request_counter(
    app: FastAPI,
    app_name: str = "fastapi-starter",
    metric_name: str = "request_count",
) -> None:
    load_dotenv()

    redis_host = os.getenv("LOG_REDIS_HOST", "redis")
    redis_port = int(os.getenv("LOG_REDIS_PORT", "6379"))
    redis_db = int(os.getenv("LOG_REDIS_DB", "0"))
    redis_password = os.getenv("LOG_REDIS_PASSWORD")

    redis_client = redis.Redis(
        host=redis_host,
        port=redis_port,
        db=redis_db,
        password=redis_password,
        decode_responses=True,
        maint_notifications_config=MaintNotificationsConfig(enabled=False),
    )
    app.state.request_counter_redis = redis_client
    hostname = os.getenv("REQUEST_COUNTER_HOST", "").strip() or socket.gethostname()
    app.state.request_counter_host = hostname

    request_counts = defaultdict(int)
    counter_lock = asyncio.Lock()

    def build_key(route: str, date_key: str) -> str:
        return (
            f"icare:{app_name}:host:{hostname}:metric:{metric_name}"
            f":route:{route}:{date_key}"
        )

    @app.middleware("http")
    async def request_counter(request: Request, call_next):
        response = await call_next(request)

        path = request.url.path.removeprefix(request.scope.get("root_path", ""))
        if path == "/dashboard" or path.startswith("/dashboard/"):
            return response

        # Use the route template (e.g. /items/{item_id}) when available so
        # variable path segments don't create unbounded keys.
        route = request.scope.get("route")
        route_name = route.path if route is not None else request.url.path

        now = datetime.now(timezone.utc)
        date_key = now.strftime("%Y-%m-%dT%H")
        key = build_key(route_name, date_key)

        async with counter_lock:
            request_counts[key] += 1

        return response

    async def flush_counters():
        while True:
            await asyncio.sleep(5)

            async with counter_lock:
                if not request_counts:
                    continue

                # Swap dictionary instead of keeping the lock
                # while communicating with Redis.
                pending = dict(request_counts)
                request_counts.clear()

            try:
                pipe = redis_client.pipeline()

                for key, count in pending.items():
                    pipe.incrby(key, count)
                    pipe.expire(key, 7 * 24 * 60 * 60)

                await pipe.execute()
            except Exception:
                # Put counts back so we don't lose them
                async with counter_lock:
                    for key, count in pending.items():
                        request_counts[key] += count

    @app.on_event("startup")
    async def start_counter_flush_task():
        app.state.request_counter_task = asyncio.create_task(flush_counters())

    @app.on_event("shutdown")
    async def stop_counter_flush_task():
        task = getattr(app.state, "request_counter_task", None)
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

        await redis_client.aclose()
        logger.info("request counter middleware shutdown complete")

    @app.get("/metrics/requests")
    async def get_request_count(route: str | None = None, date: str | None = None):
        """Read request count from Redis for the key pattern
        <app>:host:<hostname>:metric:<metric_name>:route:<route>:<date>.
        """
        now = datetime.now(timezone.utc)
        date_key = date or now.strftime("%Y-%m-%dT%H")
        if route is not None:
            key = build_key(route, date_key)
            keys = [key]
        else:
            pattern = build_key("*", date_key)
            keys = [key async for key in redis_client.scan_iter(match=pattern)]

            async with counter_lock:
                keys.extend(
                    key
                    for key in request_counts
                    if key.endswith(f":{date_key}") and key not in keys
                )

        counts = {}
        for key in keys:
            redis_count = 0
            try:
                raw = await redis_client.get(key)
                if raw is not None:
                    redis_count = int(raw)
            except Exception:
                logger.exception("failed to read request count from Redis")

            async with counter_lock:
                pending = request_counts.get(key, 0)

            counts[key] = {
                "count": redis_count + pending,
                "redis_count": redis_count,
                "pending_count": pending,
            }

        if route is not None:
            return {"key": keys[0], **counts[keys[0]]}

        return {"date": date_key, "routes": counts}
