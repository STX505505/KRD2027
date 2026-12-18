"""Database-backed employee authentication API."""

from __future__ import annotations

import hmac
import logging
import os
import re
from typing import Annotated

import asyncpg
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from app.database import DATABASE_UNAVAILABLE
from app.session import issue_employee_token, issue_test_employee_token, test_auth_enabled

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["authentication"])
test_router = APIRouter(prefix="/api", tags=["authentication"])

ALLOW_SUBCONTRACTOR_LOGIN = "ALLOW_SUBCONTRACTOR_LOGIN"
_GID_PATTERN = re.compile(r"[A-Za-z0-9._-]{1,64}")

SELECT_EMPLOYEE_AUTH = """
SELECT gid, password, team, shift_type
FROM employee
WHERE LOWER(gid) = LOWER($1)
LIMIT 1
"""

SELECT_EMPLOYEE_PROFILE = """
SELECT gid, team, shift_type
FROM employee
WHERE LOWER(gid) = LOWER($1)
LIMIT 1
"""


class AuthenticateRequest(BaseModel):
    username: Annotated[str, Field(min_length=1, max_length=64)]
    password: Annotated[str, Field(min_length=1, max_length=1024)]


class SearchUserRequest(BaseModel):
    username: Annotated[
        str,
        Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._-]+$"),
    ]


class UserProfile(BaseModel):
    gid: str | None
    team: str | None
    shift_type: str | None


class AuthenticateResponse(UserProfile):
    access_token: str | None = None
    token_type: str | None = None


def _get_auth_pool(http_request: Request, detail: str) -> asyncpg.Pool:
    pool = getattr(http_request.app.state, "database_pool", None)
    if pool is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=detail,
        )
    return pool


def _passwords_match(stored_password: str | None, candidate_password: str) -> bool:
    if stored_password is None:
        return False
    return hmac.compare_digest(
        stored_password.encode("utf-8"),
        candidate_password.encode("utf-8"),
    )


async def authenticate_db_user(
    pool: asyncpg.Pool, username: str, password: str
) -> dict[str, str | None] | None:
    """Look up an employee by GID and verify their plaintext password."""
    if not _GID_PATTERN.fullmatch(username):
        return None

    async with pool.acquire(timeout=5) as conn:
        row = await conn.fetchrow(SELECT_EMPLOYEE_AUTH, username)

    if row is None or not _passwords_match(row["password"], password):
        return None

    return {
        "gid": row["gid"],
        "team": row["team"],
        "shift_type": row["shift_type"],
    }


async def search_db_user(
    pool: asyncpg.Pool, username: str
) -> dict[str, str | None] | None:
    """Look up an employee profile by GID."""
    if not _GID_PATTERN.fullmatch(username):
        return None

    async with pool.acquire(timeout=5) as conn:
        row = await conn.fetchrow(SELECT_EMPLOYEE_PROFILE, username)

    if row is None:
        return None

    return {
        "gid": row["gid"],
        "team": row["team"],
        "shift_type": row["shift_type"],
    }


def _subcontractor_profile(username: str) -> dict[str, str] | None:
    """Return the synthetic profile for one of the explicitly supported IDs."""
    match = re.fullmatch(r"([ABC])(0(?:0[1-9]|10))", username)
    if match is None:
        return None

    shift_type = "PG" if match[2] in ("009", "010") else "NA"
    return {
        "gid": username,
        "team": f"TEAM {match[1]}",
        "shift_type": shift_type,
    }


@router.post("/authenticate", response_model=AuthenticateResponse, response_model_exclude_unset=True)
async def authenticate(
    request: AuthenticateRequest,
    http_request: Request,
    response: Response,
) -> AuthenticateResponse:
    if os.getenv(ALLOW_SUBCONTRACTOR_LOGIN) == "1":
        profile = _subcontractor_profile(request.username)
        if profile is not None:
            if request.password != request.username:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid username or password",
                )
            response.headers["Cache-Control"] = "no-store"
            token = issue_employee_token(profile["gid"])
            if token:
                return AuthenticateResponse(**profile, access_token=token, token_type="bearer")
            return AuthenticateResponse(**profile)

    pool = _get_auth_pool(http_request, "Authentication service is unavailable")
    try:
        profile = await authenticate_db_user(pool, request.username, request.password)
    except DATABASE_UNAVAILABLE as exc:
        logger.warning("Employee authentication database unavailable: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is unavailable",
        ) from exc

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )
    response.headers["Cache-Control"] = "no-store"
    token = issue_employee_token(profile["gid"])
    if token:
        return AuthenticateResponse(**profile, access_token=token, token_type="bearer")
    return AuthenticateResponse(**profile)


@test_router.post("/authenticate-test", response_model=AuthenticateResponse)
def authenticate_test(request: AuthenticateRequest, response: Response) -> AuthenticateResponse:
    username = request.username
    if (
        not re.fullmatch(r"TY[0-9]{5}", username)
        or int(username[2:]) > 20000
        or request.password != username
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    token = issue_test_employee_token(username)
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Test authentication is unavailable",
        )

    response.headers["Cache-Control"] = "no-store"
    return AuthenticateResponse(
        gid=username,
        team="ICARE-TESTER",
        shift_type="THAI-OMB",
        access_token=token,
        token_type="bearer",
    )


def setup_test_auth(app: FastAPI) -> None:
    if test_auth_enabled():
        app.include_router(test_router)


@router.post("/search-user", response_model=UserProfile)
async def search_user(
    request: SearchUserRequest,
    http_request: Request,
) -> UserProfile:
    pool = _get_auth_pool(http_request, "User lookup service is unavailable")
    try:
        profile = await search_db_user(pool, request.username)
    except DATABASE_UNAVAILABLE as exc:
        logger.warning("Employee lookup database unavailable: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="User lookup service is unavailable",
        ) from exc

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
    return UserProfile(**profile)
