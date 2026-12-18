"""Short-lived bearer credentials for authenticated employees."""

import hashlib
import hmac
import os
import re
import time
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

_GID = re.compile(r"[A-Za-z0-9._-]{1,64}")
_TOKEN = re.compile(r"((v1|test-v1)\.([a-z0-9._-]{1,64})\.([0-9]{1,12}))\.([0-9a-f]{64})")
_bearer = HTTPBearer(auto_error=False)


def test_auth_enabled() -> bool:
    return os.getenv("ICARE_TEST_AUTH_ENABLED") == "1"


def _secret(name: str = "RESERVATION_SESSION_SECRET") -> bytes | None:
    secret = os.getenv(name, "").encode()
    return secret if len(secret) >= 32 else None


def _signature(secret: bytes, payload: str) -> str:
    return hmac.new(secret, payload.encode("ascii"), hashlib.sha256).hexdigest()


def issue_employee_token(gid: str | None) -> str | None:
    return _issue_token(gid, "v1", _secret())


def issue_test_employee_token(gid: str) -> str | None:
    if not test_auth_enabled():
        return None
    return _issue_token(gid, "test-v1", _secret("ICARE_TEST_SESSION_SECRET"))


def _issue_token(gid: str | None, version: str, secret: bytes | None) -> str | None:
    if secret is None or not gid or not _GID.fullmatch(gid):
        return None
    payload = f"{version}.{gid.lower()}.{int(time.time()) + 3600}"
    return f"{payload}.{_signature(secret, payload)}"


async def require_employee(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> str:
    match = _TOKEN.fullmatch(credentials.credentials) if credentials else None
    test_token = match is not None and match[2] == "test-v1"
    if test_token:
        secret = _secret("ICARE_TEST_SESSION_SECRET") if test_auth_enabled() else None
    else:
        secret = _secret()
        if secret is None and not (test_auth_enabled() and _secret("ICARE_TEST_SESSION_SECRET")):
            raise HTTPException(503, "Reservation authentication is unavailable")
    if match and secret:
        payload, _, gid, expires, signature = match.groups()
        if hmac.compare_digest(_signature(secret, payload), signature) and int(expires) > time.time():
            return gid
    raise HTTPException(401, "Invalid or expired bearer token", headers={"WWW-Authenticate": "Bearer"})
