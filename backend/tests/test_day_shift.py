import datetime as dt
import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)


class DayShiftTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()  # 10/3 ~ 10/5
        self.url = f"/api/trips/{self.trip['id']}"
        self.d1, self.d2, self.d3 = (d["id"] for d in self.trip["days"])
        self.a = self.make_item(self.d1, "a")
        self.b = self.make_item(self.d2, "b")
        self.c = self.make_item(self.d3, "c")

    def patch(self, **body):
        return self.ok(self.client.patch(self.url, json=body))

    def shift(self, start, end):
        return self.patch(start_date=start, end_date=end, day_shift="keep_order")

    def plan(self) -> dict:
        """날짜 → 일정 제목."""
        body = self.ok(self.client.get(f"{self.url}/bundle"))
        return {d["date"][5:]: [i["title"] for i in d["items"]] for d in body["days"]}

    def add_day(self, date, *titles):
        day = self.ok(self.client.post(f"{self.url}/days", json={"date": date}), 201)
        for title in titles:
            self.make_item(day["id"], title)
        return day["id"]

    def test_keep_dates_is_the_default_and_unchanged(self):
        for extra in ({}, {"day_shift": "keep_dates"}):
            with self.subTest(extra):
                self.patch(start_date="2026-10-03", end_date="2026-10-05", **extra)
                result = self.patch(start_date="2026-10-04", end_date="2026-10-06", **extra)
                self.assertEqual([d["date"] for d in result["out_of_range_days"]], ["2026-10-03"])
                self.assertEqual(self.plan(), {"10-03": ["a"], "10-04": ["b"], "10-05": ["c"], "10-06": []})
        for bad in ("other", None):
            self.assertEqual(self.client.patch(self.url, json={"day_shift": bad}).status_code, 422)
        self.assertEqual(self.patch(day_shift="keep_order", name="x")["name"], "x")

    def test_shift_by_one_day_both_ways(self):
        self.ok(self.client.patch(f"/api/days/{self.d2}", json={"label": "교토"}))
        result = self.shift("2026-10-04", "2026-10-06")
        self.assertEqual(self.plan(), {"10-04": ["a"], "10-05": ["b"], "10-06": ["c"]})
        self.assertEqual([d["id"] for d in result["days"]], [self.d1, self.d2, self.d3])
        self.assertEqual(result["days"][1]["label"], "교토")
        self.assertEqual((result["added_day_ids"], result["out_of_range_days"]), ([], []))
        self.shift("2026-10-02", "2026-10-04")
        self.assertEqual(self.plan(), {"10-02": ["a"], "10-03": ["b"], "10-04": ["c"]})
        self.shift("2027-01-10", "2027-01-12")
        self.assertEqual(self.plan(), {"01-10": ["a"], "01-11": ["b"], "01-12": ["c"]})

    def test_shrink_appends_to_the_last_day(self):
        self.make_item(self.d2, "b2")
        self.make_item(self.d3, "c2")
        result = self.shift("2026-10-10", "2026-10-10")
        self.assertEqual(self.plan(), {"10-10": ["a", "b", "b2", "c", "c2"]})
        items = self.ok(self.client.get(f"/api/days/{self.d1}/items"))
        self.assertEqual([i["position"] for i in items], [0, 1, 2, 3, 4])
        self.assertEqual([d["id"] for d in result["days"]], [self.d1])

    def test_only_end_date_shrinks_and_grows(self):
        self.patch(end_date="2026-10-04", day_shift="keep_order")
        self.assertEqual(self.plan(), {"10-03": ["a"], "10-04": ["b", "c"]})
        result = self.patch(end_date="2026-10-06", day_shift="keep_order")
        self.assertEqual(self.plan(), {"10-03": ["a"], "10-04": ["b", "c"], "10-05": [], "10-06": []})
        self.assertEqual(len(result["added_day_ids"]), 2)

    def test_links_and_deleted_items_survive(self):
        categories = self.ok(self.client.get("/api/choices", params={"kind": "place_category"}))
        place = self.ok(
            self.client.post(f"{self.url}/saved-places", json={"category_id": categories[0]["id"], "title": "s"}),
            201,
        )
        linked = self.ok(
            self.client.post(f"/api/saved-places/{place['id']}/add-to-day", json={"day_id": self.d3}), 201
        )
        expense = self.ok(
            self.client.post(
                f"{self.url}/expenses", json={"title": "x", "amount": 1, "itinerary_item_id": linked["id"]}
            ),
            201,
        )
        gone = self.make_item(self.d3, "gone")
        self.ok(self.client.delete(f"/api/items/{gone['id']}"), 204)
        kept = self.make_item(self.d2, "kept-gone")
        self.ok(self.client.delete(f"/api/items/{kept['id']}"), 204)

        self.shift("2026-11-01", "2026-11-02")
        body = self.ok(self.client.get(f"{self.url}/bundle"))
        self.assertEqual(self.plan(), {"11-01": ["a"], "11-02": ["b", "c", "s"]})
        self.assertEqual(body["expenses"][0]["itinerary_item_id"], linked["id"])
        self.assertEqual(body["expenses"][0]["spent_on"], expense["spent_on"])
        self.assertEqual(
            body["saved_places"][0]["itinerary_items"],
            [{"item_id": linked["id"], "day_id": self.d2, "date": "2026-11-02"}],
        )
        for item in (gone, kept):
            restored = self.ok(self.client.post(f"/api/items/{item['id']}/restore"))
            self.assertEqual(restored["day_id"], self.d2)
        self.assertEqual(self.plan()["11-02"], ["b", "kept-gone", "c", "s", "gone"])

    def test_leftover_days_outside_the_period(self):
        far = self.add_day("2026-12-01", "far")
        result = self.shift("2026-10-04", "2026-10-06")
        self.assertEqual(self.plan(), {"10-04": ["a"], "10-05": ["b"], "10-06": ["c"], "12-01": ["far"]})
        self.assertEqual([(d["id"], d["item_count"]) for d in result["out_of_range_days"]], [(far, 1)])

    def test_leftover_day_on_a_target_date_is_merged(self):
        leftover = self.add_day("2026-10-06", "left")
        self.ok(self.client.patch(f"/api/days/{leftover}", json={"label": "남은 날"}))
        result = self.shift("2026-10-04", "2026-10-06")
        self.assertEqual(self.plan(), {"10-04": ["a"], "10-05": ["b"], "10-06": ["c", "left"]})
        self.assertEqual(result["days"][2]["id"], self.d3)
        self.assertEqual(result["days"][2]["label"], "남은 날")
        self.assertEqual(result["out_of_range_days"], [])

    def test_leftover_day_inside_a_longer_period_is_reused(self):
        leftover = self.add_day("2026-10-08", "left")
        result = self.shift("2026-10-04", "2026-10-08")
        self.assertEqual(
            self.plan(), {"10-04": ["a"], "10-05": ["b"], "10-06": ["c"], "10-07": [], "10-08": ["left"]}
        )
        self.assertIn(leftover, [d["id"] for d in result["days"]])
        self.assertEqual(len(result["added_day_ids"]), 1)

    def test_missing_middle_and_last_day(self):
        self.ok(self.client.delete(f"/api/days/{self.d2}"), 204)
        self.shift("2026-10-10", "2026-10-11")
        self.assertEqual(self.plan(), {"10-10": ["a"], "10-11": ["c"]})

    def test_trip_without_dates(self):
        trip = self.make_trip(name="날짜 없음", start_date=None, end_date=None)
        self.url = f"/api/trips/{trip['id']}"
        self.add_day("2026-05-02", "y")
        self.add_day("2026-05-01", "x")
        self.shift("2026-10-10", "2026-10-12")
        self.assertEqual(self.plan(), {"10-10": ["x"], "10-11": ["y"], "10-12": []})

    def test_clearing_dates_keeps_days_then_shift_again(self):
        before = self.plan()
        self.patch(start_date=None, end_date=None, day_shift="keep_order")
        self.assertEqual(self.plan(), before)
        self.shift("2026-11-01", "2026-11-03")
        self.assertEqual(self.plan(), {"11-01": ["a"], "11-02": ["b"], "11-03": ["c"]})

    def test_failure_changes_nothing(self):
        before = self.plan()
        with mock.patch("app.services.day_shift._append_items", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self.shift("2026-10-10", "2026-10-10")
        self.assertEqual(self.plan(), before)
        with mock.patch("app.services.day_shift.MAX_TRIP_TOTAL_DAYS", 2):
            response = self.client.patch(
                self.url, json={"start_date": "2026-11-01", "end_date": "2026-11-03", "day_shift": "keep_order"}
            )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.plan(), before)
        self.assertEqual(self.ok(self.client.get(self.url))["start_date"], "2026-10-03")

    def test_long_trip_shift_by_one(self):
        start = dt.date(2027, 1, 1)
        trip = self.make_trip(start_date=str(start), end_date=str(start + dt.timedelta(days=89)))
        url = f"/api/trips/{trip['id']}"
        for offset in (1, -1):
            body = {
                "start_date": str(start + dt.timedelta(days=offset)),
                "end_date": str(start + dt.timedelta(days=89 + offset)),
                "day_shift": "keep_order",
            }
            result = self.ok(self.client.patch(url, json=body))
            self.assertEqual([d["id"] for d in result["days"]], [d["id"] for d in trip["days"]])


class PositionTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.day = self.trip["days"][0]["id"]
        self.make_item(self.day, "a")
        self.make_item(self.day, "b")

    def order(self):
        items = self.ok(self.client.get(f"/api/days/{self.day}/items"))
        self.assertEqual([i["position"] for i in items], list(range(len(items))))
        return "".join(i["title"] for i in items)

    def test_insert_item(self):
        self.assertEqual(self.make_item(self.day, "c", position=1)["position"], 1)
        self.make_item(self.day, "d", position=0)
        self.make_item(self.day, "e", position=99)
        self.make_item(self.day, "f", position=None)
        self.assertEqual(self.order(), "dacbef")
        response = self.client.post(f"/api/days/{self.day}/items", json={"title": "x", "position": -1})
        self.assertEqual(response.status_code, 422)

    def test_add_to_day(self):
        categories = self.ok(self.client.get("/api/choices", params={"kind": "place_category"}))
        place = self.ok(
            self.client.post(
                f"/api/trips/{self.trip['id']}/saved-places",
                json={"category_id": categories[0]["id"], "title": "s"},
            ),
            201,
        )
        url = f"/api/saved-places/{place['id']}/add-to-day"
        self.assertEqual(self.ok(self.client.post(url, json={"day_id": self.day, "position": 1}), 201)["position"], 1)
        self.ok(self.client.post(url, json={"day_id": self.day}), 201)
        self.assertEqual(self.order(), "asbs")
        self.assertEqual(self.client.post(url, json={"day_id": self.day, "position": -1}).status_code, 422)


class ConfirmedMarksTest(support.ApiTestCase):
    def test_colors_and_icons(self):
        rows = {(c["kind"], c["key"]): (c["color"], c["icon"]) for c in self.ok(self.client.get("/api/choices"))}
        self.assertEqual(rows[("place_category", "heritage")], ("#7a3b12", "gate"))
        self.assertEqual(rows[("place_category", "other")], ("#3b4852", "dot"))
        self.assertEqual(rows[("expense_category", "meal")], (None, "bowl"))
        self.assertEqual(rows[("payment_method", "cash")], (None, None))


if __name__ == "__main__":
    unittest.main()
