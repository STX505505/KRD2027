import asyncio
import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import asyncpg
import httpx
from fastapi.testclient import TestClient

from app.reservations import CANCEL_LIMIT_DETAIL, write_transaction
from app.session import issue_employee_token
from main import app


SECRET = "test-only-reservation-session-secret"
URL = "/api/reservations"
EVENT = {"event_code": "EVENT"}
LOOKUP = {**EVENT, "employee_gid": "alice"}
SELECTION = {"restaurant_id": 1, "food_set_id": 2, "pickup_id": 5}
BUS_TRIP = {"routeCode": "office-1", "stopCode": "office-1-s10", "tripCode": "BUS-IN-0700"}
TEST_DSN = os.getenv("RESERVATION_TEST_DATABASE_URL")


def bearer(employee):
    return {"Authorization": f"Bearer {issue_employee_token(employee)}"}


class ReservationAPITests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict("os.environ", {
            "RESERVATION_SESSION_SECRET": SECRET, "DATABASE_URL": "",
        }))
        self.client = self.enterContext(TestClient(app))
        self.pool = MagicMock()
        self.connection = AsyncMock()
        self.pool.acquire.return_value.__aenter__.return_value = self.connection
        app.state.database_pool = self.pool
        self.addCleanup(setattr, app.state, "database_pool", None)

    def test_invalid_credentials_do_not_use_the_pool(self):
        with patch("app.session.time.time", return_value=1):
            expired = bearer("alice")
        for headers in ({}, expired, {"Authorization": "Bearer " + "a" * 200}):
            response = self.client.get(URL, params=LOOKUP, headers=headers)
            self.assertEqual(response.status_code, 401)
        self.pool.acquire.assert_not_called()

    def test_login_token_scopes_lookup_and_hides_coupon(self):
        profile = {"gid": "Alice", "team": None, "shift_type": None}
        with patch("app.auth.authenticate_db_user", new_callable=AsyncMock, return_value=profile):
            login = self.client.post("/api/authenticate", json={"username": "alice", "password": "test"})
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.headers["Cache-Control"], "no-store")
        self.connection.fetchrow.return_value = {
            "id": 7, "employee_gid": "alice", "status": "CONFIRMED", "redeemed_at": None,
            "coupon_token": "private",
            "event_code": "EVENT", "employee_snapshot": "{}", "travel_in_mode": "SELF", "travel_out_mode": "SELF",
            "travel_snapshot": "{}", "version": 1,
            "created_at": datetime.now(timezone.utc), "updated_at": datetime.now(timezone.utc),
            **{key: json.dumps({"id": i, "name": key})
               for i, key in ((1, "restaurant"), (2, "food_set"), (5, "pickup"))},
        }
        response = self.client.get(
            URL, params=LOOKUP, headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(self.connection.fetchrow.call_args.args[1:], ("EVENT", "alice"))
        self.assertEqual(response.json()["restaurant"], {"id": 1, "name": "restaurant"})
        self.assertNotIn("bus_route", response.json())
        self.assertNotIn("coupon_token", response.json())

    def test_lookup_returns_extra_coupon_statuses(self):
        redeemed_at = datetime(2026, 12, 18, 8, 15, tzinfo=timezone.utc)
        self.connection.fetchrow.return_value = {
            "id": 7, "employee_gid": "alice", "status": "CONFIRMED", "redeemed_at": None,
            "coupon_token": "private",
            "snack_status": "R", "snack_redeemed_at": None,
            "crispy_status": "Y", "crispy_redeemed_at": redeemed_at,
            "fun_status": None, "fun_redeemed_at": None,
            "event_code": "EVENT", "employee_snapshot": "{}", "travel_in_mode": "SELF", "travel_out_mode": "SELF",
            "travel_snapshot": "{}", "version": 1,
            "created_at": datetime.now(timezone.utc), "updated_at": datetime.now(timezone.utc),
            **{key: json.dumps({"id": i, "name": key})
               for i, key in ((1, "restaurant"), (2, "food_set"), (5, "pickup"))},
        }
        response = self.client.get(URL, params=LOOKUP, headers=bearer("alice"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["snack_status"], "R")
        self.assertIsNone(body["snack_redeemed_at"])
        self.assertEqual(body["crispy_status"], "Y")
        self.assertEqual(body["crispy_redeemed_at"], "2026-12-18T08:15:00Z")
        self.assertIsNone(body["fun_status"])
        self.assertIsNone(body["fun_redeemed_at"])

    def test_admission_limit_and_database_timeout(self):
        app.state.reservation_in_flight = app.state.reservation_limit
        response = self.client.get(URL, params=LOOKUP, headers=bearer("alice"))
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.headers["Retry-After"], "1")
        self.pool.acquire.assert_not_called()
        app.state.reservation_in_flight = 0
        self.connection.fetchrow.side_effect = asyncpg.LockNotAvailableError
        response = self.client.get(URL, params=LOOKUP, headers=bearer("alice"))
        self.assertEqual(response.status_code, 503)
        self.assertEqual(app.state.reservation_in_flight, 0)

    def test_booking_requires_matching_employee_gid(self):
        for method, path in (("POST", URL), ("PUT", f"{URL}/42")):
            for selection, code in ((SELECTION, 422), ({**SELECTION, "employee_gid": "bob"}, 403)):
                response = self.client.request(
                    method, path, params=EVENT, headers=bearer("alice"), json=selection,
                )
                self.assertEqual(response.status_code, code)
        self.connection.execute.assert_not_awaited()

    def test_lookup_and_cancel_require_matching_employee_gid(self):
        for method, path in (("GET", URL), ("GET", f"{URL}/me/coupon"), ("DELETE", f"{URL}/42")):
            for params, code in ((EVENT, 422), ({**EVENT, "employee_gid": "bob"}, 403)):
                response = self.client.request(method, path, params=params, headers=bearer("alice"))
                self.assertEqual(response.status_code, code)
        self.connection.fetchrow.assert_not_awaited()

    def _tx(self):
        tx = MagicMock()
        tx.__aenter__ = AsyncMock(return_value=None)
        tx.__aexit__ = AsyncMock(return_value=False)
        self.connection.transaction = MagicMock(return_value=tx)

    def _reservation_row(self, **overrides):
        now = datetime(2026, 12, 18, 8, 15, tzinfo=timezone.utc)
        row = {
            "id": 1, "event_code": "EVENT", "employee_gid": "505505", "employee_snapshot": "{}",
            "status": "CONFIRMED", "redeemed_at": None,
            "snack_status": None, "snack_redeemed_at": None,
            "crispy_status": None, "crispy_redeemed_at": None,
            "fun_status": None, "fun_redeemed_at": None,
            "travel_in_mode": "SELF", "travel_out_mode": "SELF", "travel_snapshot": "{}",
            "photo_consent": None,
            "version": 2, "created_at": now, "updated_at": now,
            "restaurant": json.dumps({"id": 1, "name": "Rising Together"}),
            "food_set": json.dumps({"id": 15, "name": "SET G1"}),
            "pickup": json.dumps({"id": 31, "name": "12:30-13:30"}),
        }
        row.update(overrides)
        return row

    def test_redeem_main_coupon_allows_any_authenticated_user(self):
        self._tx()
        redeemed_at = datetime(2026, 12, 18, 8, 15, tzinfo=timezone.utc)
        self.connection.fetchrow.side_effect = [
            {
                "id": 1, "employee_gid": "505505", "status": "CONFIRMED", "redeemed_at": None,
                "restaurant_id": 1, "food_set_id": 15, "pickup_id": 31,
                "snack_status": None, "crispy_status": None, "fun_status": None,
            },
            self._reservation_row(status="REDEEMED", redeemed_at=redeemed_at),
        ]
        payload = {
            "id": 1,
            "employee_gid": "505505",
            "restaurant": {"id": 1, "name": "Rising Together"},
            "food_set": {"id": 15, "name": "SET G1"},
            "pickup": {"id": 31, "name": "12:30-13:30"},
        }
        response = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"), json=payload,
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["id"], 1)
        self.assertEqual(body["employee_gid"], "505505")
        self.assertEqual(body["status"], "REDEEMED")
        self.assertEqual(body["redeemed_at"], "2026-12-18T08:15:00Z")
        update_sql = self.connection.execute.await_args_list[-1].args[0]
        self.assertIn("SET redeemed_at = now()", update_sql)

    def test_redeem_main_coupon_rejects_mismatched_selection(self):
        self._tx()
        self.connection.fetchrow.return_value = {
            "id": 1, "employee_gid": "505505", "status": "CONFIRMED", "redeemed_at": None,
            "restaurant_id": 1, "food_set_id": 99, "pickup_id": 31,
            "snack_status": None, "crispy_status": None, "fun_status": None,
        }
        payload = {
            "id": 1,
            "employee_gid": "505505",
            "restaurant": {"id": 1, "name": "Rising Together"},
            "food_set": {"id": 15, "name": "SET G1"},
            "pickup": {"id": 31, "name": "12:30-13:30"},
        }
        response = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"), json=payload,
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"], "Reservation details do not match")

    def test_redeem_extra_coupons_update_expected_columns(self):
        redeemed_at = datetime(2026, 12, 18, 8, 15, tzinfo=timezone.utc)
        cases = (
            ("fill", "117", "snack_status", "snack_redeemed_at"),
            ("crisp", "118", "crispy_status", "crispy_redeemed_at"),
            ("game", "119", "fun_status", "fun_redeemed_at"),
        )
        for coupon_type, code, status_col, redeemed_col in cases:
            with self.subTest(coupon_type=coupon_type):
                self._tx()
                self.connection.execute.reset_mock()
                self.connection.fetchrow.side_effect = [
                    {
                        "id": 1, "employee_gid": "505505", "status": "CONFIRMED",
                        "redeemed_at": redeemed_at,
                        "restaurant_id": 1, "food_set_id": 15, "pickup_id": 31,
                        "snack_status": "R", "crispy_status": "R", "fun_status": "R",
                    },
                    self._reservation_row(
                        status="REDEEMED",
                        redeemed_at=redeemed_at,
                        **{status_col: "Y", redeemed_col: redeemed_at},
                    ),
                ]
                response = self.client.post(
                    "/api/coupons/redeem",
                    params=EVENT,
                    headers=bearer("scanner"),
                    json={"id": 1, "employee_gid": "505505", "coupon": {"type": coupon_type, "code": code}},
                )
                self.assertEqual(response.status_code, 200, response.text)
                body = response.json()
                self.assertEqual(body[status_col], "Y")
                self.assertEqual(body[redeemed_col], "2026-12-18T08:15:00Z")
                update_sql = self.connection.execute.await_args_list[-1].args[0]
                self.assertIn(f"SET {status_col} = 'Y', {redeemed_col} = now()", update_sql)

    def test_redeem_extra_coupon_rejects_closed_or_already_used_or_invalid_code(self):
        # Closed (NULL) -> 409
        self._tx()
        self.connection.fetchrow.return_value = {
            "id": 1, "employee_gid": "505505", "status": "CONFIRMED", "redeemed_at": None,
            "restaurant_id": 1, "food_set_id": 15, "pickup_id": 31,
            "snack_status": None, "crispy_status": None, "fun_status": None,
        }
        closed = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"),
            json={"id": 1, "employee_gid": "505505", "coupon": {"type": "fill", "code": "117"}},
        )
        self.assertEqual(closed.status_code, 409)

        # Already redeemed (Y) -> 409
        self.connection.fetchrow.return_value = {
            "id": 1, "employee_gid": "505505", "status": "CONFIRMED", "redeemed_at": None,
            "restaurant_id": 1, "food_set_id": 15, "pickup_id": 31,
            "snack_status": "Y", "crispy_status": None, "fun_status": None,
        }
        used = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"),
            json={"id": 1, "employee_gid": "505505", "coupon": {"type": "fill", "code": "117"}},
        )
        self.assertEqual(used.status_code, 409)

        # Wrong code for type -> 422
        bad_code = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"),
            json={"id": 1, "employee_gid": "505505", "coupon": {"type": "fill", "code": "118"}},
        )
        self.assertEqual(bad_code.status_code, 422)

        # Legacy coupon_token payload -> 422
        legacy = self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer("scanner"),
            json={"employee_gid": "505505", "coupon_token": "test"},
        )
        self.assertEqual(legacy.status_code, 422)

        # Missing auth -> 401
        unauth = self.client.post(
            "/api/coupons/redeem", params=EVENT,
            json={"id": 1, "employee_gid": "505505", "coupon": {"type": "fill", "code": "117"}},
        )
        self.assertEqual(unauth.status_code, 401)

    def test_cancel_blocked_when_previous_cancelled_reservation_exists(self):
        tx = MagicMock()
        tx.__aenter__ = AsyncMock(return_value=None)
        tx.__aexit__ = AsyncMock(return_value=False)
        self.connection.transaction = MagicMock(return_value=tx)
        self.connection.fetchrow.return_value = {
            "id": 99, "status": "CONFIRMED", "redeemed_at": None,
            "restaurant_id": 1, "food_set_id": 2, "pickup_id": 5,
            "event_quotas_reserved": True, "serving_rounds_reserved": True,
        }
        self.connection.fetchval.return_value = True

        response = self.client.delete(f"{URL}/99", params=LOOKUP, headers=bearer("alice"))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"], CANCEL_LIMIT_DETAIL)
        self.connection.fetch.assert_not_awaited()

    def test_rebooking_after_one_cancel_succeeds_and_rejects_after_limit(self):
        tx = MagicMock()
        tx.__aenter__ = AsyncMock(return_value=None)
        tx.__aexit__ = AsyncMock(return_value=False)
        self.connection.transaction = MagicMock(return_value=tx)

        # Two prior cancelled rows exceed MAX_CANCELLATIONS -> 409.
        self.connection.fetch.return_value = [
            {"id": 2, "status": "CANCELLED"},
            {"id": 1, "status": "CANCELLED"},
        ]
        blocked = self.client.post(
            URL, params=EVENT, headers=bearer("alice"), json={**SELECTION, "employee_gid": "alice"},
        )
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json()["detail"], CANCEL_LIMIT_DETAIL)

        # One prior cancelled row -> allowed to insert a new CONFIRMED booking (201).
        now = datetime.now(timezone.utc)
        self.connection.fetch.side_effect = [
            [{"id": 1, "status": "CANCELLED"}],
            [
                {"id": 1, "quota_type": "RESTAURANT", "parent_id": None, "is_active": True},
                {"id": 2, "quota_type": "FOOD_SET", "parent_id": 1, "is_active": True},
                {"id": 5, "quota_type": "PICKUP", "parent_id": None, "is_active": True},
            ],
            [{"id": 1}, {"id": 2}, {"id": 5}],
            [
                {"id": 11, "quota_id": 2, "quota_type": "FOOD_SET", "pickup_id": 5},
            ],
            [{"id": 11}],
        ]
        self.connection.fetchrow.return_value = {
            "id": 2, "event_code": "EVENT", "employee_gid": "alice", "employee_snapshot": "{}",
            "status": "CONFIRMED", "redeemed_at": None, "coupon_token": "new-coupon",
            "travel_in_mode": "SELF", "travel_out_mode": "SELF", "travel_snapshot": "{}",
            "version": 1, "created_at": now, "updated_at": now,
            **{key: json.dumps({"id": i, "name": key})
               for i, key in ((1, "restaurant"), (2, "food_set"), (5, "pickup"))},
        }
        rebooked = self.client.post(
            URL, params=EVENT, headers=bearer("alice"), json={**SELECTION, "employee_gid": "alice"},
        )
        self.assertEqual(rebooked.status_code, 201, rebooked.text)
        self.assertEqual(rebooked.json()["id"], 2)
        self.assertEqual(rebooked.json()["food_set"], {"id": 2, "name": "food_set"})
        self.assertEqual(rebooked.json()["coupon_token"], "new-coupon")

    def test_rejects_legacy_main_side_dessert_fields_and_decrements_on_cancel(self):
        legacy = self.client.post(
            URL, params=EVENT, headers=bearer("alice"),
            json={"employee_gid": "alice", "restaurant_id": 1, "main_id": 2, "side_id": 3, "dessert_id": 4, "pickup_id": 5},
        )
        self.assertEqual(legacy.status_code, 422)

        tx = MagicMock()
        tx.__aenter__ = AsyncMock(return_value=None)
        tx.__aexit__ = AsyncMock(return_value=False)
        self.connection.transaction = MagicMock(return_value=tx)
        self.connection.fetchrow.return_value = {
            "id": 99, "status": "CONFIRMED", "redeemed_at": None,
            "restaurant_id": 1, "food_set_id": 2, "pickup_id": 5,
            "event_quotas_reserved": True, "serving_rounds_reserved": True,
        }
        self.connection.fetchval.return_value = False
        self.connection.fetch.side_effect = [
            [
                {"id": 1, "quota_type": "RESTAURANT", "parent_id": None, "is_active": True},
                {"id": 2, "quota_type": "FOOD_SET", "parent_id": 1, "is_active": True},
                {"id": 5, "quota_type": "PICKUP", "parent_id": None, "is_active": True},
            ],
            [{"id": 1}, {"id": 2}, {"id": 5}],
            [{"id": 11, "quota_id": 2, "quota_type": "FOOD_SET", "pickup_id": 5}],
            [{"id": 11}],
        ]

        cancelled = self.client.delete(f"{URL}/99", params=LOOKUP, headers=bearer("alice"))
        self.assertEqual(cancelled.status_code, 204)
        decrement_quotas_call = self.connection.fetch.await_args_list[1].args
        self.assertEqual(decrement_quotas_call[1:], ("EVENT", [1, 2, 5]))
        decrement_rounds_call = self.connection.fetch.await_args_list[3].args
        self.assertEqual(decrement_rounds_call[1:], ("EVENT", [2], ["FOOD_SET"], [5]))

    def test_admin_summarize_recounts_food_set_without_drift(self):
        from app.admin import summarize

        quotas = [
            {"id": 1, "name": "Cafe", "quota_type": "RESTAURANT", "parent_id": None, "total": 10, "reserved": 1, "is_active": True},
            {"id": 2, "name": "Set A", "quota_type": "FOOD_SET", "parent_id": 1, "total": 10, "reserved": 1, "is_active": True},
            {"id": 5, "name": "Noon", "quota_type": "PICKUP", "parent_id": None, "total": 10, "reserved": 1, "is_active": True},
        ]
        rounds = [
            {"id": 11, "quota_id": 2, "quota_type": "FOOD_SET", "pickup_id": 5, "pickup_type": "PICKUP", "capacity": 10, "reserved": 1, "is_provisional": False},
        ]
        holdings = [{
            "id": 1, "employee_gid": "alice", "status": "CONFIRMED", "redeemed": False,
            "restaurant_id": 1, "food_set_id": 2, "pickup_id": 5,
            "event_quotas_reserved": True, "serving_rounds_reserved": True,
            "travel_in_mode": "SELF", "travel_out_mode": "SELF", "travel_snapshot": "{}",
            "photo_consent": True, "created_at": datetime.now(timezone.utc),
        }]
        summary = summarize("EVENT", [{"event_code": "EVENT", "quotas": 3}], quotas, rounds, holdings, {})
        self.assertEqual(summary["checks"], [])
        self.assertEqual([q["recount"] for q in summary["quotas"]], [1, 1, 1])
        self.assertEqual(summary["rounds"][0]["recount"], 1)


