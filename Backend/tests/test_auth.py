import os
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.auth import router as auth_router, setup_test_auth
from app.session import require_employee


URL = "/api/authenticate-test"
TEST_SECRET = "test-only-reservation-session-secret"


def make_client():
    app = FastAPI()
    setup_test_auth(app)

    @app.get("/employee")
    async def employee(gid: str = Depends(require_employee)):
        return {"gid": gid}

    return TestClient(app)


def make_auth_client(pool=None):
    app = FastAPI()
    app.include_router(auth_router)
    app.state.database_pool = pool
    return TestClient(app)


def make_mock_pool(row=None, error=None):
    pool = MagicMock()
    connection = AsyncMock()
    if error is not None:
        connection.fetchrow.side_effect = error
    else:
        connection.fetchrow.return_value = row
    pool.acquire.return_value.__aenter__.return_value = connection
    return pool, connection


class TestAuthenticationTests(unittest.TestCase):
    def test_database_login_returns_profile_and_token(self):
        pool, connection = make_mock_pool(
            row={
                "gid": "771869",
                "password": "secret-password",
                "team": "Platform",
                "shift_type": "THAI-TMA",
            }
        )
        with patch.dict(os.environ, {"RESERVATION_SESSION_SECRET": TEST_SECRET}), \
             make_auth_client(pool) as client:
            response = client.post(
                "/api/authenticate",
                json={"username": "771869", "password": "secret-password"},
            )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        payload = response.json()
        token = payload.pop("access_token")
        self.assertTrue(token.startswith("v1.771869."))
        self.assertEqual(payload, {
            "gid": "771869",
            "team": "Platform",
            "shift_type": "THAI-TMA",
            "token_type": "bearer",
        })
        self.assertNotIn("password", payload)
        connection.fetchrow.assert_awaited_once()
        self.assertIn("LOWER(gid) = LOWER($1)", connection.fetchrow.call_args.args[0])
        self.assertEqual(connection.fetchrow.call_args.args[1], "771869")

    def test_database_login_matches_gid_case_insensitively(self):
        pool, connection = make_mock_pool(
            row={
                "gid": "AbC123",
                "password": "pw",
                "team": "Ops",
                "shift_type": "DAY",
            }
        )
        with patch.dict(os.environ, {"RESERVATION_SESSION_SECRET": TEST_SECRET}), \
             make_auth_client(pool) as client:
            response = client.post(
                "/api/authenticate",
                json={"username": "abc123", "password": "pw"},
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["gid"], "AbC123")
        self.assertTrue(payload["access_token"].startswith("v1.abc123."))
        self.assertEqual(connection.fetchrow.call_args.args[1], "abc123")

    def test_database_login_rejects_wrong_password_or_unknown_user(self):
        for row in (
            None,
            {"gid": "771869", "password": "correct", "team": "Ops", "shift_type": "DAY"},
            {"gid": "771869", "password": None, "team": "Ops", "shift_type": "DAY"},
        ):
            pool, _ = make_mock_pool(row=row)
            with self.subTest(row=row), make_auth_client(pool) as client:
                response = client.post(
                    "/api/authenticate",
                    json={"username": "771869", "password": "wrong"},
                )
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.json(), {"detail": "Invalid username or password"})

    def test_database_login_rejects_invalid_gid_format_without_querying_db(self):
        pool, connection = make_mock_pool()
        with make_auth_client(pool) as client:
            response = client.post(
                "/api/authenticate",
                json={"username": "bad user!", "password": "pw"},
            )

        self.assertEqual(response.status_code, 401)
        connection.fetchrow.assert_not_awaited()

    def test_database_login_returns_503_when_db_unavailable(self):
        with make_auth_client(pool=None) as client:
            response = client.post(
                "/api/authenticate",
                json={"username": "771869", "password": "pw"},
            )
        self.assertEqual(response.status_code, 503)

        pool, _ = make_mock_pool(error=TimeoutError("db timeout"))
        with make_auth_client(pool) as client:
            response = client.post(
                "/api/authenticate",
                json={"username": "771869", "password": "pw"},
            )
        self.assertEqual(response.status_code, 503)

    def test_search_user_returns_profile_from_database(self):
        pool, connection = make_mock_pool(
            row={"gid": "771869", "team": "Platform", "shift_type": "THAI-TMA"}
        )
        with make_auth_client(pool) as client:
            response = client.post("/api/search-user", json={"username": "771869"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "gid": "771869",
            "team": "Platform",
            "shift_type": "THAI-TMA",
        })
        self.assertIn("LOWER(gid) = LOWER($1)", connection.fetchrow.call_args.args[0])
        self.assertEqual(connection.fetchrow.call_args.args[1], "771869")

    def test_search_user_returns_404_when_not_found_and_503_when_db_unavailable(self):
        pool, _ = make_mock_pool(row=None)
        with make_auth_client(pool) as client:
            response = client.post("/api/search-user", json={"username": "missing"})
        self.assertEqual(response.status_code, 404)

        with make_auth_client(pool=None) as client:
            response = client.post("/api/search-user", json={"username": "771869"})
        self.assertEqual(response.status_code, 503)

        pool, _ = make_mock_pool(error=TimeoutError("db timeout"))
        with make_auth_client(pool) as client:
            response = client.post("/api/search-user", json={"username": "771869"})
        self.assertEqual(response.status_code, 503)

    def test_subcontractor_login_requires_explicit_flag(self):
        pool, _ = make_mock_pool(row=None)
        with patch.dict(os.environ, {"ALLOW_SUBCONTRACTOR_LOGIN": "0"}), \
             patch("app.auth.authenticate_db_user", new_callable=AsyncMock, return_value=None) as db_auth, \
             make_auth_client(pool) as client:
            response = client.post(
                "/api/authenticate", json={"username": "C001", "password": "C001"}
            )

        self.assertEqual(response.status_code, 401)
        db_auth.assert_awaited_once_with(pool, "C001", "C001")

    def test_enabled_subcontractor_logins_return_expected_profiles(self):
        with patch.dict(os.environ, {
            "ALLOW_SUBCONTRACTOR_LOGIN": "1",
            "RESERVATION_SESSION_SECRET": TEST_SECRET,
        }), patch("app.auth.authenticate_db_user", new_callable=AsyncMock) as db_auth, \
             make_auth_client() as client:
            for prefix in ("A", "B", "C"):
                for number in range(1, 11):
                    username = f"{prefix}{number:03d}"
                    expected_shift = "PG" if number in (9, 10) else "NA"
                    with self.subTest(username=username):
                        response = client.post(
                            "/api/authenticate",
                            json={"username": username, "password": username},
                        )
                        self.assertEqual(response.status_code, 200, response.text)
                        self.assertEqual(response.headers["Cache-Control"], "no-store")
                        payload = response.json()
                        token = payload.pop("access_token")
                        self.assertTrue(token.startswith(f"v1.{username.lower()}."))
                        self.assertEqual(payload, {
                            "gid": username,
                            "team": f"TEAM {prefix}",
                            "shift_type": expected_shift,
                            "token_type": "bearer",
                        })
            db_auth.assert_not_awaited()

    def test_enabled_subcontractor_rejects_wrong_password_without_db_fallback(self):
        with patch.dict(os.environ, {"ALLOW_SUBCONTRACTOR_LOGIN": "1"}), \
             patch("app.auth.authenticate_db_user", new_callable=AsyncMock) as db_auth, \
             make_auth_client() as client:
            response = client.post(
                "/api/authenticate", json={"username": "C001", "password": "wrong"}
            )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "Invalid username or password"})
        db_auth.assert_not_awaited()

    def test_enabled_subcontractor_rejects_ids_outside_allowed_ranges(self):
        pool, _ = make_mock_pool(row=None)
        with patch.dict(os.environ, {"ALLOW_SUBCONTRACTOR_LOGIN": "1"}), \
             patch("app.auth.authenticate_db_user", new_callable=AsyncMock, return_value=None) as db_auth, \
             make_auth_client(pool) as client:
            for username in ("A000", "A011", "B000", "B011", "C000", "C011", "D001"):
                with self.subTest(username=username):
                    response = client.post(
                        "/api/authenticate", json={"username": username, "password": username}
                    )
                    self.assertEqual(response.status_code, 401)
            self.assertEqual(db_auth.await_count, 7)

    def test_route_is_disabled_unless_explicitly_enabled(self):
        for flag in (None, "0"):
            with self.subTest(flag=flag), patch.dict(os.environ):
                if flag is None:
                    os.environ.pop("ICARE_TEST_AUTH_ENABLED", None)
                else:
                    os.environ["ICARE_TEST_AUTH_ENABLED"] = flag
                with make_client() as client:
                    response = client.post(
                        URL, json={"username": "TY00001", "password": "TY00001"}
                    )
                self.assertEqual(response.status_code, 404)

    def test_valid_credentials_return_synthetic_profile_and_test_token(self):
        with patch.dict(os.environ, {
            "ICARE_TEST_AUTH_ENABLED": "1",
            "ICARE_TEST_SESSION_SECRET": TEST_SECRET,
            "RESERVATION_SESSION_SECRET": "",
        }), patch("app.auth.authenticate_db_user", new_callable=AsyncMock) as db_auth, patch(
            "app.auth.issue_employee_token"
        ) as issue_employee_token, make_client() as client:
            for username in ("TY00000", "TY00001", "TY20000"):
                with self.subTest(username=username):
                    response = client.post(URL, json={"username": username, "password": username})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.headers["Cache-Control"], "no-store")
                    payload = response.json()
                    token = payload.pop("access_token")
                    self.assertTrue(token.startswith(f"test-v1.{username.lower()}."))
                    self.assertEqual(payload, {
                        "gid": username,
                        "team": "ICARE-TESTER",
                        "shift_type": "THAI-OMB",
                        "token_type": "bearer",
                    })
                    employee = client.get("/employee", headers={"Authorization": f"Bearer {token}"})
                    self.assertEqual(employee.status_code, 200)
                    self.assertEqual(employee.json(), {"gid": username.lower()})
            db_auth.assert_not_awaited()
            issue_employee_token.assert_not_called()

    def test_test_token_is_rejected_when_disabled_expired_or_tampered(self):
        with patch.dict(os.environ, {
            "ICARE_TEST_AUTH_ENABLED": "1",
            "ICARE_TEST_SESSION_SECRET": TEST_SECRET,
            "RESERVATION_SESSION_SECRET": TEST_SECRET,
        }), make_client() as client:
            with patch("app.session.time.time", return_value=100):
                login = client.post(URL, json={"username": "TY00001", "password": "TY00001"})
                token = login.json()["access_token"]
                tampered = token.replace(".ty00001.", ".ty00002.")
                for invalid in (tampered, token.replace("test-v1.", "v1.", 1)):
                    response = client.get("/employee", headers={"Authorization": f"Bearer {invalid}"})
                    self.assertEqual(response.status_code, 401)
                with patch.dict(os.environ, {"ICARE_TEST_AUTH_ENABLED": "0"}):
                    response = client.get("/employee", headers={"Authorization": f"Bearer {token}"})
                    self.assertEqual(response.status_code, 401)
            with patch("app.session.time.time", return_value=3700):
                response = client.get("/employee", headers={"Authorization": f"Bearer {token}"})
                self.assertEqual(response.status_code, 401)

    def test_test_login_requires_its_own_secret(self):
        with patch.dict(os.environ, {
            "ICARE_TEST_AUTH_ENABLED": "1",
            "ICARE_TEST_SESSION_SECRET": "",
            "RESERVATION_SESSION_SECRET": TEST_SECRET,
        }), make_client() as client:
            response = client.post(URL, json={"username": "TY00001", "password": "TY00001"})
            self.assertEqual(response.status_code, 503)

    def test_invalid_credentials_are_rejected(self):
        with patch.dict(os.environ, {"ICARE_TEST_AUTH_ENABLED": "1"}), make_client() as client:
            for username, password in (
                ("TY20001", "TY20001"),
                ("TY99999", "TY99999"),
                ("ty00001", "ty00001"),
                ("TY0001", "TY0001"),
                ("TY000001", "TY000001"),
                ("TY００００１", "TY００００１"),
                ("TY00001 ", "TY00001 "),
                ("TY00001", "TY00002"),
            ):
                with self.subTest(username=username, password=password):
                    response = client.post(URL, json={"username": username, "password": password})
                    self.assertEqual(response.status_code, 401)
                    self.assertEqual(response.json(), {"detail": "Invalid username or password"})
