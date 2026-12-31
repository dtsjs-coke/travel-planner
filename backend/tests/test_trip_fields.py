import datetime as dt
import unittest

from tests import support  # noqa: I001  (app보다 먼저)

from sqlalchemy import event
from sqlmodel import Session

from app.db import engine
from app.schemas import TripSuggestionRequest
from app.services.ai_trip_suggestion import _create_trip
from app.services.people import participant_ids


class TripFieldTest(support.ApiTestCase):
    def test_currencies_and_participants(self):
        person = self.ok(self.client.post("/api/people", json={"name": "민수"}), 201)
        trip = self.make_trip(currency="usd", local_currency="jpy", participant_ids=[person["id"], 1, 1])
        self.assertEqual((trip["currency"], trip["local_currency"]), ("USD", "JPY"))
        with Session(engine) as db:
            self.assertEqual(participant_ids(db, trip["id"]), [1, person["id"]])
            self.assertEqual(participant_ids(db, self.make_trip()["id"]), [1, 2])

        url = f"/api/trips/{trip['id']}"
        self.assertIsNone(self.ok(self.client.patch(url, json={"local_currency": None}))["local_currency"])
        self.assertEqual(self.ok(self.client.patch(url, json={"local_currency": "eur"}))["local_currency"], "EUR")
        self.assertEqual(self.client.patch(url, json={"currency": None}).status_code, 422)
        for body, field in (
            ({"currency": "XXX"}, "currency"),
            ({"local_currency": "XXX"}, "local_currency"),
        ):
            self.assertEqual(self.error(self.client.patch(url, json=body), 422, "invalid_reference")["field"], field)
            response = self.client.post("/api/trips", json={"name": "a", **body})
            self.assertEqual(self.error(response, 422, "invalid_reference")["field"], field)
        self.error(self.client.post("/api/trips", json={"name": "a", "participant_ids": [99]}), 422, "invalid_reference")
        self.assertEqual(self.client.post("/api/trips", json={"name": "a", "participant_ids": []}).status_code, 422)

    def test_list_counts(self):
        trip = self.make_trip()
        self.make_item(trip["days"][0]["id"])
        gone = self.make_item(trip["days"][1]["id"])
        self.ok(self.client.delete(f"/api/items/{gone['id']}"), 204)
        self.make_trip(name="empty", start_date=None, end_date=None)
        rows = {t["name"]: (t["day_count"], t["place_count"]) for t in self.ok(self.client.get("/api/trips"))}
        self.assertEqual(rows, {"오사카": (3, 1), "empty": (0, 0)})

    def test_visited(self):
        item = self.make_item(self.make_trip()["days"][0]["id"])
        self.assertEqual((item["visited_at"], item["saved_place_id"]), (None, None))
        url = f"/api/items/{item['id']}"
        first = self.ok(self.client.patch(url, json={"is_visited": True}))["visited_at"]
        self.assertIsNotNone(first)
        self.assertEqual(self.ok(self.client.patch(url, json={"is_visited": True}))["visited_at"], first)
        self.assertEqual(self.ok(self.client.patch(url, json={"title": "x"}))["visited_at"], first)
        self.assertIsNone(self.ok(self.client.patch(url, json={"is_visited": False}))["visited_at"])
        self.assertEqual(self.client.patch(url, json={"is_visited": None}).status_code, 422)

    def test_moving_a_place_replaces_its_google_place(self):
        day = self.make_trip()["days"][0]["id"]
        item = self.make_item(day, source="google_places", place_id="old", lat=34.6, lng=135.5)
        url = f"/api/items/{item['id']}"
        self.assertEqual(self.ok(self.client.patch(url, json={"title": "x"}))["place_id"], "old")
        self.assertEqual(self.ok(self.client.patch(url, json={"place_id": "new", "lat": 1.5}))["place_id"], "new")
        self.assertIsNone(self.ok(self.client.patch(url, json={"place_id": None}))["place_id"])
        self.assertEqual(self.client.patch(url, json={"place_id": "a" * 301}).status_code, 422)

    def test_ai_suggestion_trip_gets_participants(self):
        request = TripSuggestionRequest(
            regions=[{"country": "일본", "cities": ["오사카"]}],
            start_date=dt.date(2026, 10, 3),
            end_date=dt.date(2026, 10, 3),
        )
        with Session(engine) as db:
            made = _create_trip(db, request, plan_index=0, ordered_days=[[]])
            self.assertEqual(participant_ids(db, made.id), [1, 2])


class CopyTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip(local_currency="JPY")
        tid = self.trip["id"]
        days = [d["id"] for d in self.trip["days"]]
        categories = self.ok(self.client.get("/api/choices", params={"kind": "place_category"}))
        self.person = self.ok(self.client.post("/api/people", json={"name": "민수", "trip_id": tid}), 201)
        place = self.ok(
            self.client.post(
                f"/api/trips/{tid}/saved-places", json={"category_id": categories[0]["id"], "title": "성"}
            ),
            201,
        )
        self.ok(self.client.patch(f"/api/days/{days[1]}", json={"label": "교토"}))
        linked = self.ok(self.client.post(f"/api/saved-places/{place['id']}/add-to-day", json={"day_id": days[1]}), 201)
        self.ok(self.client.patch(f"/api/items/{linked['id']}", json={"is_visited": True}))
        self.make_item(days[1], "점심", cost_amount=1000, paid_by="participant_1")
        gone = self.make_item(days[0], "지운 곳")
        self.ok(self.client.delete(f"/api/items/{gone['id']}"), 204)
        outside = self.ok(self.client.post(f"/api/trips/{tid}/days", json={"date": "2026-12-01"}), 201)
        self.make_item(outside["id"], "기간 밖")
        check = self.ok(
            self.client.post(
                f"/api/trips/{tid}/checklist",
                json={"text": "여권", "is_checked": True, "due_date": "2026-10-01", "assignee_id": 2},
            ),
            201,
        )
        self.assertTrue(check["is_checked"])
        for kind, title in (("booking", "예약"), ("food", "맛집")):
            note = self.ok(
                self.client.post(
                    f"/api/trips/{tid}/notes", json={"kind": kind, "title": title, "booking_code": "A1"}
                ),
                201,
            )
            self.ok(self.client.post(f"/api/notes/{note['id']}/replies", json={"text": "r"}), 201)
        self.ok(self.client.patch(f"/api/trips/{tid}", json={"travel_tips": "팁"}))

    def copy(self, status=201, **body):
        payload = {"name": "다시", "start_date": "2027-04-01", **body}
        return self.ok(self.client.post(f"/api/trips/{self.trip['id']}/copy", json=payload), status)

    def test_copy_everything(self):
        made = self.copy()
        self.assertEqual(
            (made["start_date"], made["end_date"], made["local_currency"], made["travel_tips"]),
            ("2027-04-01", "2027-04-03", "JPY", "팁"),
        )
        self.assertEqual([d["date"] for d in made["days"]], ["2027-04-01", "2027-04-02", "2027-04-03"])
        self.assertEqual(made["days"][1]["label"], "교토")
        tid = made["id"]
        places = self.ok(self.client.get(f"/api/trips/{tid}/saved-places"))
        items = self.ok(self.client.get(f"/api/days/{made['days'][1]['id']}/items"))
        self.assertEqual([(i["title"], i["position"]) for i in items], [("성", 0), ("점심", 1)])
        self.assertEqual(items[0]["saved_place_id"], places[0]["id"])
        self.assertTrue(all(i["visited_at"] is None and i["cost_amount"] is None and i["paid_by"] is None for i in items))
        self.assertEqual(self.ok(self.client.get(f"/api/days/{made['days'][0]['id']}/items")), [])
        check = self.ok(self.client.get(f"/api/trips/{tid}/checklist"))[0]
        self.assertEqual((check["is_checked"], check["due_date"], check["assignee_id"]), (False, None, 2))
        notes = self.ok(self.client.get(f"/api/trips/{tid}/notes"))
        self.assertEqual([(n["title"], n["replies"], n["booking_code"]) for n in notes], [("맛집", [], None)])
        self.assertEqual(self.ok(self.client.get(f"/api/trips/{tid}/expenses"))["expenses"], [])
        with Session(engine) as db:
            self.assertEqual(participant_ids(db, tid), [1, 2, self.person["id"]])

    def test_copy_selected_parts(self):
        made = self.copy(include=["items"])
        items = self.ok(self.client.get(f"/api/days/{made['days'][1]['id']}/items"))
        self.assertIsNone(items[0]["saved_place_id"])
        for path in ("checklist", "notes", "saved-places"):
            self.assertEqual(self.ok(self.client.get(f"/api/trips/{made['id']}/{path}")), [], path)

    def test_copy_validation(self):
        url = f"/api/trips/{self.trip['id']}/copy"
        self.assertEqual(self.client.post(url, json={"name": "a"}).status_code, 422)
        self.assertEqual(self.client.post(url, json={"name": " ", "start_date": "2027-04-01"}).status_code, 422)
        self.assertEqual(self.client.post(url, json={"name": "a", "start_date": "9999-12-31"}).status_code, 422)
        self.assertEqual(self.client.post("/api/trips/999/copy", json={"name": "a"}).status_code, 404)
        self.assertEqual(len(self.ok(self.client.get("/api/trips"))), 1)

    def test_copy_without_period(self):
        source = self.make_trip(name="날짜 없음", start_date=None, end_date=None)
        day = self.ok(self.client.post(f"/api/trips/{source['id']}/days", json={"date": "2026-10-01"}), 201)
        self.make_item(day["id"])
        made = self.ok(self.client.post(f"/api/trips/{source['id']}/copy", json={"name": "b"}), 201)
        self.assertEqual((made["start_date"], made["days"]), (None, []))


