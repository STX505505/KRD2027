import json
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from main import app


class CatalogTests(unittest.TestCase):
    def setUp(self):
        environment = patch.dict("os.environ", {"DATABASE_URL": ""})
        environment.start()
        self.addCleanup(environment.stop)
        self.client = self.enterContext(TestClient(app))
        self.connection = AsyncMock()
        self.pool = MagicMock()
        self.pool.acquire.return_value.__aenter__.return_value = self.connection
        app.state.database_pool = self.pool
        # The mocked pool is not owned by the app's startup handler.
        self.addCleanup(setattr, app.state, "database_pool", None)

    def test_quotas_include_inactive_rows_quota_type_and_metadata(self):
        quota = {
            "id": 4,
            "name": "Gift",
            "quota_type": "GIFT",
            "total": 10,
            "reserved": 3,
            "remaining": 7,
            "is_active": False,
            "metadata": {"label": "Gift"},
        }
        self.connection.fetch.return_value = [{**quota, "metadata": '{"label": "Gift"}'}]

        response = self.client.get("/api/quotas", params={"event_code": "EVENT"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [quota])
        query, event_code, name = self.connection.fetch.await_args.args
        self.assertEqual((event_code, name), ("EVENT", None))
        self.assertIn("WHERE event_code = $1", query)
        self.assertIn("COALESCE(total, 0) AS total", query)
        self.assertIn("COALESCE(total, 0) - reserved AS remaining", query)
        self.assertIn("is_active, metadata", query)
        self.assertNotIn("is_active = TRUE", query)

    def test_null_quota_total_defaults_to_zero(self):
        quota = {
            "id": 4,
            "name": "Gift",
            "quota_type": "GIFT",
            "total": 0,
            "reserved": 0,
            "remaining": 0,
            "is_active": True,
            "metadata": None,
        }
        self.connection.fetch.return_value = [quota]

        response = self.client.get("/api/quotas", params={"event_code": "EVENT"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [quota])
        query = self.connection.fetch.await_args.args[0]
        self.assertIn("COALESCE(total, 0) AS total", query)
        self.assertIn("COALESCE(total, 0) - reserved AS remaining", query)

    def test_quotas_search_by_literal_name_substring(self):
        self.connection.fetch.return_value = []

        response = self.client.get(
            "/api/quotas", params={"event_code": "EVENT", "name": "  Gift%_  "}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        query, event_code, name = self.connection.fetch.await_args.args
        self.assertEqual((event_code, name), ("EVENT", "Gift%_"))
        self.assertIn("strpos(lower(name), lower($2)) > 0", query)

    def test_serving_round_quotas_include_capacity_and_metadata(self):
        serving_round_quota = {
            "id": 8,
            "quota_id": 4,
            "quota_type": "FOOD_SET",
            "pickup_id": 2,
            "pickup_type": "PICKUP",
            "capacity": 50,
            "reserved": 12,
            "remaining": 38,
            "is_provisional": False,
            "metadata": {"round": 1},
            "quota": {
                "id": 4,
                "name": "ข้าวหน้าเนื้อ",
                "quota_type": "FOOD_SET",
                "total": 100,
                "reserved": 20,
                "remaining": 80,
                "is_active": True,
                "metadata": {"label": "Food set"},
            },
            "pool_members": [],
        }
        self.connection.fetch.return_value = [
            {
                **serving_round_quota,
                "metadata": '{"round": 1}',
                "quota": json.dumps(serving_round_quota["quota"]),
                "pool_members": "[]",
            }
        ]

        response = self.client.get(
            "/api/serving-round-quotas", params={"event_code": "EVENT"}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [serving_round_quota])
        query, event_code, pickup_id, parent_id = self.connection.fetch.await_args.args
        self.assertEqual((event_code, pickup_id, parent_id), ("EVENT", None, None))
        self.assertIn("FROM serving_round_quotas", query)
        self.assertIn("sr.capacity - sr.reserved AS remaining", query)
        self.assertIn("WHERE sr.event_code = $1", query)
        self.assertIn("pickup_id = $2", query)
        self.assertIn(
            "LEFT JOIN quotas AS q ON q.event_code = sr.event_code AND q.id = sr.quota_id",
            query,
        )

    def test_serving_round_quotas_keep_unmatched_quota_when_filtered(self):
        serving_round_quota = {
            "id": 9,
            "quota_id": 8,
            "quota_type": "FOOD_SET",
            "pickup_id": 37,
            "pickup_type": "PICKUP",
            "capacity": 50,
            "reserved": 12,
            "remaining": 38,
            "is_provisional": False,
            "metadata": None,
            "quota": None,
            "pool_members": [],
        }
        self.connection.fetch.return_value = [{**serving_round_quota, "pool_members": "[]"}]

        response = self.client.get(
            "/api/serving-round-quotas",
            params={"event_code": "EVENT", "pickup_id": 37},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [serving_round_quota])
        query, event_code, pickup_id, parent_id = self.connection.fetch.await_args.args
        self.assertEqual((event_code, pickup_id, parent_id), ("EVENT", 37, None))
        self.assertIn("pickup_id = $2", query)

    def test_serving_round_quotas_filter_by_linked_quota_parent(self):
        self.connection.fetch.return_value = []
        for pickup_id in (None, 37):
            with self.subTest(pickup_id=pickup_id):
                params = {"event_code": "EVENT", "parent_id": 1}
                if pickup_id is not None:
                    params["pickup_id"] = pickup_id

                response = self.client.get("/api/serving-round-quotas", params=params)

                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), [])
                query, *args = self.connection.fetch.await_args.args
                self.assertEqual(args, ["EVENT", pickup_id, 1])
                self.assertIn("AND ($3::bigint IS NULL OR q.parent_id = $3)", query)
                self.assertNotIn("capacity_pool_id", query)

    def test_restaurants_include_sold_out(self):
        restaurant = {
            "id": 5,
            "name": "Cafe",
            "total": 10,
            "reserved": 10,
            "remaining": 0,
            "is_active": True,
        }
        self.connection.fetch.return_value = [restaurant]

        response = self.client.get("/api/restaurants?event_code=EVENT")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [restaurant])
        query, event_code = self.connection.fetch.await_args.args
        self.assertEqual(event_code, "EVENT")
        self.assertIn("WHERE event_code = $1", query)
        self.assertIn("COALESCE(total, 0) - reserved AS remaining", query)
        self.assertIn("quota_type = 'RESTAURANT'", query)
        self.assertIn("is_active = TRUE", query)

    def test_menu_lookup_is_scoped_to_event_and_restaurant(self):
        menu = [{"id": 11, "name": "Soup"}]
        self.connection.fetch.return_value = menu

        response = self.client.get("/api/restaurants/5/menu?event_code=EVENT")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), menu)
        query, event_code, restaurant_id = self.connection.fetch.await_args.args
        self.assertEqual((event_code, restaurant_id), ("EVENT", 5))
        self.assertIn("q.event_code = $1", query)
        self.assertIn("q.id = $2", query)
        self.assertIn("q.is_active = TRUE", query)

    def test_existing_restaurant_without_menu_returns_empty_list(self):
        self.connection.fetch.return_value = [{"id": None, "name": None}]
        response = self.client.get("/api/restaurants/5/menu?event_code=EVENT")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_missing_restaurant_returns_not_found(self):
        self.connection.fetch.return_value = []
        response = self.client.get("/api/restaurants/5/menu?event_code=OTHER")
        self.assertEqual(response.status_code, 404)

    def test_empty_catalog_lists(self):
        self.connection.fetch.return_value = []
        for path in (
            "/api/quotas",
            "/api/serving-round-quotas",
            "/api/restaurants",
        ):
            with self.subTest(path=path):
                response = self.client.get(path, params={"event_code": "EVENT"})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), [])

    def test_invalid_inputs(self):
        for url in (
            "/api/quotas",
            "/api/quotas?event_code=EVENT&name=",
            "/api/quotas?event_code=EVENT&name=%20",
            "/api/serving-round-quotas",
            "/api/serving-round-quotas?event_code=EVENT&pickup_id=0",
            "/api/serving-round-quotas?event_code=EVENT&parent_id=0",
            "/api/serving-round-quotas?event_code=EVENT&parent_id=9223372036854775808",
            "/api/restaurants?event_code=%20",
            "/api/restaurants/0/menu?event_code=EVENT",
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 422)
        self.connection.fetch.assert_not_awaited()

    def test_database_timeout_returns_service_unavailable(self):
        self.connection.fetch.side_effect = TimeoutError
        response = self.client.get("/api/quotas?event_code=EVENT")
        self.assertEqual(response.status_code, 503)

    def test_missing_database_does_not_affect_health(self):
        app.state.database_pool = None
        self.assertEqual(self.client.get("/api/quotas?event_code=EVENT").status_code, 503)
        self.assertEqual(self.client.get("/health").status_code, 200)
