import io
import json
import unittest
from contextlib import chdir, redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import client


class ClientTests(unittest.TestCase):
    def test_no_arguments_prints_help_without_prompting(self):
        output = io.StringIO()
        with (
            patch("sys.argv", ["client.py"]),
            patch("builtins.input", side_effect=AssertionError),
            patch("client.urlopen") as urlopen,
            redirect_stdout(output),
        ):
            self.assertEqual(client.main(), 0)
        self.assertIn("usage:", output.getvalue())
        self.assertIn("--quotas", output.getvalue())
        urlopen.assert_not_called()

    def run_client(self, *args):
        with (
            patch("sys.argv", ["client.py", *args]),
            patch("client.urlopen") as urlopen,
            redirect_stdout(io.StringIO()),
        ):
            response = urlopen.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = b"[]"
            self.assertEqual(client.main(), 0)
            urlopen.assert_called_once()
        return urlopen.call_args.args[0]

    def test_catalog_requests_do_not_prompt_for_credentials(self):
        for args, path in (
            (["--quotas"], "/api/quotas"),
            (["--serving-round-quotas"], "/api/serving-round-quotas"),
            (["--restaurants"], "/api/restaurants"),
            (["--menu", "5"], "/api/restaurants/5/menu"),
        ):
            with (
                self.subTest(args=args),
                patch("builtins.input", side_effect=AssertionError),
                patch("client.getpass.getpass", side_effect=AssertionError),
            ):
                request = self.run_client(*args, "--event-code", "Event A+B&")
                url = urlsplit(request.full_url)
                self.assertEqual(request.get_method(), "GET")
                self.assertIsNone(request.data)
                self.assertEqual(url.path, path)
                self.assertEqual(parse_qs(url.query), {"event_code": ["Event A+B&"]})

    def test_custom_url_preserves_other_query_parameters(self):
        request = self.run_client(
            "--quotas", "--event-code", "NEW",
            "--url", "https://example.test/api/quotas?event_code=OLD&other=1",
        )
        url = urlsplit(request.full_url)
        self.assertEqual(url.netloc, "example.test")
        self.assertEqual(parse_qs(url.query), {"other": ["1"], "event_code": ["NEW"]})

    def test_invalid_catalog_arguments_do_not_send_a_request(self):
        for args in (
            ["--quotas"],
            ["--menu", "0", "--event-code", "EVENT"],
            ["--search-user", "--restaurants", "--event-code", "EVENT"],
        ):
            with (
                self.subTest(args=args),
                patch("sys.argv", ["client.py", *args]),
                patch("client.urlopen") as urlopen,
                redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit) as error,
            ):
                client.main()
            self.assertEqual(error.exception.code, 2)
            urlopen.assert_not_called()

    def test_existing_ad_actions_still_post(self):
        with patch("client.getpass.getpass", return_value="password") as getpass:
            search = self.run_client("--search-user", "--username", "123")
            getpass.assert_not_called()
            auth = self.run_client("--username", "123")
            getpass.assert_called_once()
        self.assertEqual(search.get_method(), "POST")
        self.assertTrue(search.full_url.endswith("/api/search-user"))
        self.assertEqual(json.loads(search.data), {"username": "123"})
        self.assertEqual(auth.get_method(), "POST")
        self.assertTrue(auth.full_url.endswith("/api/authenticate"))
        self.assertEqual(json.loads(auth.data), {"username": "123", "password": "password"})

    def test_ad_login_prints_full_response_including_token(self):
        payload = {
            "gid": "Alice",
            "name": "Alice Example",
            "mail": "alice@example.test",
            "department": "Engineering",
            "stxshiftcode": "THAI-OMB",
            "role": "Engineer",
            "manager": "Example Manager",
            "l": "Korat Thailand",
            "access_token": "example-token",
            "token_type": "bearer",
        }
        output = io.StringIO()
        with (
            patch("sys.argv", ["client.py", "--username", "Alice"]),
            patch("client.getpass.getpass", return_value="password"),
            patch("client.urlopen") as urlopen,
            redirect_stdout(output),
        ):
            response = urlopen.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = json.dumps(payload).encode("utf-8")
            self.assertEqual(client.main(), 0)
        status, body = output.getvalue().split("\n", 1)
        self.assertEqual(status, "HTTP 200")
        self.assertEqual(json.loads(body), payload)

    def test_reservation_requests(self):
        selections = (
            "--restaurant-id", "1", "--food-set-id", "2", "--pickup-id", "5",
        )
        body = {
            "restaurant_id": 1, "food_set_id": 2,
            "pickup_id": 5, "employee_gid": "alice",
        }
        snapshot = {"inbound": {"routeCode": "office-1", "stopCode": "s10", "tripCode": "BUS-IN-0700"}}
        for args, method, path, expected in (
            (("--reservation",), "GET", "/api/reservations", None),
            (("--create-reservation", *selections), "POST", "/api/reservations", body),
            (("--create-reservation", *selections, "--employee-snapshot", '{"shift":"A","is_mock":false}'),
             "POST", "/api/reservations", {**body, "employee_snapshot": {"shift": "A", "is_mock": False}}),
            (("--change-reservation", "42", *selections, "--travel-in-mode", "COMPANY_BUS",
              "--travel-out-mode", "SELF", "--travel-snapshot", json.dumps(snapshot)),
             "PUT", "/api/reservations/42", {**body, "travel_in_mode": "COMPANY_BUS",
                                            "travel_out_mode": "SELF", "travel_snapshot": snapshot}),
            (("--cancel-reservation", "42"), "DELETE", "/api/reservations/42", None),
        ):
            with (
                self.subTest(method=method),
                patch.dict("os.environ", {"ICARE_ACCESS_TOKEN": "token"}),
                patch("client.getpass.getpass", side_effect=AssertionError),
            ):
                request = self.run_client(*args, "--event-code", "Event A+B", "--employee-gid", "alice")
                self.assertEqual(request.get_method(), method)
                url = urlsplit(request.full_url)
                self.assertEqual(url.path, path)
                query = {"event_code": ["Event A+B"]}
                if method in ("GET", "DELETE"):
                    query["employee_gid"] = ["alice"]
                self.assertEqual(parse_qs(url.query), query)
                self.assertEqual(request.get_header("Authorization"), "Bearer token")
                self.assertEqual(json.loads(request.data) if request.data else None, expected)

    def test_reservation_prompts_for_token(self):
        with (
            patch.dict("os.environ", {"ICARE_ACCESS_TOKEN": ""}),
            patch("client.getpass.getpass", return_value="pasted-token") as prompt,
        ):
            request = self.run_client("--reservation", "--event-code", "EVENT", "--employee-gid", "alice")
        prompt.assert_called_once_with("Reservation access token: ")
        self.assertEqual(request.get_header("Authorization"), "Bearer pasted-token")

    def test_create_reservation_reads_request_body_from_input_json(self):
        body = {
            "employee_gid": "alice", "restaurant_id": 1, "food_set_id": 2,
            "pickup_id": 5, "employee_snapshot": {"shift": "กะ A", "is_mock": False},
            "travel_out_mode": "CARPOOL",
        }
        with (
            TemporaryDirectory() as directory,
            chdir(directory),
            patch.dict("os.environ", {"ICARE_ACCESS_TOKEN": "token"}),
        ):
            Path("input.json").write_text(json.dumps(body, ensure_ascii=False), encoding="utf-8-sig")
            request = self.run_client("--create-reservation", "--event-code", "KRD2027")
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(urlsplit(request.full_url).path, "/api/reservations")
        self.assertEqual(parse_qs(urlsplit(request.full_url).query), {"event_code": ["KRD2027"]})
        self.assertEqual(request.get_header("Authorization"), "Bearer token")
        self.assertEqual(json.loads(request.data), body)

    def test_create_reservation_rejects_invalid_input_file_before_prompting(self):
        for contents, message in ((None, "could not read input.json"), ("[", "could not read input.json"),
                                  ("[]", "must contain a JSON object"), ("{}", "restaurant_id in input.json")):
            with (
                self.subTest(contents=contents),
                TemporaryDirectory() as directory,
                chdir(directory),
                patch("sys.argv", ["client.py", "--create-reservation", "--event-code", "KRD2027"]),
                patch("client.getpass.getpass", side_effect=AssertionError),
                patch("client.urlopen") as urlopen,
                redirect_stderr(io.StringIO()) as output,
                self.assertRaises(SystemExit) as error,
            ):
                if contents is not None:
                    Path("input.json").write_text(contents, encoding="utf-8")
                client.main()
            self.assertEqual(error.exception.code, 2)
            self.assertIn(message, output.getvalue())
            urlopen.assert_not_called()

    def test_invalid_reservation_args_fail_before_token_prompt(self):
        for args in (
            ["--reservation"],
            ["--reservation", "--event-code", "EVENT"],
            ["--cancel-reservation", "0", "--event-code", "EVENT", "--employee-gid", "alice"],
            ["--reservation", "--event-code", "EVENT", "--travel-in-mode", "SELF"],
        ):
            with (
                self.subTest(args=args),
                patch("sys.argv", ["client.py", *args]),
                patch("client.getpass.getpass", side_effect=AssertionError),
                patch("client.urlopen") as urlopen,
                redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit) as error,
            ):
                client.main()
            self.assertEqual(error.exception.code, 2)
            urlopen.assert_not_called()
