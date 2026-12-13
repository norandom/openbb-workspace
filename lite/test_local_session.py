"""Run inside a disposable Workspace with a fresh account and no provider keys."""

import json
import os
import unittest
from http.client import HTTPConnection


@unittest.skipUnless(os.getenv("CHECK_LOCAL_SESSION") in {"0", "1"}, "needs a disposable Workspace")
class LocalSessionTests(unittest.TestCase):
    def request(self, method, path, headers):
        connection = HTTPConnection("127.0.0.1", 3000, timeout=10)
        try:
            connection.request(method, path, headers=headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    def session(self, **overrides):
        headers = {
            "Host": "localhost:23003",
            "Origin": "http://localhost:23003",
            "Sec-Fetch-Site": "same-origin",
            "X-QOpenBB-Local": "1",
        }
        return self.request("POST", "/api/pro/local-session", headers | overrides)

    def test_denied_requests_have_no_cookie(self):
        for name, value in {
            "Forwarded": "for=127.0.0.1",
            "X-Forwarded-For": "127.0.0.1",
            "X-Real-IP": "127.0.0.1",
            "Origin": "http://example.test",
            "Host": "example.test",
            "Sec-Fetch-Site": "cross-site",
            "X-QOpenBB-Local": "0",
        }.items():
            with self.subTest(header=name):
                status, headers, _ = self.session(**{name: value})
                self.assertEqual(status, 404)
                self.assertNotIn("Set-Cookie", headers)

    def test_local_session(self):
        enabled = os.environ["CHECK_LOCAL_SESSION"] == "1"
        status, headers, body = self.session()
        self.assertEqual(status, 200 if enabled else 404)
        if enabled:
            self.assertEqual(headers["Cache-Control"], "no-store")
            token = json.loads(body)["access_token"]
            status, _, _ = self.request("GET", "/api/pro/validate", {"Authorization": f"Bearer {token}"})
            self.assertEqual(status, 200)
        else:
            self.assertNotIn("Set-Cookie", headers)


if __name__ == "__main__":
    unittest.main()
