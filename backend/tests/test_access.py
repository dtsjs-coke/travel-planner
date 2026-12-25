import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.db import engine
from app.main import app
from app.services.login_guard import LoginGuard, guard


class LoginTest(support.ApiTestCase):
    logged_in = False

    def login(self, passcode: str, ip: str = "10.0.0.1"):
        return self.client.post(
            "/api/auth/login", json={"passcode": passcode}, headers={"x-forwarded-for": ip}
        )

    def test_wrong_passcode_has_code_and_keeps_detail(self):
        body = self.error(self.login("nope"), 401, "wrong_passcode")
        self.assertEqual(body["detail"], "Invalid passcode")
        self.error(self.login("한글 비밀번호"), 401, "wrong_passcode")

    def test_ten_failures_block_the_ip_even_with_the_right_passcode(self):
        for _ in range(10):
            self.assertEqual(self.login("nope").status_code, 401)
        response = self.login(support.PASSCODE)
        body = self.error(response, 429, "too_many_attempts")
        self.assertEqual(response.headers["retry-after"], str(body["retry_after"]))
        self.assertGreater(body["retry_after"], 0)
        self.assertEqual(self.login(support.PASSCODE, "10.0.0.2").status_code, 200)

    def test_global_limit_across_ips(self):
        for i in range(100):
            self.assertEqual(self.login("nope", f"10.1.0.{i % 20}").status_code, 401)
        self.error(self.login(support.PASSCODE, "10.9.9.9"), 429, "too_many_attempts")

    def test_success_clears_the_ip_record(self):
        for _ in range(9):
            self.login("nope")
        self.assertEqual(self.login(support.PASSCODE).status_code, 200)
        for _ in range(10):
            self.assertEqual(self.login("nope").status_code, 401)

    def test_logged_in_device_is_unaffected(self):
        self.assertEqual(self.login(support.PASSCODE).status_code, 200)
        for i in range(100):
            self.login("nope", f"10.2.0.{i % 20}")
        self.assertEqual(self.client.get("/api/auth/me").status_code, 200)

    def test_logout_cookie_has_same_attributes(self):
        with mock.patch.object(settings, "environment", "production"):
            header = self.client.post("/api/auth/logout").headers["set-cookie"].lower()
        for part in ("secure", "httponly", "samesite=none"):
            self.assertIn(part, header)

    def test_api_responses_are_not_cached(self):
        for response in (self.client.get("/api/health"), self.client.get("/api/trips"), self.login("nope")):
            self.assertEqual(response.headers["cache-control"], "private, no-store")


class GuardWindowTest(unittest.TestCase):
    def test_window_expires(self):
        now = [0.0]
        g = LoginGuard(clock=lambda: now[0])
        for _ in range(10):
            self.assertIsNone(g.attempt("a", False))
        self.assertEqual(g.attempt("a", True), 600)
        now[0] = 600.0
        self.assertIsNone(g.attempt("a", True))

    def test_keeps_at_most_1000_ips(self):
        g = LoginGuard(clock=lambda: 0.0)
        with mock.patch("app.services.login_guard.GLOBAL_LIMIT", 10_000):
            for i in range(1005):
                g.attempt(str(i), False)
        self.assertEqual(len(g._by_ip), 1000)
        self.assertNotIn("0", g._by_ip)


class DatabaseTest(support.ApiTestCase):
    def test_ready_without_login(self):
        guard.reset()
        with TestClient(app) as anonymous:
            self.assertEqual(anonymous.get("/api/health/ready").json(), {"status": "ok"})

    def test_db_failure_is_503(self):
        boom = OperationalError("SELECT 1", {}, Exception("connection lost"))
        with mock.patch("sqlmodel.Session.exec", side_effect=boom):
            for path in ("/api/health/ready", "/api/trips"):
                with self.assertLogs(level="ERROR"):
                    response = self.client.get(path)
                self.error(response, 503, "db_unavailable")
                self.assertEqual(response.headers["retry-after"], "2")
                self.assertNotIn("connection lost", response.text)
                self.assertEqual(response.headers["cache-control"], "private, no-store")

    def test_pool_pre_ping(self):
        self.assertTrue(engine.pool._pre_ping)


if __name__ == "__main__":
    unittest.main()
