import io
import json
import runpy
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError


SCRIPT = Path(__file__).resolve().parents[1] / "client-tester.py"


class TesterClientTests(unittest.TestCase):
    def run_client(self, *args, error=None):
        output = io.StringIO()
        with (
            patch("sys.argv", [str(SCRIPT), *args]),
            patch("urllib.request.urlopen", side_effect=error) as urlopen,
            redirect_stdout(output),
            self.assertRaises(SystemExit) as result,
        ):
            response = urlopen.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = (
                b'{"gid":"TY00001","access_token":"test-v1.ty00001.example","token_type":"bearer"}'
            )
            runpy.run_path(str(SCRIPT), run_name="__main__")
        urlopen.assert_called_once()
        return result.exception.code, urlopen.call_args.args[0], output.getvalue()

    def test_posts_matching_credentials_by_default(self):
        code, request, output = self.run_client("--username", "TY00001")
        self.assertEqual(code, 0)
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.full_url, "http://127.0.0.1:8000/api/authenticate-test")
        self.assertEqual(json.loads(request.data), {"username": "TY00001", "password": "TY00001"})
        self.assertIn("HTTP 200", output)
        self.assertIn('"gid": "TY00001"', output)
        self.assertIn('"access_token": "test-v1.ty00001.example"', output)
        self.assertIn('"token_type": "bearer"', output)

    def test_custom_url_and_password_show_api_rejection(self):
        url = "https://test.example.com/api/authenticate-test"
        error = HTTPError(url, 401, "Unauthorized", None, io.BytesIO(b'{"detail":"Invalid credentials"}'))
        code, request, output = self.run_client(
            "--username", "TY00001", "--password", "WRONG", "--url", url, error=error
        )
        self.assertEqual(code, 1)
        self.assertEqual(request.full_url, url)
        self.assertEqual(json.loads(request.data)["password"], "WRONG")
        self.assertIn("HTTP 401", output)
        self.assertIn('"detail": "Invalid credentials"', output)
