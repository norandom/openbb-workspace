"""Run inside a disposable Workspace with CHECK_WORKSPACE_MODE=dev or live."""

import json
import os
import unittest
from http.client import HTTPConnection


@unittest.skipUnless(os.getenv("CHECK_WORKSPACE_MODE") in {"dev", "live"}, "requires Workspace")
class DevelopmentBoundary(unittest.TestCase):
    def request(self, headers, path="/api/pro/development"):
        conn = HTTPConnection("127.0.0.1", int(os.getenv("PORT", "3000")), timeout=15)
        origin = "http://localhost:3000"
        try:
            conn.request("GET" if path != "/api/pro/development" else "POST", path, headers={
                "Host": "localhost:3000", "Origin": origin, "Sec-Fetch-Site": "same-origin",
                **headers,
            })
            response = conn.getresponse()
            self.assertNotIn("Set-Cookie", response.headers)
            return response.status, response.read()
        finally:
            conn.close()

    def test_application_mode(self):
        status, body = self.request({})
        valid, data = self.request({"Authorization": "Bearer development"}, "/api/pro/validate")
        if os.environ["CHECK_WORKSPACE_MODE"] == "dev":
            self.assertEqual(status, 200)
            context = json.loads(body)
            self.assertTrue(context["uuid"])
            self.assertIn("dash_sync", context)
            self.assertFalse({"password", "access_token", "token"}.intersection(context))
            self.assertEqual(context["mcp_servers"], [])
            code, refreshed = self.request({"Authorization": "Bearer development"}, "/api/pro/user")
            self.assertEqual(code, 200)
            for user in [context["user"], json.loads(refreshed)]:
                self.assertFalse({"openaiApiKey", "perplexityApiKey"}.intersection(user["pro_display_settings"]))
            self.assertEqual(valid, 200)
            self.assertTrue(json.loads(data)["success"])
        else:
            self.assertIn(status, (401, 403, 404, 405))
            self.assertIn(valid, (400, 401, 403, 422))

    def test_forwarded_or_untrusted(self):
        for name in ("Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto",
                     "X-Forwarded-Port", "X-Forwarded-Prefix", "X-Forwarded-Server",
                     "X-Real-IP", "CF-Connecting-IP", "Host", "Origin", "Sec-Fetch-Site"):
            with self.subTest(header=name):
                supplied = {name: "external.test", "X-Workspace-Peer": "127.0.0.1"}
                self.assertIn(self.request(supplied)[0], (400, 401, 403, 404, 405))


if __name__ == "__main__":
    unittest.main()
