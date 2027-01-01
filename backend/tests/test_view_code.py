"""여행별 보기용 접속코드(명세 `docs/plans/2026-12-25_view-code-spec.md` 2.5, ADR-0019)."""

import datetime as dt
import logging
import re
import traceback
import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)

from fastapi.routing import iter_route_contexts
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import event
from sqlmodel import Session, select

from app.config import settings
from app.db import engine
from app.main import app
from app.models import Person, Trip, TripViewCode
from app.services import view_codes

# 로그인하지 않아도 되는 것과 동행에게 여는 것(명세 2.3). **이 밖의 경로는 모두 막혀 있어야 한다.**
PUBLIC = {
    ("GET", "/api/health"),
    ("GET", "/api/health/ready"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/logout"),
}
OPEN_TO_VIEWERS = {
    ("GET", "/api/auth/me"),
    ("GET", "/api/trips"),
    ("GET", "/api/trips/{trip_id}/bundle"),
    ("GET", "/api/trips/{trip_id}/export.ics"),
}
DOCS = {"/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc"}  # FastAPI가 만드는 API 설명


def old_server_accepts(token: str) -> bool:
    """v2 이전과 이번 변경 전 `app/auth.py`의 판정식 그대로."""
    payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    return bool(payload.get("authorized"))


class ViewCodeCase(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.id = self.trip["id"]
        self.code = self.make_code(self.id)

    def code_url(self, trip_id: int) -> str:
        return f"/api/trips/{trip_id}/view-code"

    def make_code(self, trip_id: int) -> str:
        return self.ok(self.client.put(self.code_url(trip_id)))["code"]

    def new_client(self) -> TestClient:
        client = TestClient(app)
        self.addCleanup(client.close)
        return client

    def login(self, client: TestClient, passcode: str, ip: str = "10.0.0.1"):
        return client.post(
            "/api/auth/login", json={"passcode": passcode}, headers={"x-forwarded-for": ip}
        )

    def viewer(self, *codes: str) -> TestClient:
        client = self.new_client()
        for code in codes or (self.code,):
            self.ok(self.login(client, code))
        return client

    def bundle_status(self, client: TestClient, trip_id: int | None = None) -> int:
        return client.get(f"/api/trips/{trip_id or self.id}/bundle").status_code


class EveryRouteTest(ViewCodeCase):
    def routes(self) -> list[tuple[str, str]]:
        found = []
        for route in iter_route_contexts(app.routes):
            if route.path in DOCS:
                continue
            # 웹소켓이나 Mount처럼 메서드가 없는 경로를 더하면 여기서 걸린다. 접근 규칙을 정하고 고칠 것.
            self.assertTrue(route.methods, f"unknown kind of route: {route.path}")
            found += [(method, route.path) for method in sorted(route.methods)]
        return found

    def call(self, client: TestClient, method: str, path: str):
        url = re.sub(r"\{\w+\}", "1", path.replace("{trip_id}", str(self.id)))
        self.assertNotIn("{", url)
        return client.request(method, url, json=None if method == "GET" else {})

    def test_only_listed_routes_are_open(self):
        routes = self.routes()
        self.assertGreater(len(routes), 70)  # 경로를 못 찾아 아무것도 시험하지 않는 일을 막는다.
        self.assertLessEqual(PUBLIC | OPEN_TO_VIEWERS, set(routes))
        self.make_item(self.trip["days"][0]["id"])
        before = self.ok(self.client.get(f"/api/trips/{self.id}/bundle"))
        anonymous, viewer = self.new_client(), self.viewer()

        for method, path in routes:
            if (method, path) in PUBLIC:
                continue
            with self.subTest(method=method, path=path):
                response = self.call(anonymous, method, path)
                self.assertEqual(response.status_code, 401, response.text)
                response = self.call(viewer, method, path)
                if (method, path) in OPEN_TO_VIEWERS:
                    self.assertEqual(response.status_code, 200, response.text)
                else:
                    self.error(response, 403, "view_only")

        after = self.ok(self.client.get(f"/api/trips/{self.id}/bundle"))
        before.pop("generated_at"), after.pop("generated_at")
        self.assertEqual(after, before)
        self.assertEqual(self.make_code(self.id), self.code)

    def test_viewers_without_a_trip_get_401_everywhere(self):
        viewer = self.viewer()
        self.ok(self.client.delete(self.code_url(self.id)), 204)
        for method, path in self.routes():
            if (method, path) not in PUBLIC:
                with self.subTest(method=method, path=path):
                    self.assertEqual(self.call(viewer, method, path).status_code, 401)


class SharedEditTest(ViewCodeCase):
    def test_archive_is_for_editors_and_respects_expense_visibility(self):
        day = self.trip["days"][0]["id"]
        stop = self.make_item(day, notes="메모", cost_amount=9000, cost_currency="KRW")
        guest = self.viewer()
        url = f"/api/days/{day}/archive"
        body = {"item_ids": [stop["id"]]}
        bundle = f"/api/trips/{self.id}/bundle"
        self.error(guest.post(url, json=body), 403, "view_only")
        self.ok(self.client.patch(self.code_url(self.id), json={"allow_edit": True, "show_expenses": False}))
        self.ok(guest.post(url, json=body), 204)
        saved = self.ok(guest.get(bundle))["days"][0]["archived_items"][0]
        self.assertEqual(saved["notes"], "메모")
        self.assertIsNone(saved["cost_amount"])
        self.ok(self.client.patch(self.code_url(self.id), json={"allow_edit": False}))
        self.assertFalse(self.ok(guest.get(bundle))["days"][0]["archived_items"])
        self.assertEqual(self.ok(self.client.get(bundle))["days"][0]["archived_items"][0]["cost_amount"], 9000)

    def test_independent_options_bound_to_trip_and_current_code(self):
        other = self.make_trip()
        other_code = self.make_code(other["id"])
        guest = self.viewer(self.code, other_code)
        day = self.trip["days"][0]["id"]
        other_item = self.make_item(other["days"][0]["id"])
        url = self.code_url(self.id)
        root = f"/api/trips/{self.id}"
        item = self.make_item(day, cost_amount=9000, paid_by=None, cost_currency="KRW")
        item_url = f"/api/items/{item['id']}"
        self.error(guest.patch(item_url, json={"notes": "x"}), 403, "view_only")
        self.ok(self.client.patch(url, json={"show_expenses": False}))
        updated = self.ok(self.client.patch(url, json={"allow_edit": True}))
        self.assertFalse(updated["show_expenses"])
        self.assertEqual(updated["code"], self.code)
        bundle = self.ok(guest.get(root + "/bundle"))
        self.assertTrue(bundle["shared_edit"])
        self.assertTrue(bundle["expenses_hidden"])
        self.assertFalse(self.ok(guest.get(f"/api/trips/{other['id']}/bundle"))["shared_edit"])
        self.assertIsNone(self.ok(guest.patch(item_url, json={"notes": "동행"}))["cost_amount"])
        self.assertIsNone(self.ok(guest.get(f"/api/days/{day}/items"))[0]["cost_currency"])
        self.error(guest.patch(item_url, json={"cost_amount": 0}), 403, "view_only")
        self.error(guest.patch(f"/api/items/{other_item['id']}", json={"notes": "x"}), 403, "view_only")
        for path in [url, root + "/expenses", "/api/people", "/api/expenses/1/link"]:
            self.error(guest.post(path, json={}) if path.endswith("link") else guest.get(path), 403, "view_only")
        self.error(guest.delete(root), 403, "view_only")
        self.ok(guest.patch(root, json={"travel_tips": "함께 준비하기"}))
        self.error(guest.patch(root, json={"travel_tips": "x", "name": "수정"}), 403, "view_only")
        self.error(guest.patch(root, json={"start_date": "2027-01-01"}), 403, "view_only")
        self.error(guest.patch(url, json={"allow_edit": True}), 403, "view_only")
        self.ok(guest.post(f"/api/days/{day}/memos", json={"text": "메모"}), 201)
        self.ok(guest.post(root + "/checklist", json={"text": "여권", "kind": "todo"}), 201)
        note = self.ok(guest.post(root + "/notes", json={"kind": "other", "title": "준비"}), 201)
        self.ok(guest.patch(f"/api/notes/{note['id']}", json={"title": "수정"}))
        kind = next(c for c in bundle["choices"] if c["kind"] == "place_category")
        place = self.ok(guest.post(root + "/saved-places", json={"title": "공항", "category_id": kind["id"]}), 201)
        self.ok(guest.patch(f"/api/saved-places/{place['id']}", json={"memo": "도착"}))
        self.assertTrue(self.ok(self.client.patch(url, json={"show_expenses": True}))["allow_edit"])
        self.assertEqual(self.ok(guest.get(root + "/expenses"))["summary"]["total"], 9000)
        e = self.ok(guest.post(root + "/expenses", json={"title": "택시", "amount": 90}), 201)
        self.ok(guest.patch(f"/api/expenses/{e['id']}", json={"amount": 80}))
        fresh = self.ok(guest.get(root + "/expenses"))["expenses"]
        payload = {"target": item["id"], "keep": "both", "seen": {v["id"]: v["updated_at"] for v in fresh}}
        self.ok(guest.post(f"/api/expenses/{e['id']}/link", json=payload))
        self.ok(self.client.patch(url, json={"show_expenses": False}))
        self.error(guest.post(f"/api/expenses/{e['id']}/link", json=payload), 403, "view_only")
        self.error(guest.patch(f"/api/expenses/{e['id']}", json={"amount": 70}), 403, "view_only")
        self.ok(self.client.patch(url, json={"show_expenses": True}))
        self.ok(self.client.patch(url, json={"allow_edit": False}))
        self.error(guest.delete(f"/api/expenses/{e['id']}"), 403, "view_only")
        self.error(guest.patch(item_url, json={"notes": "x"}), 403, "view_only")
        self.assertEqual(self.ok(guest.get(root + "/bundle"))["expense_summary"]["total"], 9080)

    def test_rotate_preserves_options_and_revokes_writes(self):
        other = self.make_trip()
        url = self.code_url(other["id"])
        data = self.ok(self.client.put(url, json={"show_expenses": False, "allow_edit": True}))
        guest = self.viewer(data["code"])
        items = f"/api/days/{other['days'][0]['id']}/items"
        self.ok(guest.post(items, json={"title": "시장"}), 201)
        rotated = self.ok(self.client.post(url + "/rotate"))
        self.assertEqual((rotated["show_expenses"], rotated["allow_edit"]), (False, True))
        self.assertEqual(guest.post(items, json={"title": "공항"}).status_code, 401)


class ManageTest(ViewCodeCase):
    def test_create_read_rotate_and_turn_off(self):
        other = self.make_trip()["id"]
        url = self.code_url(other)
        self.assertEqual(self.ok(self.client.get(url)), {"code": None, "created_at": None, "show_expenses": True, "allow_edit": False})
        self.ok(self.client.delete(url), 204)  # 없어도 204

        made = self.ok(self.client.put(url))
        self.assertRegex(made["code"], r"^[23456789abcdefghjkmnpqrstuvwxyz]{8}$")
        self.assertRegex(made["created_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        self.assertEqual(self.ok(self.client.put(url)), made)
        self.assertEqual(self.ok(self.client.get(url)), made)

        changed = self.ok(self.client.post(f"{url}/rotate"))
        self.assertNotEqual(changed["code"], made["code"])
        self.assertEqual(self.ok(self.client.get(url)), changed)
        self.ok(self.client.delete(url), 204)
        self.ok(self.client.delete(url), 204)
        self.assertEqual(self.ok(self.client.get(url))["code"], None)
        self.assertIsNotNone(self.ok(self.client.post(f"{url}/rotate"))["code"])  # 없으면 만든다
        self.assertEqual(self.make_code(self.id), self.code)  # 다른 여행은 그대로

    def test_choose_to_show_expenses(self):
        url = self.code_url(self.make_trip()["id"])
        self.assertEqual(self.client.patch(url, json={"show_expenses": False}).status_code, 404)  # 아직 코드가 없다
        made = self.ok(self.client.put(url, json={"show_expenses": False}))
        self.assertFalse(made["show_expenses"])
        self.assertEqual(self.ok(self.client.put(url, json={"show_expenses": True})), made)  # 이미 있으면 그대로
        self.assertFalse(self.ok(self.client.post(f"{url}/rotate"))["show_expenses"])  # 코드를 바꿔도 남는다
        code = self.ok(self.client.get(url))["code"]
        shown = self.ok(self.client.patch(url, json={"show_expenses": True}))
        self.assertEqual((shown["code"], shown["show_expenses"]), (code, True))  # 보낸 링크는 그대로
        self.assertEqual(self.ok(self.client.get(url)), shown)
        self.ok(self.client.delete(url), 204)
        self.assertTrue(self.ok(self.client.get(url))["show_expenses"])

    def test_missing_and_deleted_trips(self):
        self.ok(self.client.delete(f"/api/trips/{self.id}"), 204)
        for trip_id in (999, self.id):
            url = self.code_url(trip_id)
            for method, path in (("GET", url), ("PUT", url), ("PATCH", url), ("POST", f"{url}/rotate"), ("DELETE", url)):
                self.assertEqual(self.client.request(method, path, json={}).status_code, 404, (method, path))

    def test_copy_does_not_copy_the_code(self):
        copy = self.ok(
            self.client.post(
                f"/api/trips/{self.id}/copy",
                json={"name": "복사", "start_date": "2027-01-01", "include": ["items"]},
            ),
            201,
        )
        self.assertIsNone(self.ok(self.client.get(self.code_url(copy["id"])))["code"])
        self.assertEqual(self.bundle_status(self.viewer(), copy["id"]), 404)

    def test_purging_a_trip_removes_its_code(self):
        self.ok(self.client.delete(f"/api/trips/{self.id}"), 204)
        with Session(engine) as db:
            trip = db.get(Trip, self.id)
            trip.deleted_at = dt.datetime.utcnow() - dt.timedelta(days=31)
            db.add(trip)
            db.commit()
        self.ok(self.client.delete(f"/api/trips/{self.make_trip()['id']}"), 204)
        with Session(engine) as db:
            self.assertIsNone(db.get(Trip, self.id))
            self.assertEqual(db.exec(select(TripViewCode)).all(), [])

    def test_two_requests_make_one_code(self):
        """먼저 만든 쪽이 끼어드는 순간을 흉내 낸다. 실제로 겹치는 시험은 `test_concurrency.py`."""
        trip_id, real, values = self.make_trip()["id"], view_codes._new_values, []

        def other_request_first():
            if not values:
                values.append(real())
                with Session(engine) as db:
                    db.add(TripViewCode(trip_id=trip_id, **values[0]))
                    db.commit()
            return real()

        with mock.patch.object(view_codes, "_new_values", other_request_first):
            self.assertEqual(self.make_code(trip_id), values[0]["code"])

    def test_code_collision_is_retried_and_never_shown(self):
        other = self.make_trip()["id"]
        real = view_codes._new_values
        taken = {**real(), "code": self.code}
        for call in (
            lambda: self.client.put(self.code_url(other)),
            lambda: self.client.post(f"{self.code_url(other)}/rotate"),
        ):
            with mock.patch.object(view_codes, "_new_values", side_effect=[dict(taken), real()]):
                self.assertNotEqual(self.ok(call())["code"], self.code)
            self.ok(self.client.delete(self.code_url(other)), 204)
            with mock.patch.object(view_codes, "_new_values", side_effect=lambda: dict(taken)):
                with self.assertRaises(RuntimeError) as caught:
                    call()
            self.assertNotIn(self.code, "".join(traceback.format_exception(caught.exception)))


class SessionTest(ViewCodeCase):
    def token(self, client: TestClient) -> str:
        return client.cookies["session"]

    def test_login_with_any_way_of_writing_the_code(self):
        c = self.code
        for text in (c, f"{c[:4]}-{c[4:]}", f"  {c[:4].upper()} {c[4:]}\n", f"{c[:4]}\u2013{c[4:]}"):
            client = self.new_client()
            body = self.ok(self.login(client, text))
            self.assertEqual(body, {"ok": True, "role": "view", "trip_id": self.id})
            self.assertEqual(
                self.ok(client.get("/api/auth/me")),
                {"authorized": True, "role": "view", "trip_ids": [self.id]},
            )

    def test_editor_answers(self):
        client = self.new_client()
        body = self.ok(self.login(client, support.PASSCODE))
        self.assertEqual(body, {"ok": True, "role": "edit", "trip_id": None})
        self.assertEqual(
            self.ok(client.get("/api/auth/me")), {"authorized": True, "role": "edit", "trip_ids": None}
        )

    def test_viewer_token_is_refused_by_the_old_server(self):
        viewer = self.viewer()
        payload = jwt.get_unverified_claims(self.token(viewer))
        self.assertEqual(sorted(payload), ["exp", "view"])
        self.assertFalse(old_server_accepts(self.token(viewer)))
        self.assertTrue(old_server_accepts(self.token(self.client)))
        days = (dt.datetime.fromtimestamp(payload["exp"]) - dt.datetime.now()).days
        self.assertIn(days, (89, 90))

    def test_editor_token_from_before_still_works(self):
        client = self.new_client()
        exp = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)
        client.cookies["session"] = jwt.encode({"authorized": True, "exp": exp}, settings.secret_key)
        self.assertEqual(self.ok(client.get("/api/auth/me"))["role"], "edit")
        self.assertEqual(client.patch(f"/api/trips/{self.id}", json={"name": "x"}).status_code, 200)

    def test_bad_tokens(self):
        good = jwt.get_unverified_claims(self.token(self.viewer()))
        past = {**good, "exp": 1}
        for token in (
            jwt.encode(good, "other-secret"),
            jwt.encode(past, settings.secret_key),
            jwt.encode({"exp": good["exp"]}, settings.secret_key),
            jwt.encode({**good, "view": []}, settings.secret_key),
            jwt.encode({**good, "view": [[self.id, "guess"]]}, settings.secret_key),
            "broken",
        ):
            client = self.new_client()
            client.cookies["session"] = token
            self.assertEqual(client.get("/api/auth/me").status_code, 401)
            self.assertEqual(self.bundle_status(client), 401)

    def test_entering_the_view_code_keeps_the_editor(self):
        before = self.token(self.client)
        body = self.ok(self.login(self.client, self.code))
        self.assertEqual(body, {"ok": True, "role": "edit", "trip_id": self.id})
        self.assertEqual(self.token(self.client), before)
        self.make_trip()

    def test_viewer_becomes_editor_with_the_passcode(self):
        viewer = self.viewer()
        self.assertEqual(self.ok(self.login(viewer, support.PASSCODE))["role"], "edit")
        self.assertEqual(self.ok(viewer.get("/api/auth/me"))["trip_ids"], None)

    def test_other_trips_look_missing(self):
        other = self.make_trip()["id"]
        self.make_code(other)
        viewer = self.viewer()
        self.assertEqual([t["id"] for t in self.ok(viewer.get("/api/trips"))], [self.id])
        self.assertEqual(self.bundle_status(viewer), 200)
        for path in ("bundle", "export.ics"):
            hidden = viewer.get(f"/api/trips/{other}/{path}")
            missing = viewer.get(f"/api/trips/999/{path}")
            self.assertEqual((hidden.status_code, missing.status_code), (404, 404))
            self.assertEqual(hidden.content, missing.content)
        # 고치는 API는 있든 없든 똑같이 403이다.
        for trip_id in (other, 999):
            self.error(viewer.get(f"/api/trips/{trip_id}"), 403, "view_only")

    def test_change_turn_off_and_delete_take_effect_at_once(self):
        viewer = self.viewer()
        new = self.ok(self.client.post(f"{self.code_url(self.id)}/rotate"))["code"]
        self.assertEqual(self.bundle_status(viewer), 401)
        self.error(self.login(viewer, self.code), 401, "wrong_passcode")

        self.ok(self.login(viewer, new))
        self.assertEqual(self.bundle_status(viewer), 200)
        self.ok(self.client.delete(self.code_url(self.id)), 204)
        self.assertEqual(viewer.get("/api/auth/me").status_code, 401)
        self.error(self.login(viewer, new), 401, "wrong_passcode")

        again = self.make_code(self.id)  # 껐다 켜도 옛 기기는 살아나지 않는다.
        self.assertNotEqual(again, new)
        self.assertEqual(self.bundle_status(viewer), 401)

        self.ok(self.login(viewer, again))
        self.ok(self.client.delete(f"/api/trips/{self.id}"), 204)
        self.assertEqual(self.bundle_status(viewer), 401)
        self.error(self.login(self.new_client(), again), 401, "wrong_passcode")
        self.ok(self.client.post(f"/api/trips/{self.id}/restore"))
        self.assertEqual(self.bundle_status(viewer), 200)
        self.assertEqual(self.ok(self.login(self.new_client(), again))["trip_id"], self.id)

    def test_several_trips_on_one_device(self):
        second = self.make_trip(name="둘째")["id"]
        code = self.make_code(second)
        viewer = self.viewer(self.code, code)
        self.assertEqual(self.ok(viewer.get("/api/auth/me"))["trip_ids"], [self.id, second])
        self.assertEqual(len(self.ok(viewer.get("/api/trips"))), 2)
        self.ok(self.client.delete(self.code_url(second)), 204)
        self.assertEqual(self.ok(viewer.get("/api/auth/me"))["trip_ids"], [self.id])
        self.assertEqual(self.bundle_status(viewer, second), 404)
        self.assertEqual(self.bundle_status(viewer), 200)

        # 같은 여행의 새 코드는 자리를 늘리지 않고 key만 바꾼다.
        self.ok(self.login(viewer, self.ok(self.client.post(f"{self.code_url(self.id)}/rotate"))["code"]))
        self.assertEqual(self.bundle_status(viewer), 200)
        grants = jwt.get_unverified_claims(self.token(viewer))["view"]
        self.assertEqual([trip_id for trip_id, _ in grants], [second, self.id])

    def test_keeps_the_latest_trips(self):
        codes = [self.code] + [self.make_code(self.make_trip()["id"]) for _ in range(3)]
        with mock.patch("app.auth.MAX_VIEW_TRIPS", 2):
            viewer = self.viewer(*codes)
        self.assertEqual(self.ok(viewer.get("/api/auth/me"))["trip_ids"], [self.id + 2, self.id + 3])

    def test_logout(self):
        viewer = self.viewer()
        self.ok(viewer.post("/api/auth/logout"))
        self.assertEqual(self.bundle_status(viewer), 401)


class GuardTest(ViewCodeCase):
    def count_queries(self, call) -> int:
        statements = []

        def record(conn, cursor, statement, *args):
            statements.append(statement)

        event.listen(engine, "before_cursor_execute", record)
        try:
            call()
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return len([s for s in statements if not s.startswith("PRAGMA")])

    def test_both_codes_share_one_limit(self):
        client = self.new_client()
        for i in range(10):  # 공유 코드처럼 생긴 것과 보기용 코드처럼 생긴 것을 섞는다.
            self.assertEqual(self.login(client, "nope" if i % 2 else "22222222").status_code, 401)
        self.error(self.login(client, self.code), 429, "too_many_attempts")
        self.error(self.login(client, support.PASSCODE), 429, "too_many_attempts")
        self.assertEqual(self.login(client, self.code, "10.0.0.2").status_code, 200)

    def test_view_code_does_not_clear_failures(self):
        client = self.new_client()
        for _ in range(9):
            self.login(client, "nope")
        self.assertEqual(self.login(client, self.code).status_code, 200)
        self.assertEqual(self.login(client, "nope").status_code, 401)
        self.error(self.login(client, "nope"), 429, "too_many_attempts")

    def test_blocked_attempts_do_not_reach_the_database(self):
        """막힌 뒤의 응답 시간으로 공유 접속코드가 맞았는지 알 수 없어야 한다."""
        client = self.new_client()
        for _ in range(10):
            self.login(client, "nope")
        for text in ("22222222", self.code, support.PASSCODE):
            self.assertEqual(self.count_queries(lambda: self.login(client, text)), 0)

    def test_text_that_cannot_be_a_code_is_not_looked_up(self):
        client = self.new_client()
        for text in ("", "nope", "\x00" * 8, "\ud800", "한글접속코드여덟", "0123456i", self.code + "2"):
            with self.subTest(text=repr(text)):
                queries = self.count_queries(lambda: self.assertEqual(self.login_raw(client, text), 401))
                self.assertEqual(queries, 0)

    def login_raw(self, client, text: str) -> int:
        body = '{"passcode": "%s"}' % "".join(f"\\u{ord(ch):04x}" for ch in text)
        return client.post(
            "/api/auth/login", content=body, headers={"content-type": "application/json"}
        ).status_code


class NothingLeaksTest(ViewCodeCase):
    def fill(self) -> dict:
        """두 여행에 저마다 다른 사람, 종류, 통화를 쓴다. 쓴 뒤 모두 보관한다."""
        api, used, people = self.client, {}, []
        other = self.make_trip(name="다른 여행", currency="KRW")
        for trip, mark in ((self.trip, "A"), (other, "B")):
            tid = trip["id"]
            names = "payer sharer author replier assignee adder member".split()
            who = {n: self.ok(api.post("/api/people", json={"name": f"{mark}-{n}"}), 201)["id"] for n in names}
            kinds = "payment_method expense_category place_category".split()
            kind = {
                k: self.ok(api.post("/api/choices", json={"kind": k, "name": f"{mark}-{k}"}), 201)["id"]
                for k in kinds
            }
            codes = [f"{mark}X{n}" for n in "ABC"]
            for code in codes:
                self.ok(api.post("/api/currencies", json={"code": code, "name": f"{mark}-money"}), 201)
            self.ok(api.patch(f"/api/trips/{tid}", json={"currency": codes[0], "local_currency": codes[1]}))
            self.ok(api.put(f"/api/trips/{tid}/participants", json={"person_ids": [1, *who.values()]}))
            expense = {
                "title": "저녁",
                "amount": 10,
                "currency": codes[2],
                "payer_id": who["payer"],
                "share_person_ids": [who["sharer"]],
                "category_id": kind["expense_category"],
                "payment_method_id": kind["payment_method"],
            }
            self.ok(api.post(f"/api/trips/{tid}/expenses", json={**expense, "fx_rate": 3}), 201)
            note = self.ok(
                api.post(
                    f"/api/trips/{tid}/notes",
                    json={"kind": "other", "title": "글", "author_id": who["author"]},
                ),
                201,
            )
            self.ok(
                api.post(f"/api/notes/{note['id']}/replies", json={"text": "답", "author_id": who["replier"]}), 201
            )
            self.ok(
                api.post(
                    f"/api/trips/{tid}/checklist",
                    json={"text": "할 일", "kind": "todo", "assignee_id": who["assignee"]},
                ),
                201,
            )
            self.ok(
                api.post(
                    f"/api/trips/{tid}/saved-places",
                    json={
                        "title": "곳",
                        "category_id": kind["place_category"],
                        "added_by_id": who["adder"],
                    },
                ),
                201,
            )
            used[mark] = {"people": who, "choices": kind, "currencies": codes}
            people += [who[n] for n in names if n != "member"]
        for person_id in people:
            self.ok(api.patch(f"/api/people/{person_id}", json={"is_archived": True}))
        for mark in "AB":
            for name in ("payment_method", "expense_category"):
                choice = used[mark]["choices"][name]
                self.ok(api.patch(f"/api/choices/{choice}", json={"is_archived": True}))
            for code in used[mark]["currencies"]:
                self.assertEqual(self.ok(api.delete(f"/api/currencies/{code}"))["result"], "archived")
        self.ok(api.post("/api/people", json={"name": "아무 데도 없는 사람"}), 201)
        return used

    def references(self, value, key="") -> set[tuple[str, object]]:
        """묶음 안에서 사람, 종류, 통화를 가리키는 값을 모두 모은다."""
        if isinstance(value, dict):
            return set().union(*[self.references(v, k) for k, v in value.items()])
        if isinstance(value, list):
            return set().union(*[self.references(v, key) for v in value])
        if value is None:
            return set()
        if key == "participants" or key.endswith(("person_id", "payer_id", "assignee_id", "author_id", "added_by_id")):
            return {("people", value)}
        if key.endswith(("choice_id", "category_id", "payment_method_id")):
            return {("choices", value)}
        if key.endswith("currency"):
            return {("currencies", value)}
        return set()

    def test_bundle_has_everything_it_refers_to_and_nothing_else(self):
        used = self.fill()
        full = self.ok(self.client.get(f"/api/trips/{self.id}/bundle"))
        body = self.ok(self.viewer().get(f"/api/trips/{self.id}/bundle"))

        given = {("people", p["id"]) for p in body["people"]}
        given |= {("choices", c["id"]) for c in body["choices"]}
        given |= {("currencies", c["code"]) for c in body["currencies"]}
        lists = ("people", "choices", "currencies")
        refs = self.references({k: v for k, v in body.items() if k not in lists})
        self.assertGreaterEqual(len(refs), 8 + 3 + 3)
        self.assertLessEqual(refs, given)

        self.assertEqual({p["id"] for p in body["people"]}, {1, *used["A"]["people"].values()})
        self.assertEqual(
            {c["id"] for c in body["choices"] if c["key"] is None}, set(used["A"]["choices"].values())
        )
        self.assertEqual(
            {c["code"] for c in body["currencies"] if not c["is_builtin"]}, set(used["A"]["currencies"])
        )
        self.assertNotIn("B-", str(body))
        self.assertNotIn("아무 데도", str(body))
        # 기본 항목은 모두 있고, 명단 말고는 편집자가 받는 것과 같다.
        for name, builtin in (("choices", lambda c: c["key"]), ("currencies", lambda c: c["is_builtin"])):
            self.assertEqual([c for c in body[name] if builtin(c)], [c for c in full[name] if builtin(c)])
        for key in full:
            if key not in (*lists, "generated_at"):
                self.assertEqual(body[key], full[key], key)
        # 편집자는 보관된 것과 다른 여행의 것까지 그대로 받는다.
        self.assertIn("B-payer", [p["name"] for p in full["people"]])

    def test_hidden_expenses_never_reach_viewers(self):
        used = self.fill()["A"]
        item = self.make_item(self.trip["days"][0]["id"], "식당", cost_amount=7777, cost_currency="JPY", paid_by="participant_1")
        viewer, url = self.viewer(), f"/api/trips/{self.id}/bundle"
        self.assertEqual([e["title"] for e in self.ok(viewer.get(url))["expenses"]].count("저녁"), 1)
        full = self.ok(self.client.get(url))
        self.ok(self.client.patch(self.code_url(self.id), json={"show_expenses": False}))

        response = viewer.get(url)  # 이미 들어와 있던 기기도 바로 달라진다
        body = self.ok(response)
        self.assertTrue(body["expenses_hidden"])
        self.assertEqual((body["expenses"], body["expense_summary"]["total"]), ([], 0))
        self.assertEqual(body["expense_summary"].keys(), full["expense_summary"].keys())
        self.assertTrue(all(not p["paid"] and not p["share"] for p in body["expense_summary"]["people"]))
        shown = next(i for d in body["days"] for i in d["items"] if i["id"] == item["id"])
        self.assertEqual((shown["cost_amount"], shown["cost_currency"], shown["paid_by"]), (None, None, None))
        # 지출에만 나오는 이름과 금액은 어디에도 없다.
        for word in ("7777", "저녁", "A-payment_method", "A-expense_category"):
            self.assertNotIn(word, response.text)
        self.assertNotIn(used["currencies"][2], {c["code"] for c in body["currencies"]})
        # 나머지는 그대로다.
        for key in ("trip", "participants", "checklist", "notes", "saved_places"):
            self.assertEqual(body[key], full[key], key)
        self.assertNotIn("7777", viewer.get(f"/api/trips/{self.id}/export.ics").text)
        self.assertNotIn("7777", viewer.get("/api/trips").text)
        # 편집자에게는 모두 보인다.
        mine = self.ok(self.client.get(url))
        self.assertEqual((mine["expenses"], mine["expenses_hidden"]), (full["expenses"], False))

    def test_empty_trip(self):
        body = self.ok(self.viewer().get(f"/api/trips/{self.id}/bundle"))
        self.assertEqual([p["id"] for p in body["people"]], [1, 2])
        self.assertTrue(body["choices"] and body["currencies"])

    def test_code_is_only_in_its_own_api(self):
        with Session(engine) as db:
            key = db.get(TripViewCode, self.id).key
            self.assertNotIn(self.code, repr(db.get(TripViewCode, self.id)))
        for client in (self.client, self.viewer()):
            for path in ("", f"/{self.id}/bundle", f"/{self.id}/export.ics", f"/{self.id}"):
                text = client.get(f"/api/trips{path}").text
                self.assertNotIn(self.code, text)
                self.assertNotIn(key, text)
                self.assertNotIn("view_code", text)

    def test_code_is_not_logged_or_returned_when_the_database_fails(self):
        """연결이 끊기면 SQLAlchemy 오류 글에 쿼리의 값이 실린다. 로그에 코드가 남으면 안 된다."""

        def broken(cursor, statement, parameters, context):
            if "trip_view_code" in statement:
                raise engine.dialect.dbapi.OperationalError("connection lost")

        calls = [
            lambda: self.login(self.new_client(), self.code),
            lambda: self.client.put(self.code_url(self.make_trip()["id"])),
            lambda: self.client.post(f"{self.code_url(self.id)}/rotate"),
        ]
        made = []
        real = view_codes._new_values
        with mock.patch.object(view_codes, "_new_values", lambda: made.append(real()) or made[-1]):
            event.listen(engine, "do_execute", broken)
            try:
                for call in calls:
                    with self.assertLogs(level=logging.DEBUG) as logs:
                        response = call()
                    self.assertEqual(response.status_code, 503, response.text)
                    text = response.text + "\n".join(logs.output)
                    for secret in [self.code] + [m[k] for m in made for k in ("code", "key")]:
                        self.assertNotIn(secret, text)
            finally:
                event.remove(engine, "do_execute", broken)


class EngineTest(unittest.TestCase):
    def test_parameters_are_hidden(self):
        self.assertTrue(engine.hide_parameters)


if __name__ == "__main__":
    unittest.main()
