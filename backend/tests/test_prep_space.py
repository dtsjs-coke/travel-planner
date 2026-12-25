import unittest
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)


class ChecklistTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}/checklist"

    def test_old_request_gets_defaults(self):
        item = self.ok(self.client.post(self.url, json={"text": "여권"}), 201)
        self.assertEqual((item["kind"], item["due_date"], item["assignee_id"]), ("pack", None, None))

    def test_todo_fields(self):
        item = self.ok(
            self.client.post(
                self.url, json={"text": "환전", "kind": "todo", "due_date": "2026-10-01", "assignee_id": 2}
            ),
            201,
        )
        changed = self.ok(
            self.client.patch(f"/api/checklist/{item['id']}", json={"due_date": None, "assignee_id": None})
        )
        self.assertEqual((changed["kind"], changed["due_date"], changed["assignee_id"]), ("todo", None, None))
        self.assertEqual(self.client.patch(f"/api/checklist/{item['id']}", json={"kind": None}).status_code, 422)
        self.assertEqual(self.client.post(self.url, json={"text": "x", "kind": "buy"}).status_code, 422)
        for response in (
            self.client.post(self.url, json={"text": "x", "assignee_id": 99}),
            self.client.patch(f"/api/checklist/{item['id']}", json={"assignee_id": 99}),
        ):
            self.error(response, 422, "invalid_reference")

    def test_bulk_skips_same_text(self):
        self.ok(self.client.post(self.url, json={"text": "여권"}), 201)
        result = self.ok(
            self.client.post(
                f"{self.url}/bulk",
                json={
                    "items": [
                        {"text": " 여 권 ", "kind": "pack"},
                        {"text": "USB 충전기"},
                        {"text": "usb충전기"},
                        {"text": "환전하기", "kind": "todo"},
                    ]
                },
            ),
            201,
        )
        self.assertEqual([i["text"] for i in result["created"]], ["USB 충전기", "환전하기"])
        self.assertEqual(result["skipped"], ["여 권", "usb충전기"])
        too_many = {"items": [{"text": str(i)} for i in range(51)]}
        self.assertEqual(self.client.post(f"{self.url}/bulk", json=too_many).status_code, 422)

    def test_limit(self):
        with mock.patch("app.routers.checklist.MAX_TRIP_CHECKLIST_ITEMS", 1):
            response = self.client.post(f"{self.url}/bulk", json={"items": [{"text": "a"}, {"text": "b"}]})
            self.error(response, 422, "limit_reached")
        self.assertEqual(self.ok(self.client.get(self.url)), [])


class NoteTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}/notes"

    def add(self, **fields):
        return self.ok(self.client.post(self.url, json={"kind": "other", "title": "t", **fields}), 201)

    def titles(self):
        return [n["title"] for n in self.ok(self.client.get(self.url))]

    def test_create_order_and_update(self):
        booking = self.add(
            kind="booking", title="숙소", body="체크인 15시", url="https://example.com", author_id=1,
            is_pinned=True, booking_date="2026-10-03", booking_time="15:00", booking_code="ABC123",
        )
        self.add(title="첫째")
        self.add(title="둘째")
        self.assertEqual(self.titles(), ["숙소", "둘째", "첫째"])
        changed = self.ok(self.client.patch(f"/api/notes/{booking['id']}", json={"kind": "food"}))
        self.assertEqual((changed["booking_code"], changed["booking_time"]), ("ABC123", "15:00:00"))
        for bad in ({"title": None}, {"kind": None}, {"is_pinned": None}, {"url": "javascript:alert(1)"}, {"url": "ftp://a"}):
            response = self.client.patch(f"/api/notes/{booking['id']}", json=bad)
            self.assertEqual(response.status_code, 422, bad)
        response = self.client.post(self.url, json={"kind": "other", "title": "x", "author_id": 99})
        self.error(response, 422, "invalid_reference")

    def test_replies_delete_and_restore(self):
        note = self.add()
        replies_url = f"/api/notes/{note['id']}/replies"
        first = self.ok(self.client.post(replies_url, json={"text": "하나", "author_id": 2}), 201)
        self.ok(self.client.post(replies_url, json={"text": "둘"}), 201)
        self.assertEqual(self.client.post(replies_url, json={"text": "x" * 301}).status_code, 422)
        replies = lambda: [r["text"] for r in self.ok(self.client.get(self.url))[0]["replies"]]  # noqa: E731
        self.assertEqual(replies(), ["하나", "둘"])

        reply_url = f"/api/note-replies/{first['id']}"
        self.ok(self.client.delete(reply_url), 204)
        self.ok(self.client.delete(reply_url), 204)
        self.assertEqual(replies(), ["둘"])
        self.ok(self.client.post(f"{reply_url}/restore"))
        self.ok(self.client.post(f"{reply_url}/restore"))
        self.assertEqual(replies(), ["하나", "둘"])

        note_url = f"/api/notes/{note['id']}"
        self.ok(self.client.delete(note_url), 204)
        self.ok(self.client.delete(note_url), 204)
        self.assertEqual(self.titles(), [])
        self.assertEqual(self.client.patch(note_url, json={}).status_code, 404)
        self.assertEqual(self.client.post(replies_url, json={"text": "x"}).status_code, 404)
        self.assertEqual(self.client.post(f"{reply_url}/restore").status_code, 404)
        self.ok(self.client.post(f"{note_url}/restore"))
        self.ok(self.client.post(f"{note_url}/restore"))
        self.assertEqual(self.titles(), ["t"])
        for url in ("/api/notes/999", "/api/note-replies/999"):
            self.assertEqual(self.client.delete(url).status_code, 404)

    def test_limits_and_deleted_trip(self):
        note = self.add()
        with mock.patch("app.routers.notes.MAX_TRIP_NOTES", 1), mock.patch(
            "app.routers.notes.MAX_NOTE_REPLIES", 0
        ):
            self.error(self.client.post(self.url, json={"kind": "other", "title": "x"}), 422, "limit_reached")
            self.error(self.client.post(f"/api/notes/{note['id']}/replies", json={"text": "x"}), 422, "limit_reached")
        self.ok(self.client.delete(f"/api/trips/{self.trip['id']}"), 204)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.patch(f"/api/notes/{note['id']}", json={}).status_code, 404)


if __name__ == "__main__":
    unittest.main()
