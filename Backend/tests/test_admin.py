import csv
import io
import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.admin import CSV_COLUMNS, UNBOOKED_CSV_COLUMNS, setup_admin
from app.session import issue_employee_token


class AdminTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.env = {
            "ADMIN_ENABLED": "1",
            "ICARE_ADMIN_GIDS": "admin01",
            "RESERVATION_SESSION_SECRET": "test-secret-for-admin-csv-tests-32bytes",
        }
        self.enterContext(patch.dict("os.environ", self.env, clear=False))
        setup_admin(self.app)

        self.connection = AsyncMock()
        tx = MagicMock()
        tx.__aenter__ = AsyncMock(return_value=None)
        tx.__aexit__ = AsyncMock(return_value=None)
        self.connection.transaction = MagicMock(return_value=tx)

        pool = MagicMock()
        acquire_cm = MagicMock()
        acquire_cm.__aenter__ = AsyncMock(return_value=self.connection)
        acquire_cm.__aexit__ = AsyncMock(return_value=None)
        pool.acquire.return_value = acquire_cm
        self.app.state.database_pool = pool

        self.client = self.enterContext(TestClient(self.app))
        self.admin_token = issue_employee_token("admin01")
        self.user_token = issue_employee_token("user01")

    def test_admin_page_contains_export_csv_button_in_band(self):
        response = self.client.get("/admin")
        self.assertEqual(response.status_code, 200)
        body = response.text
        band_start = body.index('<section class="band" id="band"')
        band_end = body.index("</section>", body.index('<section class="attention"', band_start))
        band_html = body[band_start:band_end]
        self.assertIn('id="export-csv">↓ Download Bookings<', band_html)
        self.assertIn('id="export-unbooked-csv">↓ Download Unbooked<', band_html)

    def test_export_csv_requires_admin_auth(self):
        unauth = self.client.get("/admin/api/reservations.csv?event_code=KRD2027")
        self.assertEqual(unauth.status_code, 401)

        forbidden = self.client.get(
            "/admin/api/reservations.csv?event_code=KRD2027",
            headers={"Authorization": f"Bearer {self.user_token}"},
        )
        self.assertEqual(forbidden.status_code, 403)

    def test_export_csv_streams_utf8_bom_and_formats_rows(self):
        self.connection.fetch.return_value = [
            {
                "id": 101,
                "event_code": "KRD2027",
                "employee_gid": "123456",
                "name": "สมชาย ใจดี",
                "department": "=ENG",
                "mail": "somchai@example.com",
                "restaurant": "ครัวไทย",
                "food_set": "เซต A",
                "pickup": "11:30 - 12:00",
                "status": "REDEEMED",
                "redeemed_at": datetime(2027, 3, 2, 5, 0, tzinfo=timezone.utc),
                "travel_in_mode": "COMPANY_BUS",
                "travel_out_mode": "SELF",
                "travel_snapshot": {
                    "inbound": {"routeCode": "R1", "stopCode": "S1", "tripCode": "T1"},
                },
                "photo_consent": True,
                "version": 2,
                "created_at": datetime(2027, 3, 1, 1, 30, tzinfo=timezone.utc),
                "updated_at": datetime(2027, 3, 2, 5, 0, tzinfo=timezone.utc),
            }
        ]

        response = self.client.get(
            "/admin/api/reservations.csv?event_code=KRD2027",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "text/csv; charset=utf-8")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertIn('attachment; filename="reservations-KRD2027-', response.headers["content-disposition"])
        self.assertTrue(response.content.startswith(b"\xef\xbb\xbf"))

        rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))
        self.assertEqual(tuple(rows[0]), CSV_COLUMNS)
        self.assertEqual(len(rows), 2)
        record = dict(zip(rows[0], rows[1]))
        self.assertEqual(record["id"], "101")
        self.assertEqual(record["name"], "สมชาย ใจดี")
        self.assertEqual(record["department"], "'=ENG")
        self.assertEqual(record["restaurant"], "ครัวไทย")
        self.assertEqual(record["food_set"], "เซต A")
        self.assertEqual(record["pickup"], "11:30 - 12:00")
        self.assertEqual(record["status"], "REDEEMED")
        self.assertEqual(record["bus_in_route"], "R1")
        self.assertEqual(record["bus_in_stop"], "S1")
        self.assertEqual(record["bus_in_trip"], "T1")
        self.assertEqual(record["bus_out_route"], "")
        self.assertEqual(record["photo_consent"], "true")
        self.assertEqual(record["redeemed_at"], "2027-03-02T12:00:00+07:00")

    def test_export_csv_sanitizes_event_code_in_filename(self):
        self.connection.fetch.return_value = []
        response = self.client.get(
            "/admin/api/reservations.csv?event_code=KRD%202027%2Ftest",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('attachment; filename="reservations-KRD_2027_test-', response.headers["content-disposition"])

    def test_export_unbooked_csv_requires_admin_auth(self):
        unauth = self.client.get("/admin/api/unbooked-employees.csv?event_code=KRD2027")
        self.assertEqual(unauth.status_code, 401)

        forbidden = self.client.get(
            "/admin/api/unbooked-employees.csv?event_code=KRD2027",
            headers={"Authorization": f"Bearer {self.user_token}"},
        )
        self.assertEqual(forbidden.status_code, 403)

    def test_export_unbooked_csv_returns_gid_and_team(self):
        self.connection.fetch.return_value = [
            {"gid": "111111", "team": "TEAM A"},
            {"gid": "222222", "team": None},
            {"gid": "333333", "team": "=TEAM"},
        ]
        response = self.client.get(
            "/admin/api/unbooked-employees.csv?event_code=KRD2027",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "text/csv; charset=utf-8")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertIn('attachment; filename="unbooked-employees-KRD2027-', response.headers["content-disposition"])
        self.assertTrue(response.content.startswith(b"\xef\xbb\xbf"))

        rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))
        self.assertEqual(tuple(rows[0]), UNBOOKED_CSV_COLUMNS)
        self.assertEqual(
            rows[1:],
            [
                ["111111", "TEAM A"],
                ["222222", ""],
                ["333333", "'=TEAM"],
            ],
        )


if __name__ == "__main__":
    unittest.main()
