import fnmatch
import os
import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError

from app.dashboard import setup_dashboard
from app.middleware_request_counter import setup_request_counter


class FakeRedis:
    def __init__(self):
        prefix = "icare:test:host:"
        suffix = ":metric:request_count:route:"
        self.counts = {
            f"{prefix}10.7.120.100{suffix}/api/quotas:2027-03-02T00": "3",
            f"{prefix}10.7.120.100{suffix}/api/quotas:2027-03-02T01": "5",
            f"{prefix}10.7.120.119{suffix}/api/quotas:2027-03-02T00": "7",
            f"{prefix}10.7.120.110{suffix}/route:detail:2027-03-02T04": "4",
            f"{prefix}10.7.120.119{suffix}/expired:2027-03-02T04": None,
            f"{prefix}10.7.120.119{suffix}/midnight:2027-03-01T23": "9",
            f"{prefix}10.7.120.119{suffix}/too-old:2027-02-23T23": "100",
            f"{prefix}10.7.120.119{suffix}/invalid-hour:2027-03-02T99": "100",
            f"icare:other:host:10.7.120.119{suffix}/wrong-app:2027-03-02T00": "100",
            **{
                f"{prefix}{host}{suffix}/blocked-host:2027-03-02T00": "100"
                for host in ("10.7.120.99", "10.7.120.120", "10.7.121.100", "10.7.120.1190", "alpha")
            },
        }
        self.offline = False
        self.scan_calls = 0

    async def scan_iter(self, *, match, count):
        self.scan_calls += 1
        if self.offline:
            raise ConnectionError("Redis down")
        for key in self.counts:
            if fnmatch.fnmatchcase(key, match):
                yield key
        first = next(iter(self.counts))
        if fnmatch.fnmatchcase(first, match):
            yield first

    async def mget(self, keys):
        return [self.counts[key] for key in keys]

    async def get(self, key):
        return self.counts.get(key)

    async def aclose(self):
        pass


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.redis = FakeRedis()
        self.app = FastAPI()
        with (
            patch("app.middleware_request_counter.redis.Redis", return_value=self.redis),
            patch.dict("os.environ", {"DASHBOARD_ENABLED": "1", "REQUEST_COUNTER_HOST": "10.7.120.100"}),
        ):
            setup_request_counter(self.app, "test")
            setup_dashboard(self.app, "test")
        self.connection = AsyncMock()
        pool = MagicMock()
        pool.acquire.return_value.__aenter__.return_value = self.connection
        self.app.state.database_pool = pool
        self.connection.fetch.return_value = [
            dict(id=1, name="<Cafe>", quota_type="RESTAURANT", total=10, reserved=10, remaining=0, is_active=True),
            dict(id=2, name="Menu item", quota_type="MAIN", total=20, reserved=19, remaining=1, is_active=True),
            dict(id=3, name="Old menu", quota_type="MAIN", total=0, reserved=0, remaining=0, is_active=False),
        ]
        self.enterContext(
            patch("app.dashboard.utc_now", return_value=datetime(2027, 3, 2, 1, tzinfo=timezone.utc))
        )
        self.client = self.enterContext(TestClient(self.app))

    def test_page_combines_utc_hours_and_hosts_and_escapes_quota_names(self):
        response = self.client.get("/dashboard?event_code=OTHER")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        for text in (
            "RD2027", "Daily API traffic", "Reservation quotas", "/route:detail",
            "<strong>19</strong>", '<td class="number">15</td>', "No retained data", "78.9%",
            "10.7.120.100–10.7.120.119", "<dd>28</dd>",
            "&lt;Cafe&gt;", "Sold out", "Low capacity", "Inactive", "Last refreshed:",
        ):
            self.assertIn(text, response.text)
        for text in ("/wrong-app", "/blocked-host", "/expired", "/invalid-hour", "/too-old", "<Cafe>", "OTHER"):
            self.assertNotIn(text, response.text)
        self.assertEqual(self.connection.fetch.await_args.args[1], "RD2027")
        self.assertIn("htmx.min.js", response.text)

    def test_traffic_fragment_selects_previous_day_without_fetching_quotas(self):
        response = self.client.get("/dashboard/traffic?day=2027-03-01", headers={"HX-Request": "true"})

        self.assertEqual(response.status_code, 200)
        self.assertIn("Routes · 2027-03-01 UTC", response.text)
        self.assertIn("<code>/midnight</code>", response.text)
        self.assertNotIn("<code>/api/quotas</code>", response.text)
        self.assertNotIn("<html", response.text)
        self.connection.fetch.assert_not_awaited()

    def test_traffic_includes_test_host_only_on_test_instance(self):
        key = "icare:test:host:KORLWH000847:metric:request_count:route:/test-host:2027-03-02T00"
        self.redis.counts[key] = "6"

        response = self.client.get("/dashboard/traffic")
        self.assertNotIn("KORLWH000847", response.text)
        self.assertNotIn("/test-host", response.text)

        self.app.state.request_counter_host = "KORLWH000847"
        response = self.client.get("/dashboard/traffic")
        self.assertIn("KORLWH000847", response.text)
        self.assertIn("/test-host", response.text)
        self.assertIn("<strong>25</strong>", response.text)

    def test_quota_fragment_reads_updated_counts_without_scanning_redis(self):
        self.connection.fetch.return_value[0].update(reserved=8, remaining=2)

        response = self.client.get("/dashboard/quotas")

        self.assertIn('<td class="number">2</td>', response.text)
        self.assertNotIn('<span class="badge sold-out">', response.text)
        self.assertNotIn("Daily API traffic", response.text)
        self.assertEqual(self.redis.scan_calls, 0)

    def test_quota_status_filter_only_shows_matching_rows(self):
        response = self.client.get("/dashboard/quotas?quota_filter=low")

        self.assertIn("Showing 1 of 3 quota options", response.text)
        self.assertIn("Menu item", response.text)
        self.assertNotIn("&lt;Cafe&gt;", response.text)
        self.assertNotIn("Old menu", response.text)
        self.assertIn("No quotas match this filter.", self.client.get("/dashboard/quotas?quota_filter=available").text)

    def test_standalone_event_quotas_distinguish_unset_zero_and_negative_values(self):
        self.connection.fetch.return_value = [
            dict(name="Lunch pool", quota_type="CAPACITY_POOL", capacity=None, reserved=3,
                 remaining=None, is_active=False),
            dict(name="Closed counter", quota_type="PICKUP", capacity=0, reserved=1,
                 remaining=-1, is_active=True),
        ]

        response = self.client.get("/dashboard/reservation-quotas?event_code=OTHER")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.connection.fetch.await_args.args[1], "KRD2027")
        self.assertEqual(self.redis.scan_calls, 0)
        for text in (
            "Shared pools", "Lunch pool", "Inactive", "Last updated:", "Refresh now",
            '<td class="number">Not set</td>', '<td class="number">—</td>',
            '<td class="number">0</td>', '<td class="number">-1</td>',
        ):
            self.assertIn(text, response.text)
        self.assertNotIn("OTHER", response.text)

    def test_pickup_round_snapshot_preserves_group_order_and_unresolved_rows(self):
        self.connection.fetch.return_value = [
            dict(pickup_id=10, pickup_name="<West>", name="Zebra", quota_type="MAIN",
                 capacity=5, reserved=2, remaining=3, is_provisional=True),
            dict(pickup_id=10, pickup_name="<West>", name="Apple", quota_type="MAIN",
                 capacity=5, reserved=0, remaining=5, is_provisional=False),
            dict(pickup_id=20, pickup_name="East", name=None, quota_type="MAIN",
                 capacity=0, reserved=0, remaining=0, is_provisional=False),
            dict(pickup_id=None, pickup_name=None, name="Lunch pool", quota_type="CAPACITY_POOL",
                 capacity=0, reserved=0, remaining=0, is_provisional=False),
        ]

        response = self.client.get("/dashboard/reservation-quotas/pickup-rounds?fragment=true")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertNotIn("<html", response.text)
        self.assertEqual(response.text.count("&lt;West&gt;"), 1)
        labels = ["&lt;West&gt;", "Zebra", "Apple", "East", "Unknown quota", "Unknown pickup"]
        positions = [response.text.index(label) for label in labels]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("Provisional", response.text)

    def test_quota_refresh_distinguishes_empty_results_from_database_failure(self):
        path = "/dashboard/reservation-quotas?fragment=true"
        self.connection.fetch.return_value = []
        empty = self.client.get(path)
        self.assertEqual(empty.status_code, 200)
        self.assertIn("No quotas found for KRD2027.", empty.text)

        self.connection.fetch.side_effect = TimeoutError
        failed = self.client.get(path)
        self.assertEqual(failed.status_code, 503)
        self.assertNotIn("No quotas found", failed.text)
        initial = self.client.get("/dashboard/reservation-quotas")
        self.assertEqual(initial.status_code, 503)
        self.assertIn("Couldn’t refresh quotas.", initial.text)

    def test_counter_uses_explicit_host_ip(self):
        response = self.client.get("/metrics/requests?route=/api/quotas&date=2027-03-02T00")

        self.assertEqual(response.json()["redis_count"], 3)
        self.assertIn(":host:10.7.120.100:", response.json()["key"])

    def test_redis_outage_does_not_hide_quotas(self):
        self.redis.offline = True

        response = self.client.get("/dashboard")

        self.assertIn("Traffic data is unavailable", response.text)
        self.assertNotIn("No retained data", response.text)
        self.assertIn("Sold out", response.text)

    def test_database_outage_does_not_hide_traffic(self):
        self.connection.fetch.side_effect = TimeoutError

        response = self.client.get("/dashboard")

        self.assertIn("Quota data is unavailable", response.text)
        self.assertIn("<strong>19</strong>", response.text)

    def test_dashboard_assets_are_local(self):
        self.assertEqual(self.client.get("/dashboard/assets/htmx.min.js").status_code, 200)
        self.assertEqual(self.client.get("/dashboard/assets/dashboard.css").status_code, 200)

    def test_dashboard_is_enabled_by_default(self):
        default_app = FastAPI()
        with patch.dict(os.environ):
            os.environ.pop("DASHBOARD_ENABLED", None)
            setup_dashboard(default_app, "test")
        with TestClient(default_app) as client:
            self.assertEqual(client.get("/dashboard/assets/htmx.min.js").status_code, 200)

    def test_dashboard_can_be_disabled(self):
        disabled = FastAPI()
        with patch.dict("os.environ", {"DASHBOARD_ENABLED": "0"}):
            setup_dashboard(disabled, "test")
        with TestClient(disabled) as client:
            for path in (
                "/dashboard", "/dashboard/traffic", "/dashboard/quotas", "/dashboard/assets/htmx.min.js",
                "/dashboard/reservation-quotas", "/dashboard/reservation-quotas/pickup-rounds",
            ):
                self.assertEqual(client.get(path).status_code, 404)
