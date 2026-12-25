import datetime as dt
import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)

from sqlmodel import Session, select

from app.db import engine
from app.models import ChecklistItem, Expense, ItineraryItem, Trip


class TrashTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.day = self.trip["days"][0]["id"]

    def items(self, day=None) -> list[str]:
        return [i["title"] for i in self.ok(self.client.get(f"/api/days/{day or self.day}/items"))]

    def age(self, model, row_id, days):
        with Session(engine) as db:
            row = db.get(model, row_id)
            row.deleted_at = dt.datetime.utcnow() - dt.timedelta(days=days)
            db.add(row)
            db.commit()

    def rows(self, model) -> list[int]:
        with Session(engine) as db:
            return list(db.exec(select(model.id).order_by(model.id)).all())

    def test_delete_and_restore_twice(self):
        item = self.make_item(self.day, "a", cost_amount=1)
        check = self.ok(self.client.post(f"/api/trips/{self.trip['id']}/checklist", json={"text": "여권"}), 201)
        expense = self.ok(
            self.client.post(f"/api/trips/{self.trip['id']}/expenses", json={"title": "x", "amount": 1}), 201
        )
        targets = [
            f"/api/items/{item['id']}",
            f"/api/checklist/{check['id']}",
            f"/api/expenses/{expense['id']}",
            f"/api/trips/{self.trip['id']}",
        ]
        for url in targets:
            with self.subTest(url):
                self.ok(self.client.delete(url), 204)
                self.ok(self.client.delete(url), 204)
                if "items" in url or "checklist" in url or "expenses" in url:
                    self.assertEqual(self.client.patch(url, json={}).status_code, 404)
                self.ok(self.client.post(f"{url}/restore"))
                self.ok(self.client.post(f"{url}/restore"))
        for url in ("/api/items/999", "/api/checklist/999", "/api/expenses/999", "/api/trips/999"):
            self.assertEqual(self.client.delete(url).status_code, 404)
            self.assertEqual(self.client.post(f"{url}/restore").status_code, 404)

    def test_deleted_rows_are_hidden_everywhere(self):
        trip_id = self.trip["id"]
        keep = self.make_item(self.day, "keep", cost_amount=100, paid_by="participant_1")
        gone = self.make_item(self.day, "gone", cost_amount=900, paid_by="participant_1", lat=1, lng=1)
        check = self.ok(self.client.post(f"/api/trips/{trip_id}/checklist", json={"text": "c"}), 201)
        self.ok(self.client.delete(f"/api/items/{gone['id']}"), 204)
        self.ok(self.client.delete(f"/api/checklist/{check['id']}"), 204)

        self.assertEqual(self.items(), ["keep"])
        self.assertEqual(self.ok(self.client.get(f"/api/trips/{trip_id}/checklist")), [])
        self.assertEqual(self.ok(self.client.get(f"/api/trips/{trip_id}/settlement"))["total"], 100)
        ics = self.client.get(f"/api/trips/{trip_id}/export.ics").text
        self.assertIn("keep", ics)
        self.assertNotIn("gone", ics)
        updated = self.ok(
            self.client.patch(f"/api/trips/{trip_id}", json={"start_date": "2026-10-04", "end_date": "2026-10-05"})
        )
        self.assertEqual(updated["out_of_range_days"][0]["item_count"], 1)
        sorted_ = self.ok(
            self.client.post(f"/api/trips/{trip_id}/sort-itinerary", json={"day_ids": [self.day]})
        )
        counted = sorted_["sorted_days"] + sorted_["skipped_days"] + sorted_["failed_days"]
        self.assertEqual(len(counted), 1)
        self.assertEqual(sorted_["sorted_days"], [])
        self.assertEqual(self.client.patch(f"/api/items/{gone['id']}", json={}).status_code, 404)
        self.assertEqual(
            self.client.post(f"/api/items/{gone['id']}/move", json={"target_day_id": self.day}).status_code, 404
        )
        self.ok(self.client.post(f"/api/days/{self.day}/items/reorder", json={"ordered_item_ids": [keep["id"]]}))

    def test_everything_under_a_deleted_trip_is_404(self):
        trip_id = self.trip["id"]
        item = self.make_item(self.day, "a")
        check = self.ok(self.client.post(f"/api/trips/{trip_id}/checklist", json={"text": "c"}), 201)
        self.ok(self.client.delete(f"/api/trips/{trip_id}"), 204)
        self.assertEqual(self.ok(self.client.get("/api/trips")), [])
        calls = [
            ("get", f"/api/trips/{trip_id}", None),
            ("patch", f"/api/trips/{trip_id}", {"name": "x"}),
            ("post", f"/api/trips/{trip_id}/days", {"date": "2026-11-01"}),
            ("get", f"/api/trips/{trip_id}/checklist", None),
            ("post", f"/api/trips/{trip_id}/checklist", {"text": "x"}),
            ("patch", f"/api/checklist/{check['id']}", {}),
            ("get", f"/api/trips/{trip_id}/settlement", None),
            ("get", f"/api/trips/{trip_id}/export.ics", None),
            ("post", f"/api/trips/{trip_id}/sort-itinerary", {"day_ids": [self.day]}),
            ("get", f"/api/days/{self.day}/items", None),
            ("post", f"/api/days/{self.day}/items", {"title": "x"}),
            ("patch", f"/api/items/{item['id']}", {}),
            ("get", f"/api/trips/{trip_id}/expenses", None),
            ("post", f"/api/trips/{trip_id}/expenses", {"title": "x", "amount": 1}),
        ]
        for method, url, body in calls:
            with self.subTest(method=method, url=url):
                kwargs = {} if body is None else {"json": body}
                self.assertEqual(getattr(self.client, method)(url, **kwargs).status_code, 404)

    def test_deleted_rows_do_not_count(self):
        url = f"/api/trips/{self.trip['id']}/checklist"
        a = self.ok(self.client.post(url, json={"text": "a"}), 201)
        with mock.patch("app.routers.checklist.MAX_TRIP_CHECKLIST_ITEMS", 1):
            self.assertEqual(self.client.post(url, json={"text": "b"}).status_code, 422)
            self.ok(self.client.delete(f"/api/checklist/{a['id']}"), 204)
            self.ok(self.client.post(url, json={"text": "b"}), 201)

        other_day = self.trip["days"][1]["id"]
        x, y = self.make_item(self.day, "x"), self.make_item(other_day, "y")
        self.ok(self.client.delete(f"/api/items/{y['id']}"), 204)
        moved = self.ok(self.client.post(f"/api/items/{x['id']}/move", json={"target_day_id": other_day}))
        self.assertEqual(moved["position"], 0)

    def test_item_restores_to_its_old_place(self):
        a, b, c, d = (self.make_item(self.day, t) for t in "abcd")
        self.ok(self.client.delete(f"/api/items/{b['id']}"), 204)
        self.assertEqual(
            [i["position"] for i in self.ok(self.client.get(f"/api/days/{self.day}/items"))], [0, 1, 2]
        )
        self.ok(self.client.post(f"/api/items/{b['id']}/restore"))
        self.assertEqual(self.items(), list("abcd"))

        self.ok(self.client.delete(f"/api/items/{d['id']}"), 204)
        self.ok(
            self.client.post(
                f"/api/days/{self.day}/items/reorder",
                json={"ordered_item_ids": [c["id"], b["id"], a["id"]]},
            )
        )
        self.ok(self.client.delete(f"/api/items/{c['id']}"), 204)
        self.ok(self.client.delete(f"/api/items/{a['id']}"), 204)
        self.ok(self.client.post(f"/api/items/{d['id']}/restore"))  # 옛 위치 3 > 남은 1개
        self.assertEqual(self.items(), ["b", "d"])
        self.assertEqual(self.make_item(self.day, "e")["position"], 2)

    def test_only_rows_older_than_30_days_are_purged(self):
        old, recent, trigger = (self.make_item(self.day, t) for t in ("old", "recent", "t"))
        other = self.make_trip(name="old trip")
        self.age(ItineraryItem, old["id"], 31)
        self.age(ItineraryItem, recent["id"], 29)
        self.age(Trip, other["id"], 31)
        self.ok(self.client.delete(f"/api/items/{trigger['id']}"), 204)
        self.assertEqual(self.rows(ItineraryItem), [recent["id"], trigger["id"]])
        self.assertEqual(self.rows(Trip), [self.trip["id"]])
        self.assertEqual(self.rows(ChecklistItem), [])
        self.assertEqual(self.rows(Expense), [])

    def test_expense_survives_item_delete(self):
        item = self.make_item(self.day, "a")
        expense = self.ok(
            self.client.post(
                f"/api/trips/{self.trip['id']}/expenses",
                json={"title": "x", "amount": 1, "itinerary_item_id": item["id"]},
            ),
            201,
        )
        self.ok(self.client.delete(f"/api/items/{item['id']}"), 204)
        url = f"/api/trips/{self.trip['id']}/expenses"
        rows = self.ok(self.client.get(url))["expenses"]
        self.assertEqual([(e["id"], e["itinerary_item_id"]) for e in rows], [(expense["id"], None)])
        self.ok(self.client.post(f"/api/items/{item['id']}/restore"))
        self.assertEqual(self.ok(self.client.get(url))["expenses"][0]["itinerary_item_id"], item["id"])


if __name__ == "__main__":
    unittest.main()
