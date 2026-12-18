"""Shared PostgreSQL pool and bounded reservation admission."""

import logging
import os
from collections.abc import AsyncIterator
from typing import Annotated

import asyncpg
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status

from app.session import require_employee

logger = logging.getLogger(__name__)
DATABASE_UNAVAILABLE = (
    OSError,
    TimeoutError,
    asyncpg.PostgresConnectionError,
    asyncpg.CannotConnectNowError,
    asyncpg.TooManyConnectionsError,
    asyncpg.InvalidAuthorizationSpecificationError,
)
RESERVATION_DATABASE_UNAVAILABLE = DATABASE_UNAVAILABLE + (
    asyncpg.LockNotAvailableError,
    asyncpg.QueryCanceledError,
    asyncpg.DeadlockDetectedError,
)


def setup_database(app: FastAPI) -> None:
    @app.on_event("startup")
    async def open_database() -> None:
        dsn = os.getenv("DATABASE_URL")
        pool_size = int(os.getenv("DATABASE_POOL_MAX_SIZE", "10"))
        app.state.reservation_limit = int(os.getenv("RESERVATION_IN_FLIGHT_LIMIT", str(3 * pool_size)))
        app.state.reservation_in_flight = 0
        if pool_size < 1 or app.state.reservation_limit < 1:
            raise ValueError("Database pool size and reservation in-flight limit must be positive")
        # Defer the first connection until needed so a database outage does not
        # prevent the existing authentication and health routes from starting.
        app.state.database_pool = (
            await asyncpg.create_pool(
                dsn=dsn, min_size=0, max_size=pool_size, timeout=5, command_timeout=5
            )
            if dsn
            else None
        )

    @app.on_event("shutdown")
    async def close_database() -> None:
        pool = getattr(app.state, "database_pool", None)
        if pool is not None:
            await pool.close()
            app.state.database_pool = None


def get_database(request: Request) -> asyncpg.Pool:
    pool = getattr(request.app.state, "database_pool", None)
    if pool is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Catalog database is unavailable",
        )
    return pool


async def fetch_rows(
    pool: asyncpg.Pool, query: str, *args: str | int | None
) -> list[asyncpg.Record]:
    try:
        async with pool.acquire(timeout=5) as connection:
            return await connection.fetch(query, *args)
    except DATABASE_UNAVAILABLE as exc:
        logger.warning("Catalog database unavailable: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Catalog database is unavailable",
        ) from exc


def reservations_unavailable() -> HTTPException:
    return HTTPException(503, "Reservation service is busy or unavailable", headers={"Retry-After": "1"})


async def reservation_connection(
    request: Request,
    response: Response,
    employee: Annotated[str, Depends(require_employee)],
) -> AsyncIterator[asyncpg.Connection]:
    # Authenticate before consuming a slot. There is no await between the
    # admission check and increment, so they are atomic on this worker's loop.
    state = request.app.state
    pool = state.database_pool
    if pool is None or state.reservation_in_flight >= state.reservation_limit:
        raise reservations_unavailable()
    response.headers["Cache-Control"] = "no-store"
    state.reservation_in_flight += 1
    try:
        async with pool.acquire(timeout=0.5) as connection:
            yield connection
    except RESERVATION_DATABASE_UNAVAILABLE as exc:
        logger.warning("Reservation database temporarily unavailable: %s", type(exc).__name__)
        raise reservations_unavailable() from exc
    finally:
        state.reservation_in_flight -= 1
