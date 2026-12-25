import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)


class SavedPlaceTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}/saved-places"
        self.days = [d["id"] for d in self.trip["days"]]
        choices = self.ok(self.client.get("/api/choices", params={"kind": "place_category"}))
        self.category = next(c["id"] for c in choices if c["key"] == "other")

    def add(self, status=201, **fields):
        payload = {"category_id": self.category, "title": "숙소 A", **fields}
        return self.ok(self.client.post(self.url, json=payload), status)

    def test_create_and_same_place_id(self):
        first = self.add(source="google_places", place_id="abc", lat=34.6, lng=135.5, added_by_id=1)
        self.assertEqual(first["itinerary_items"], [])
        again = self.add(status=200, place_id="abc", title="다른 이름")
        self.assertEqual(again["id"], first["id"])
        self.assertEqual(len(self.ok(self.client.get(self.url))), 1)

    def test_validation(self):
        for bad in (
            {"lat": 1}, {"lng": 1}, {"lat": 1, "lng": None}, {"lat": 91, "lng": 0}, {"lat": 0, "lng": 181},
            {"url": "javascript:alert(1)"}, {"title": " "}, {"source": "x"}, {"memo": "x" * 2001},
        ):
            response = self.client.post(self.url, json={"category_id": self.category, "title": "a", **bad})
            self.assertEqual(response.status_code, 422, bad)
        for field, value in (("category_id", 1), ("category_id", 999), ("added_by_id", 999)):
            response = self.client.post(self.url, json={"category_id": self.category, "title": "a", field: value})
            self.assertEqual(self.error(response, 422, "invalid_reference")["field"], field)
        place = self.add()
        url = f"/api/saved-places/{place['id']}"
        for bad in ({"lat": 1}, {"title": None}, {"category_id": None}):
            self.assertEqual(self.client.patch(url, json=bad).status_code, 422, bad)
        changed = self.ok(self.client.patch(url, json={"lat": 1, "lng": 2, "memo": "조식"}))
        self.assertEqual((changed["lat"], changed["lng"], changed["memo"]), (1, 2, "조식"))

    def test_add_to_day_and_independence(self):
        place = self.add(source="link", url="https://example.com/room", memo="조식 포함", address="주소")
        url = f"/api/saved-places/{place['id']}"
        self.make_item(self.days[0])
        first = self.ok(self.client.post(f"{url}/add-to-day", json={"day_id": self.days[0]}), 201)
        self.assertEqual(
            (first["title"], first["source"], first["notes"], first["url"], first["position"]),
            ("숙소 A", "manual", "조식 포함", "https://example.com/room", 1),
        )
        second = self.ok(self.client.post(f"{url}/add-to-day", json={"day_id": self.days[1]}), 201)
        links = self.ok(self.client.get(self.url))[0]["itinerary_items"]
        self.assertEqual(
            links,
            [
                {"item_id": first["id"], "day_id": self.days[0], "date": "2026-10-03"},
                {"item_id": second["id"], "day_id": self.days[1], "date": "2026-10-04"},
            ],
        )
        self.ok(self.client.delete(f"/api/items/{first['id']}"), 204)
        self.assertEqual(len(self.ok(self.client.get(self.url))[0]["itinerary_items"]), 1)
        self.ok(self.client.delete(url), 204)
        self.ok(self.client.delete(url), 204)
        self.assertEqual(self.ok(self.client.get(self.url)), [])
        self.assertEqual(self.client.patch(url, json={}).status_code, 404)
        self.assertEqual(self.client.post(f"{url}/add-to-day", json={"day_id": self.days[0]}).status_code, 404)
        self.assertEqual(len(self.ok(self.client.get(f"/api/days/{self.days[1]}/items"))), 1)
        self.ok(self.client.post(f"{url}/restore"))
        self.ok(self.client.post(f"{url}/restore"))

        other = self.make_trip(name="other")
        response = self.client.post(f"{url}/add-to-day", json={"day_id": other["days"][0]["id"]})
        self.error(response, 422, "invalid_reference")

    def test_limit(self):
        self.add()
        with mock.patch("app.routers.saved_places.MAX_TRIP_SAVED_PLACES", 1):
            response = self.client.post(self.url, json={"category_id": self.category, "title": "b"})
        self.error(response, 422, "limit_reached")


if __name__ == "__main__":
    unittest.main()