class BundleTest(support.ApiTestCase):
    def count_queries(self, url):
        statements = []

        def record(conn, cursor, statement, *args):
            if not statement.startswith("PRAGMA"):
                statements.append(statement)

        event.listen(engine, "before_cursor_execute", record)
        try:
            body = self.ok(self.client.get(url))
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return body, len(statements)

    def fill(self, trip, count):
        tid = trip["id"]
        categories = self.ok(self.client.get("/api/choices", params={"kind": "place_category"}))
        for i in range(count):
            day = trip["days"][i % len(trip["days"])]["id"]
            place = self.ok(
                self.client.post(
                    f"/api/trips/{tid}/saved-places", json={"category_id": categories[0]["id"], "title": f"p{i}"}
                ),
                201,
            )
            item = self.ok(self.client.post(f"/api/saved-places/{place['id']}/add-to-day", json={"day_id": day}), 201)
            self.ok(
                self.client.post(
                    f"/api/trips/{tid}/expenses",
                    json={"title": "x", "amount": 100, "payer_id": 1, "itinerary_item_id": item["id"]},
                ),
                201,
            )
            self.ok(self.client.post(f"/api/trips/{tid}/checklist", json={"text": f"c{i}"}), 201)
            note = self.ok(self.client.post(f"/api/trips/{tid}/notes", json={"kind": "other", "title": "n"}), 201)
            self.ok(self.client.post(f"/api/notes/{note['id']}/replies", json={"text": "r"}), 201)

    def test_shape_and_query_count(self):
        trip = self.make_trip()
        url = f"/api/trips/{trip['id']}/bundle"
        empty, empty_count = self.count_queries(url)
        self.assertEqual(empty["saved_places"], [])
        self.fill(trip, 6)
        body, count = self.count_queries(url)
        self.assertLessEqual(count, 15)
        self.assertEqual(count, empty_count)
        self.assertEqual(
            sorted(body),
            sorted(
                "version generated_at trip days participants people choices currencies expenses"
                " expense_summary expenses_hidden shared_edit checklist notes saved_places".split()
            ),
        )
        self.assertEqual((body["version"], body["participants"]), (1, [1, 2]))
        self.assertEqual([len(d["items"]) for d in body["days"]], [2, 2, 2])
        self.assertEqual((len(body["expenses"]), body["expense_summary"]["total"]), (6, 600))
        self.assertEqual([len(n["replies"]) for n in body["notes"]], [1] * 6)
        self.assertEqual([len(p["itinerary_items"]) for p in body["saved_places"]], [1] * 6)
        # 시각에는 Z가 붙는다. 없으면 브라우저가 현지 시각으로 읽어 9시간 어긋난다.
        for value in (body["generated_at"], body["trip"]["created_at"], body["notes"][0]["created_at"]):
            self.assertRegex(value, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        # 개별 API와 같은 내용이다.
        tid = trip["id"]
        for key, path in (("notes", "notes"), ("saved_places", "saved-places"), ("checklist", "checklist")):
            self.assertEqual(body[key], self.ok(self.client.get(f"/api/trips/{tid}/{path}")), key)
        listing = self.ok(self.client.get(f"/api/trips/{tid}/expenses"))
        self.assertEqual((body["expenses"], body["expense_summary"]), (listing["expenses"], listing["summary"]))
        _, list_count = self.count_queries("/api/trips")
        self.make_trip(name="other")
        self.assertEqual(self.count_queries("/api/trips")[1], list_count)
        self.assertLessEqual(list_count, 3)

    def test_deleted_rows_are_excluded(self):
        trip = self.make_trip()
        self.fill(trip, 1)
        url = f"/api/trips/{trip['id']}/bundle"
        body = self.ok(self.client.get(url))
        item = next(i for d in body["days"] for i in d["items"])
        for target in (
            f"/api/items/{item['id']}",
            f"/api/checklist/{body['checklist'][0]['id']}",
            f"/api/note-replies/{body['notes'][0]['replies'][0]['id']}",
        ):
            self.ok(self.client.delete(target), 204)
        partial = self.ok(self.client.get(url))
        self.assertEqual(sum(len(d["items"]) for d in partial["days"]), 0)
        self.assertEqual((partial["checklist"], partial["notes"][0]["replies"]), ([], []))
        self.assertEqual(partial["saved_places"][0]["itinerary_items"], [])
        self.assertIsNone(partial["expenses"][0]["itinerary_item_id"])
        for target in (
            f"/api/notes/{body['notes'][0]['id']}",
            f"/api/saved-places/{body['saved_places'][0]['id']}",
            f"/api/expenses/{body['expenses'][0]['id']}",
        ):
            self.ok(self.client.delete(target), 204)
        gone = self.ok(self.client.get(url))
        self.assertEqual((gone["notes"], gone["saved_places"], gone["expenses"]), ([], [], []))
        self.ok(self.client.delete(f"/api/trips/{trip['id']}"), 204)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get("/api/trips/999/bundle").status_code, 404)
        self.client.cookies.clear()
        self.assertEqual(self.client.get(url).status_code, 401)


if __name__ == "__main__":
    unittest.main()