@unittest.skipUnless(TEST_DSN, "set RESERVATION_TEST_DATABASE_URL to run PostgreSQL tests")
class ReservationPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.enterContext(patch.dict("os.environ", {"RESERVATION_SESSION_SECRET": SECRET}))
        schema = f"reservation_test_{uuid4().hex}"
        self.admin = await asyncpg.connect(TEST_DSN)
        self.addAsyncCleanup(self.admin.close)
        await self.admin.execute(f"CREATE SCHEMA {schema}")
        self.addAsyncCleanup(self.admin.execute, f"DROP SCHEMA {schema} CASCADE")
        await self.admin.execute(f"SET search_path TO {schema}")
        await self.admin.execute("""
            CREATE TABLE quotas (
                id integer PRIMARY KEY, event_code text NOT NULL, quota_type text NOT NULL,
                name text NOT NULL, total integer, reserved integer NOT NULL DEFAULT 0,
                is_active boolean NOT NULL DEFAULT true
            )
        """)
        migration = Path(__file__).resolve().parents[1] / "migrations" / "001_reservations.sql"
        await self.admin.execute(migration.read_text(encoding="utf-8"))
        await self.admin.execute("""
            ALTER TABLE reservations
                DROP COLUMN main_id,
                DROP COLUMN side_id,
                DROP COLUMN dessert_id,
                ADD COLUMN food_set_id bigint NOT NULL,
                ADD FOREIGN KEY (event_code, food_set_id) REFERENCES quotas (event_code, id)
        """)
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "002_reservation_serving_rounds.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "004_reservation_schema_compatibility.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "005_reservation_travel_and_tracking.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "006_reservation_employee_snapshot.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "008_allow_rebooking_after_cancel.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "009_reservation_photo_consent.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute(
            Path(__file__).resolve().parents[1]
            .joinpath("migrations", "011_reservation_extra_coupons.sql")
            .read_text(encoding="utf-8")
        )
        await self.admin.execute("""
            INSERT INTO quotas (id, event_code, quota_type, name, total, parent_id)
            VALUES (1, 'EVENT', 'RESTAURANT', 'Cafe', 8, NULL),
                   (2, 'EVENT', 'FOOD_SET', 'Set A', 8, 1),
                   (5, 'EVENT', 'PICKUP', 'Noon', 1, NULL),
                   (6, 'EVENT', 'BUS', 'North', 8, NULL),
                   (7, 'EVENT', 'FOOD_SET', 'Set B', 0, 1),
                   (8, 'OTHER', 'PICKUP', 'Noon', 8, NULL),
                   (9, 'EVENT', 'PICKUP', 'Afternoon', 8, NULL)
        """)
        await self.admin.execute("""
            CREATE TABLE serving_round_quotas (
                id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                event_code text NOT NULL,
                quota_id bigint NOT NULL,
                quota_type text NOT NULL,
                pickup_id bigint NOT NULL,
                pickup_type text NOT NULL,
                capacity integer NOT NULL,
                is_provisional boolean NOT NULL DEFAULT false,
                metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
                reserved integer NOT NULL DEFAULT 0,
                UNIQUE (event_code, quota_id, quota_type, pickup_id)
            )
        """)
        await self.admin.execute("""
            INSERT INTO serving_round_quotas
                (event_code, quota_id, quota_type, pickup_id, pickup_type, capacity)
            VALUES ('EVENT', 2, 'FOOD_SET', 5, 'PICKUP', 8),
                   ('EVENT', 2, 'FOOD_SET', 9, 'PICKUP', 8)
        """)
        pool = await asyncpg.create_pool(
            TEST_DSN, min_size=4, max_size=4, server_settings={"search_path": schema},
        )
        self.addAsyncCleanup(pool.close)
        app.state.database_pool = pool
        app.state.reservation_limit = 32
        app.state.reservation_in_flight = 0
        self.addCleanup(setattr, app.state, "database_pool", None)
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver",
        ))

    async def request(self, method, employee, id=None, **kwargs):
        params = dict(EVENT)
        if method in ("POST", "PUT"):
            kwargs["json"] = {"employee_gid": employee.upper(), **kwargs["json"]}
        else:
            params["employee_gid"] = employee.upper()
        return await self.client.request(
            method, URL if id is None else f"{URL}/{id}", params=params,
            headers=bearer(employee), **kwargs,
        )

    async def counters(self):
        return [
            row["reserved"]
            for row in await self.admin.fetch(
                "SELECT reserved FROM quotas WHERE id <= 9 ORDER BY id"
            )
        ]

    async def serving_round_counters(self):
        return [
            row["reserved"]
            for row in await self.admin.fetch(
                "SELECT reserved FROM serving_round_quotas WHERE quota_id < 10 ORDER BY quota_id, pickup_id"
            )
        ]

    async def serving_round_counter(self, quota_id, pickup_id):
        return await self.admin.fetchval(
            """
            SELECT reserved FROM serving_round_quotas
            WHERE event_code = 'EVENT' AND quota_id = $1 AND pickup_id = $2
            """,
            quota_id,
            pickup_id,
        )

    async def coupon(self, employee):
        return await self.client.get(
            f"{URL}/me/coupon", params={**EVENT, "employee_gid": employee}, headers=bearer(employee),
        )

    async def redeem_main(self, reservation, *, actor="scanner"):
        payload = {
            "id": reservation["id"],
            "employee_gid": reservation["employee_gid"],
            "restaurant": reservation["restaurant"],
            "food_set": reservation["food_set"],
            "pickup": reservation["pickup"],
        }
        return await self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer(actor), json=payload,
        )

    async def redeem_extra(self, reservation, coupon_type, code, *, actor="scanner"):
        payload = {
            "id": reservation["id"],
            "employee_gid": reservation["employee_gid"],
            "coupon": {"type": coupon_type, "code": code},
        }
        return await self.client.post(
            "/api/coupons/redeem", params=EVENT, headers=bearer(actor), json=payload,
        )

    async def test_coupon_redeems_once_for_main_and_extra_coupons(self):
        self.assertEqual((await self.coupon("alice")).status_code, 404)
        created = (await self.request("POST", "alice", json=SELECTION)).json()
        id, token = created["id"], created["coupon_token"]
        coupon = await self.coupon("alice")
        self.assertEqual(coupon.status_code, 200)
        self.assertEqual(coupon.json(), {
            "reservation_id": id, "employee_gid": "alice", "coupon_token": token,
            "status": "CONFIRMED", "redeemed_at": None,
        })
        wrong_gid = {**created, "employee_gid": "bob"}
        self.assertEqual((await self.redeem_main(wrong_gid)).status_code, 404)

        attempts = await asyncio.gather(*(self.redeem_main(created) for _ in range(3)))
        self.assertEqual(sorted(response.status_code for response in attempts), [200, 409, 409])
        redeemed = next(response.json() for response in attempts if response.status_code == 200)
        self.assertEqual(redeemed["status"], "REDEEMED")
        self.assertIsNotNone(redeemed["redeemed_at"])
        self.assertEqual((await self.coupon("alice")).json()["status"], "REDEEMED")
        self.assertEqual((await self.request("DELETE", "alice", id)).status_code, 409)
        self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])

        # Extra coupons: closed until released to 'R', then redeem once each.
        self.assertEqual((await self.redeem_extra(created, "fill", "117")).status_code, 409)
        await self.admin.execute(
            "UPDATE reservations SET snack_status = 'R', crispy_status = 'R', fun_status = 'R' WHERE id = $1",
            id,
        )
        for coupon_type, code, status_col, redeemed_col in (
            ("fill", "117", "snack_status", "snack_redeemed_at"),
            ("crisp", "118", "crispy_status", "crispy_redeemed_at"),
            ("game", "119", "fun_status", "fun_redeemed_at"),
        ):
            first = await self.redeem_extra(created, coupon_type, code)
            self.assertEqual(first.status_code, 200, first.text)
            self.assertEqual(first.json()[status_col], "Y")
            self.assertIsNotNone(first.json()[redeemed_col])
            self.assertEqual((await self.redeem_extra(created, coupon_type, code)).status_code, 409)

    async def test_existing_event_schema_supports_reservation_and_redemption(self):
        await self.admin.execute("""
            ALTER TABLE reservations
                ALTER COLUMN coupon_token TYPE uuid USING coupon_token::uuid,
                ALTER COLUMN coupon_token DROP NOT NULL,
                ALTER COLUMN restaurant_id DROP NOT NULL,
                ALTER COLUMN food_set_id DROP NOT NULL,
                ALTER COLUMN pickup_id DROP NOT NULL,
                DROP CONSTRAINT reservations_status_check,
                ADD CHECK (status IN ('CONFIRMED', 'CANCELLED', 'DECLINED')),
                ADD CHECK (redeemed_at IS NULL OR status = 'CONFIRMED'),
                ADD CHECK (
                    status <> 'CONFIRMED'
                    OR (travel_in_mode IS NOT NULL AND travel_out_mode IS NOT NULL)
                );
        """)
        self.assertFalse(await self.admin.fetchval("""
            SELECT EXISTS (
                SELECT FROM pg_attribute WHERE attrelid = 'reservations'::regclass
                  AND attname = 'bus_route_id' AND NOT attisdropped
            )
        """))
        employee_snapshot = {"shift": "A", "is_mock": False}
        payload = {**SELECTION, "employee_snapshot": employee_snapshot}
        created = await self.request("POST", "alice", json=payload)
        self.assertEqual(created.status_code, 201, created.text)
        id, token = created.json()["id"], created.json()["coupon_token"]
        self.assertNotIn("bus_route", created.json())
        self.assertEqual(created.json()["travel_in_mode"], "SELF")
        self.assertEqual(created.json()["employee_snapshot"], employee_snapshot)
        self.assertEqual((await self.request("POST", "alice", json=payload)).status_code, 200)

        snapshot = {"inbound": BUS_TRIP}
        changed = await self.request(
            "PUT", "alice", id,
            json={**SELECTION, "travel_in_mode": "COMPANY_BUS", "travel_snapshot": snapshot},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()["travel_snapshot"], snapshot)
        self.assertEqual(changed.json()["employee_snapshot"], employee_snapshot)
        travel = await self.admin.fetchrow("SELECT travel_in_mode, travel_out_mode FROM reservations")
        self.assertEqual(tuple(travel), ("COMPANY_BUS", "SELF"))

        self.assertEqual((await self.redeem_main({**changed.json(), "id": 999999})).status_code, 404)
        redeemed = await self.redeem_main(changed.json())
        self.assertEqual(redeemed.status_code, 200, redeemed.text)
        self.assertEqual(redeemed.json()["status"], "REDEEMED")
        fetched = (await self.request("GET", "alice")).json()
        self.assertEqual(fetched["status"], "REDEEMED")
        self.assertEqual(fetched["employee_snapshot"], employee_snapshot)

    async def test_imported_reservations_preserve_travel_and_only_release_tracked_quotas(self):
        await self.admin.execute("""
            INSERT INTO reservations (
                event_code, employee_gid, restaurant_id, food_set_id,
                pickup_id, status, coupon_token, travel_in_mode, travel_out_mode, travel_snapshot
            ) VALUES ('EVENT', 'sample', 1, 2, 5, 'CONFIRMED', 'sample-coupon',
                      'COMPANY_BUS', 'PRIVATE_CAR', $1)
        """, json.dumps({"inbound": BUS_TRIP}))
        row = (await self.request("GET", "sample")).json()
        self.assertEqual(row["travel_snapshot"], {"inbound": BUS_TRIP})
        self.assertEqual(row["travel_out_mode"], "PRIVATE_CAR")

        changed = await self.request(
            "PUT", "sample", row["id"], json={**SELECTION, "travel_out_mode": "CARPOOL"},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()["travel_snapshot"], {"inbound": BUS_TRIP})
        self.assertEqual(changed.json()["version"], 2)
        self.assertEqual(await self.counters(), [0] * 7)
        cancelled = await self.request("DELETE", "sample", row["id"])
        self.assertEqual(cancelled.status_code, 204, cancelled.text)
        self.assertEqual(await self.counters(), [0] * 7)

    async def test_declined_reservation_is_visible_without_selections_or_coupon(self):
        await self.admin.execute("""
            ALTER TABLE reservations DROP CONSTRAINT reservations_status_check,
                ALTER COLUMN coupon_token DROP NOT NULL,
                ALTER COLUMN restaurant_id DROP NOT NULL,
                ALTER COLUMN food_set_id DROP NOT NULL,
                ALTER COLUMN pickup_id DROP NOT NULL;
            INSERT INTO reservations (event_code, employee_gid, status)
            VALUES ('EVENT', 'sample', 'DECLINED');
        """)
        response = await self.request("GET", "sample")
        self.assertEqual(response.status_code, 200, response.text)
        row = response.json()
        self.assertEqual(row["status"], "DECLINED")
        self.assertIsNone(row["restaurant"])
        self.assertIsNone(row["travel_in_mode"])
        self.assertEqual((await self.coupon("sample")).status_code, 404)
        self.assertEqual((await self.request("DELETE", "sample", row["id"])).status_code, 409)

    async def test_cancel_and_redeem_cannot_both_succeed(self):
        created = await self.request("POST", "alice", json=SELECTION)
        cancel, redeem = await asyncio.gather(
            self.request("DELETE", "alice", created.json()["id"]),
            self.redeem_main(created.json()),
        )
        if cancel.status_code == 204:
            self.assertEqual(redeem.status_code, 409)
            self.assertEqual((await self.coupon("alice")).status_code, 409)
            self.assertEqual(await self.counters(), [0] * 7)
        else:
            self.assertEqual((cancel.status_code, redeem.status_code), (409, 200))
            self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])

    async def test_same_employee_and_last_slot_races(self):
        @asynccontextmanager
        async def allow_lock_contention(connection):
            async with write_transaction(connection):
                # Exercise the booking race without turning slow test hosts into a timeout test.
                await connection.execute("SET LOCAL lock_timeout = '10s'; SET LOCAL statement_timeout = '12s'")
                yield

        self.enterContext(patch("app.reservations.write_transaction", allow_lock_contention))
        results = await asyncio.gather(*(
            self.request("POST", "alice", json=SELECTION) for _ in range(4)
        ))
        self.assertEqual(sorted(r.status_code for r in results), [200, 200, 200, 201])
        self.assertEqual(len({r.json()["coupon_token"] for r in results}), 1)
        self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])

        id = results[0].json()["id"]
        results = await asyncio.gather(*(self.request("DELETE", "alice", id) for _ in range(4)))
        self.assertEqual([r.status_code for r in results], [204] * 4)
        self.assertEqual(await self.counters(), [0] * 7)
        cancelled = await self.request("GET", "alice")
        self.assertEqual(cancelled.json()["status"], "CANCELLED")

        # Match the test pool size so this exercises row-lock contention, not
        # the separate pool admission timeout on slow test hosts.
        results = await asyncio.gather(*(
            self.request("POST", f"employee{i}", json=SELECTION) for i in range(4)
        ))
        self.assertEqual(sorted(r.status_code for r in results), [201, 409, 409, 409])
        self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])

    async def test_cancel_once_rebook_once_and_block_second_cancel(self):
        first = await self.request("POST", "alice", json=SELECTION)
        self.assertEqual(first.status_code, 201, first.text)
        first_id = first.json()["id"]
        first_token = first.json()["coupon_token"]

        self.assertEqual((await self.request("DELETE", "alice", first_id)).status_code, 204)
        self.assertEqual(await self.counters(), [0] * 7)
        self.assertEqual(await self.serving_round_counters(), [0, 0])

        # Re-booking once after a cancellation is allowed with a new id and coupon.
        second = await self.request("POST", "alice", json={**SELECTION, "pickup_id": 9})
        self.assertEqual(second.status_code, 201, second.text)
        second_id = second.json()["id"]
        second_token = second.json()["coupon_token"]
        self.assertNotEqual(second_id, first_id)
        self.assertNotEqual(second_token, first_token)
        self.assertEqual(await self.counters(), [1, 1, 0, 0, 0, 0, 1])
        self.assertEqual(await self.serving_round_counters(), [0, 1])

        # GET reservation and GET coupon return the new active booking, not the cancelled one.
        current = await self.request("GET", "alice")
        self.assertEqual(current.status_code, 200)
        self.assertEqual(current.json()["id"], second_id)
        self.assertEqual(current.json()["status"], "CONFIRMED")
        coupon = await self.coupon("alice")
        self.assertEqual(coupon.status_code, 200)
        self.assertEqual(coupon.json()["reservation_id"], second_id)
        self.assertEqual(coupon.json()["coupon_token"], second_token)

        # Old cancelled coupon cannot be redeemed.
        self.assertEqual((await self.redeem_main(first.json())).status_code, 409)

        # Cancelling the re-booked reservation is blocked because a CANCELLED row already exists.
        blocked = await self.request("DELETE", "alice", second_id)
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json()["detail"], CANCEL_LIMIT_DETAIL)
        self.assertEqual(await self.counters(), [1, 1, 0, 0, 0, 0, 1])
        self.assertEqual(await self.serving_round_counters(), [0, 1])

        # Repeating DELETE on the already-cancelled first reservation stays idempotent (204).
        self.assertEqual((await self.request("DELETE", "alice", first_id)).status_code, 204)

    async def test_photo_consent_is_stored_replayed_and_updated(self):
        invalid = await self.request("POST", "alice", json={**SELECTION, "photo_consent": "yes"})
        self.assertEqual(invalid.status_code, 422)

        payload = {**SELECTION, "pickup_id": 9, "photo_consent": True}
        created = await self.request("POST", "alice", json=payload)
        self.assertEqual(created.status_code, 201, created.text)
        self.assertIs(created.json()["photo_consent"], True)
        id = created.json()["id"]

        fetched = await self.request("GET", "alice")
        self.assertEqual(fetched.status_code, 200)
        self.assertIs(fetched.json()["photo_consent"], True)

        self.assertEqual((await self.request("POST", "alice", json=payload)).status_code, 200)
        self.assertEqual(
            (await self.request("POST", "alice", json={**payload, "photo_consent": False})).status_code,
            409,
        )

        # Omitting photo_consent in PUT preserves the stored value.
        preserved = await self.request("PUT", "alice", id, json={**SELECTION, "pickup_id": 9})
        self.assertEqual(preserved.status_code, 200, preserved.text)
        self.assertIs(preserved.json()["photo_consent"], True)
        self.assertEqual(preserved.json()["version"], 1)

        # Explicitly changing photo_consent updates the row and increments version.
        updated = await self.request(
            "PUT", "alice", id, json={**SELECTION, "pickup_id": 9, "photo_consent": False},
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertIs(updated.json()["photo_consent"], False)
        self.assertEqual(updated.json()["version"], 2)

        # Omitting photo_consent in POST defaults to null.
        bob = await self.request("POST", "bob", json={**SELECTION, "pickup_id": 9})
        self.assertEqual(bob.status_code, 201, bob.text)
        self.assertIsNone(bob.json()["photo_consent"])

    async def test_create_increments_serving_rounds_once_and_cancel_releases_them(self):
        created = await self.request("POST", "alice", json=SELECTION)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(await self.serving_round_counters(), [1, 0])

        replay = await self.request("POST", "alice", json=SELECTION)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(await self.serving_round_counters(), [1, 0])

        cancelled = await self.request("DELETE", "alice", created.json()["id"])
        self.assertEqual(cancelled.status_code, 204)
        self.assertEqual(await self.serving_round_counters(), [0, 0])

    async def test_changing_pickup_moves_serving_round_counters(self):
        created = await self.request("POST", "alice", json=SELECTION)
        changed = await self.request(
            "PUT", "alice", created.json()["id"], json={**SELECTION, "pickup_id": 9}
        )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(await self.serving_round_counters(), [0, 1])

    async def test_sold_out_serving_round_rolls_back_quota_reservation(self):
        await self.admin.execute("""
            UPDATE serving_round_quotas SET capacity = 0
            WHERE event_code = 'EVENT' AND quota_id = 2 AND pickup_id = 5
        """)

        response = await self.request("POST", "alice", json=SELECTION)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(await self.counters(), [0] * 7)
        self.assertEqual(await self.serving_round_counters(), [0, 0])

    async def test_concurrent_bookings_cannot_overfill_a_serving_round(self):
        await self.admin.execute("""
            UPDATE serving_round_quotas SET capacity = 1
            WHERE event_code = 'EVENT' AND quota_id = 2 AND pickup_id = 5
        """)

        results = await asyncio.gather(*(
            self.request("POST", f"employee{i}", json=SELECTION) for i in range(4)
        ))

        self.assertEqual(sorted(response.status_code for response in results), [201, 409, 409, 409])
        self.assertEqual(await self.serving_round_counter(2, 5), 1)
        self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])

    async def test_missing_serving_round_configuration_rejects_booking(self):
        await self.admin.execute("""
            DELETE FROM serving_round_quotas
            WHERE event_code = 'EVENT' AND quota_id = 2 AND pickup_id = 5
        """)

        response = await self.request("POST", "alice", json=SELECTION)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(await self.counters(), [0] * 7)
        self.assertEqual(await self.serving_round_counters(), [0])

    async def test_cancelling_legacy_reservation_does_not_touch_new_counters(self):
        await self.admin.execute("""
            UPDATE quotas SET reserved = 1 WHERE id IN (1, 2, 5);
            INSERT INTO reservations (
                event_code, employee_gid, restaurant_id, food_set_id,
                pickup_id, status, coupon_token, event_quotas_reserved
            ) VALUES ('EVENT', 'legacy', 1, 2, 5, 'CONFIRMED', 'legacy-token', TRUE)
        """)
        reservation_id = await self.admin.fetchval(
            "SELECT id FROM reservations WHERE employee_gid = 'legacy'"
        )

        response = await self.request("DELETE", "legacy", reservation_id)

        self.assertEqual(response.status_code, 204)
        self.assertEqual(await self.counters(), [0] * 7)
        self.assertEqual(await self.serving_round_counters(), [0, 0])

    async def test_edit_rollback_and_ownership(self):
        created = await self.request("POST", "alice", json=SELECTION)
        self.assertEqual(created.status_code, 201)
        id = created.json()["id"]
        self.assertEqual((await self.request("DELETE", "bob", id)).status_code, 404)
        self.assertEqual((await self.request(
            "PUT", "alice", id, json={**SELECTION, "pickup_id": 8},
        )).status_code, 422)
        self.assertEqual((await self.request(
            "PUT", "alice", id, json={**SELECTION, "food_set_id": 7, "travel_in_mode": "PRIVATE_CAR"},
        )).status_code, 409)
        self.assertEqual(await self.counters(), [1, 1, 1, 0, 0, 0, 0])
        changed = await self.request("PUT", "alice", id, json={
            **SELECTION, "pickup_id": 9, "travel_in_mode": "PRIVATE_CAR",
        })
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.json()["travel_in_mode"], "PRIVATE_CAR")
        self.assertEqual(await self.counters(), [1, 1, 0, 0, 0, 0, 1])
        self.assertEqual(await self.serving_round_counters(), [0, 1])

        await self.admin.execute("UPDATE reservations SET redeemed_at = now() WHERE id = $1", id)
        self.assertEqual((await self.request("PUT", "alice", id, json=SELECTION)).status_code, 409)
        self.assertEqual((await self.request("DELETE", "alice", id)).status_code, 409)
        self.assertEqual(await self.counters(), [1, 1, 0, 0, 0, 0, 1])
