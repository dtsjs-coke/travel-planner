from tests import support


class PlanFeatures(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        trip = self.make_trip()
        self.trip = trip["id"]
        self.a, self.b, self.c = [d["id"] for d in trip["days"]]

    def days(self):
        return self.ok(self.client.get(f"/api/trips/{self.trip}/bundle"))["days"]

    def pin(self, item, enabled=True):
        self.ok(self.client.post(f"/api/items/{item}/lodging", json={"enabled": enabled}), 204)

    def test_stay_follows_edits_and_pins_both_ends(self):
        h = self.make_item(self.a, "호텔", notes="예약", start_time="20:00")["id"]
        x = self.make_item(self.a, "공항")["id"]
        self.pin(h)
        self.pin(h)
        self.make_item(self.a, "시장")
        self.make_item(self.b, "카페", position=0)
        self.ok(self.client.patch(f"/api/items/{h}", json={"title": "숙소", "address": "제주"}))
        first, second, _ = self.days()
        self.assertEqual([i["title"] for i in first["items"]], ["공항", "시장", "숙소"])
        start, cafe = second["items"]
        self.assertEqual((start["departure_from_id"], start["title"], start["address"]), (h, "숙소", "제주"))
        self.assertIsNone(start["notes"])
        self.assertIsNone(start["start_time"])
        self.ok(self.client.post(f"/api/days/{self.b}/items/reorder", json={
            "ordered_item_ids": [cafe["id"], start["id"]]
        }), 409)
        self.ok(self.client.delete(f"/api/items/{start['id']}"), 409)
        self.ok(self.client.post(f"/api/days/{self.a}/archive", json={"item_ids": [x, h]}), 409)
        self.pin(x)
        self.assertEqual(self.days()[1]["items"][0]["departure_from_id"], x)
        self.pin(x, False)
        self.assertEqual(self.days()[1]["items"], [cafe | {"position": 0}])

    def test_archive_preserves_notes_and_moves_group_in_route_order(self):
        x = self.make_item(self.a, "A", notes="https://example.org", cost_amount=1000, cost_currency="KRW")["id"]
        y = self.make_item(self.a, "B")["id"]
        z = self.make_item(self.a, "C")["id"]
        self.ok(self.client.post(f"/api/days/{self.a}/memos", json={"after_item_id": x, "text": "메모"}), 201)
        self.ok(self.client.post(f"/api/days/{self.a}/archive", json={"item_ids": [z, x]}), 204)
        first = self.days()[0]
        self.assertEqual([i["id"] for i in first["items"]], [y])
        self.assertEqual([i["id"] for i in first["archived_items"]], [x, z])
        self.assertEqual(first["memos"], [])
        self.assertEqual(first["archived_memos"][0]["text"], "메모")
        url = f"/api/items/{x}/unarchive"
        other = self.make_trip()["days"][0]["id"]
        self.ok(self.client.post(url, json={"target_day_id": other}), 422)
        self.ok(self.client.post(url, json={"target_day_id": self.b}), 204)
        self.ok(self.client.post(url, json={"target_day_id": self.b}), 409)
        second = self.days()[1]
        self.assertEqual([i["id"] for i in second["items"]], [x, z])
        self.assertEqual(second["items"][0]["notes"], "https://example.org")
        self.assertEqual(second["items"][0]["cost_amount"], 1000)
        self.assertEqual(second["memos"][0]["after_item_id"], x)

    def test_restore_original_slots_and_extend_last_day(self):
        h = self.make_item(self.c, "H")["id"]
        self.pin(h)
        ids = [self.make_item(self.c, t)["id"] for t in "ABC"]
        self.ok(self.client.post(f"/api/days/{self.c}/archive", json={"item_ids": ids[::2]}), 204)
        self.ok(self.client.delete(f"/api/days/{self.c}"), 409)
        self.ok(self.client.post(f"/api/items/{ids[0]}/unarchive", json={"target_day_id": self.c}), 204)
        self.assertEqual([i["id"] for i in self.days()[2]["items"]], [*ids, h])
        self.ok(self.client.patch(f"/api/trips/{self.trip}", json={"end_date": "2026-10-06"}))
        self.assertEqual(self.days()[3]["items"][0]["departure_from_id"], h)
