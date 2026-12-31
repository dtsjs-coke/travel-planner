import datetime as dt
import unittest
from types import SimpleNamespace
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)


class ExpenseTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}/expenses"

    def add(self, status=201, **fields):
        payload = {"title": "x", "amount": 1000, **fields}
        return self.ok(self.client.post(self.url, json=payload), status)

    def patch(self, expense, **fields):
        return self.ok(self.client.patch(f"/api/expenses/{expense['id']}", json=fields))

    def listing(self):
        return self.ok(self.client.get(self.url))

    def test_leg_is_one_real_expense_with_normal_settlement_and_retry(self):
        day = self.trip["days"][1]
        a, b = [self.make_item(day["id"], title)["id"] for title in ("공항", "숙소")]
        leg = {"from_item_id": a, "to_item_id": b}
        payload = dict(title="택시", leg=leg, currency="JPY", fx_rate=9, payer_id=1, client_id="taxi-1")
        fare = self.add(**payload)
        self.assertEqual(self.add(status=200, **payload)["id"], fare["id"])
        self.assertEqual((fare["spent_on"], fare["itinerary_item_id"], fare["leg"]), (day["date"], None, leg))
        listing = self.listing()
        self.assertEqual(listing["expenses"], [fare])
        self.assertEqual(listing["summary"]["total"], 9000)
        self.assertEqual(listing["summary"]["transfers"], [{"from_person_id": 2, "to_person_id": 1, "amount": 4500}])
        updated = self.patch(fare, title="공항 택시", amount=1200)
        self.assertEqual(updated["leg"], leg)
        self.assertEqual(self.listing()["summary"]["total"], 10800)
        url = f"/api/expenses/{fare['id']}"
        self.assertEqual(self.client.patch(url, json={"itinerary_item_id": b}).status_code, 422)
        self.ok(self.client.delete(url), 204)
        self.assertEqual(self.listing()["summary"]["total"], 0)
        self.assertEqual(self.ok(self.client.post(f"{url}/restore"))["leg"], leg)
        trip_url = f"/api/trips/{self.trip['id']}"
        code = self.ok(self.client.put(f"{trip_url}/view-code", json={}))["code"]
        with support.TestClient(support.app) as viewer:
            self.ok(viewer.post("/api/auth/login", json={"passcode": code}))
            self.assertEqual(self.ok(viewer.get(f"{trip_url}/bundle"))["expenses"][0]["leg"], leg)
            self.ok(self.client.patch(f"{trip_url}/view-code", json={"show_expenses": False}))
            hidden = self.ok(viewer.get(f"{trip_url}/bundle"))
            self.assertEqual((hidden["expenses"], hidden["expense_summary"]["total"]), ([], 0))
            self.assertNotIn("공항 택시", str(hidden))

    def test_leg_requires_live_adjacent_items_in_this_trip(self):
        day = self.trip["days"][0]["id"]
        a, b, c = [self.make_item(day, title)["id"] for title in "abc"]
        other_day = self.make_item(self.trip["days"][1]["id"])["id"]
        other_trip = self.make_trip()
        x, y = [self.make_item(other_trip["days"][0]["id"], title)["id"] for title in "xy"]
        for start, end in [(a, a), (a, c), (b, a), (a, other_day), (x, y), (a, x)]:
            self.add(status=422, leg={"from_item_id": start, "to_item_id": end})
        leg = {"from_item_id": a, "to_item_id": b}
        self.add(status=422, leg=leg, itinerary_item_id=b)
        self.assertEqual(self.listing()["expenses"], [])
        self.add(leg=leg)
        self.add(leg=leg, title="통행료", amount=500)
        self.ok(self.client.delete(f"/api/items/{a}"), 204)
        self.add(status=422, leg=leg)
        self.assertEqual(self.listing()["summary"]["total"], 1500)
        self.ok(self.client.post(f"/api/items/{a}/restore"))
        self.assertEqual([e["leg"] for e in self.listing()["expenses"]], [leg, leg])

    def test_link_existing_expense_and_choose_one_or_both(self):
        for keep, expected in [("incoming", 400), ("existing", 300), ("both", 700)]:
            with self.subTest(keep=keep):
                item = self.make_item(self.trip["days"][0]["id"])
                a = self.add(itinerary_item_id=item["id"], amount=300, payer_id=1)
                b = self.add(amount=400, payer_id=2)
                payload = {"target": item["id"], "keep": keep, "seen": {e["id"]: e["updated_at"] for e in [a, b]}}
                if keep != "both":
                    payload["duplicate_id"] = a["id"]
                url = f"/api/expenses/{b['id']}/link"
                result = self.ok(self.client.post(url, json=payload))
                self.assertEqual(result["itinerary_item_id"], item["id"])
                self.assertEqual(result["id"], (a if keep == "existing" else b)["id"])
                linked = [e for e in self.listing()["expenses"] if e["itinerary_item_id"] == item["id"]]
                self.assertEqual(sum(e["amount"] for e in linked), expected)
                self.assertIn(self.client.post(url, json=payload).status_code, (409, 422))
        self.assertEqual(self.listing()["summary"]["total"], 1400)

    def test_link_rejects_stale_or_unrelated_charge_and_supports_legs(self):
        a, b = [self.make_item(self.trip["days"][0]["id"])["id"] for _ in range(2)]
        other = self.make_item(self.make_trip()["days"][0]["id"])
        charge = self.add(amount=500)
        url = f"/api/expenses/{charge['id']}/link"
        body = {"target": other["id"], "keep": "both", "seen": {charge["id"]: charge["updated_at"]}}
        self.assertEqual(self.client.post(url, json=body).status_code, 422)
        old = self.add(itinerary_item_id=a)
        body["target"] = a
        self.assertEqual(self.client.post(url, json=body).status_code, 409)
        body["target"] = {"from_item_id": a, "to_item_id": b}
        invalid = {**body, "keep": "incoming", "duplicate_id": old["id"]}
        self.assertEqual(self.client.post(url, json=invalid).status_code, 422)
        saved = self.ok(self.client.post(url, json=body))
        self.assertEqual(saved["leg"], body["target"])
        unlinked = self.ok(self.client.post(url, json={"target": None, "seen": {saved["id"]: saved["updated_at"]}, "keep": "both"}))
        self.assertIsNone(unlinked["leg"])
        self.assertEqual(self.listing()["summary"]["total"], 1500)

    def test_compare_already_connected_duplicates_without_touching_other_charges(self):
        item = self.make_item(self.trip["days"][0]["id"])
        a, b, c = [self.add(amount=n, itinerary_item_id=item["id"]) for n in (300, 400, 500)]
        url = f"/api/expenses/{b['id']}/link"
        body = {"target": item["id"], "keep": "existing", "duplicate_id": a["id"],
                "seen": {e["id"]: e["updated_at"] for e in (a, b, c)}}
        self.patch(c, amount=600)
        self.assertEqual(self.client.post(url, json=body).status_code, 409)
        body["seen"] = {e["id"]: e["updated_at"] for e in self.listing()["expenses"]}
        self.ok(self.client.post(url, json=body))
        self.assertEqual(self.listing()["summary"]["total"], 900)
        self.assertEqual({e["id"] for e in self.listing()["expenses"]}, {a["id"], c["id"]})

    def money(self, e):
        return (e["amount"], e["currency"], e["base_amount"], e["fx_rate"], e["fx_source"])

    def test_spec_example(self):
        self.ok(self.client.post("/api/people", json={"name": "민수", "trip_id": self.trip["id"]}), 201)
        self.add(title="숙소", amount=100000, payer_id=1)
        ramen = self.add(title="라멘", amount=3200, currency="JPY", fx_rate=9.35, payer_id=2)
        ticket = self.add(
            title="입장권", amount=12.50, currency="USD", fx_rate=1462.3, payer_id=3, share_person_ids=[1, 3]
        )
        self.add(title="기념품", amount=50000, payer_id=2, share_person_ids=[2])

        self.assertEqual(self.money(ramen), (3200, "JPY", 29920, 9.35, "auto"))
        self.assertEqual([s["amount"] for s in ramen["shares"]], [9973, 9973, 9974])
        self.assertEqual(self.money(ticket)[:3], (12.5, "USD", 18279))
        self.assertEqual(ticket["shares"], [{"person_id": 1, "amount": 9139}, {"person_id": 3, "amount": 9140}])

        body = self.listing()
        summary = body["summary"]
        self.assertEqual([e["id"] for e in body["expenses"]], [4, 3, 2, 1])
        self.assertEqual((summary["base_currency"], summary["total"], summary["count"]), ("KRW", 198199, 4))
        self.assertEqual(
            summary["people"],
            [
                {"person_id": 1, "in_trip": True, "paid": 100000, "share": 52445, "net": 47555},
                {"person_id": 2, "in_trip": True, "paid": 79920, "share": 93307, "net": -13387},
                {"person_id": 3, "in_trip": True, "paid": 18279, "share": 52447, "net": -34168},
            ],
        )
        self.assertEqual(
            summary["transfers"],
            [
                {"from_person_id": 3, "to_person_id": 1, "amount": 34168},
                {"from_person_id": 2, "to_person_id": 1, "amount": 13387},
            ],
        )

    def test_dong_example_and_defaults(self):
        self.ok(self.client.post("/api/currencies", json={"code": "VND", "name": "동"}), 201)
        dong = self.add(amount=250000, currency="vnd", fx_rate=0.0521)
        self.assertEqual(dong["base_amount"], 13025)

        short = self.add(title="라멘", amount=3200)
        self.assertEqual(self.money(short), (3200, "KRW", 3200, 1.0, "same"))
        self.assertEqual([s["person_id"] for s in short["shares"]], [1, 2])
        self.assertIsNone(short["payer_id"])

        # UTC 15:30은 한국 시간으로 다음 날이다.
        clock = SimpleNamespace(utcnow=lambda: dt.datetime(2026, 10, 1, 15, 30))
        fake = SimpleNamespace(datetime=clock, timedelta=dt.timedelta, date=dt.date)
        with mock.patch("app.services.expenses.dt", fake):
            self.assertEqual(self.add()["spent_on"], "2026-10-02")
        item = self.make_item(self.trip["days"][1]["id"])
        self.assertEqual(self.add(itinerary_item_id=item["id"])["spent_on"], "2026-10-04")
        self.assertEqual(self.add(currency="KRW", fx_rate=5, base_amount=9)["base_amount"], 1000)

    def test_local_currency_is_the_default(self):
        from sqlmodel import Session

        from app.db import engine
        from app.models import Trip

        with Session(engine) as db:
            row = db.get(Trip, self.trip["id"])
            row.local_currency = "JPY"
            db.add(row)
            db.commit()
        expense = self.add()
        self.assertEqual(self.money(expense), (1000, "JPY", None, None, "none"))
        self.assertEqual([s["amount"] for s in expense["shares"]], [None, None])

    def test_amount_validation(self):
        for amount, currency in ((100.5, "KRW"), (1.234, "USD"), (0.5, "JPY")):
            response = self.client.post(self.url, json={"title": "x", "amount": amount, "currency": currency})
            self.error(response, 422, "too_many_decimals")
        for bad in (-1, 1e12 + 1, "abc", None):
            response = self.client.post(self.url, json={"title": "x", "amount": bad})
            self.assertEqual(response.status_code, 422, bad)
        for rate in (0, -1, 2e9):
            response = self.client.post(self.url, json={"title": "x", "amount": 1, "currency": "JPY", "fx_rate": rate})
            self.assertEqual(response.status_code, 422, rate)
        for extra in ({"fx_rate": 1e9}, {"base_amount": 1e16}):
            response = self.client.post(self.url, json={"title": "x", "amount": 1e12, "currency": "JPY", **extra})
            self.error(response, 422, "amount_too_large")
        self.assertEqual(self.add(amount=0)["amount"], 0)

    def test_charged_amount(self):
        e = self.add(amount=3200, currency="JPY", base_amount=30001)
        self.assertEqual(self.money(e), (3200, "JPY", 30001, 9.3753125, "charged"))
        self.assertEqual(self.money(self.patch(e, title="y", amount=3200)), self.money(e))
        changed = self.patch(e, amount=1000)
        self.assertEqual(self.money(changed), (1000, "JPY", 9375, 9.3753125, "manual"))
        zero = self.add(amount=0, currency="JPY", base_amount=100)
        self.assertEqual(self.money(zero), (0, "JPY", 100, None, "charged"))
        self.assertEqual(self.money(self.patch(zero, base_amount=None)), (0, "JPY", None, None, "none"))

    def test_patch_money(self):
        e = self.add(amount=3200, currency="JPY", fx_rate=9.35)
        e = self.patch(e, amount=1000)
        self.assertEqual(self.money(e), (1000, "JPY", 9350, 9.35, "auto"))
        e = self.patch(e, memo=" 메모 ", base_amount=None)
        self.assertEqual((e["memo"], e["base_amount"]), ("메모", 9350))
        e = self.patch(e, currency="USD")
        self.assertEqual(self.money(e), (1000, "USD", None, None, "none"))
        e = self.patch(e, fx_rate=1400)
        self.assertEqual(self.money(e), (1000, "USD", 1400000, 1400, "manual"))
        e = self.patch(e, fx_rate=None)
        self.assertEqual(self.money(e), (1000, "USD", None, None, "none"))
        e = self.patch(e, currency="KRW")
        self.assertEqual(self.money(e), (1000, "KRW", 1000, 1.0, "same"))
        e = self.patch(e, currency="JPY", fx_rate=9, fx_source="auto")
        self.assertEqual(self.money(e), (1000, "JPY", 9000, 9, "auto"))
        cents = self.add(amount=12.5, currency="USD")
        response = self.client.patch(f"/api/expenses/{cents['id']}", json={"currency": "JPY"})
        self.error(response, 422, "too_many_decimals")
        for bad in ({"amount": None}, {"title": None}, {"currency": None}, {"spent_on": None}, {"share_person_ids": []}, {"share_person_ids": None}):
            response = self.client.patch(f"/api/expenses/{e['id']}", json=bad)
            self.assertEqual(response.status_code, 422, bad)

    def test_same_client_id_saves_once(self):
        first = self.add(client_id="abc", amount=10)
        again = self.add(status=200, client_id="abc", amount=99)
        self.assertEqual(again, first)
        self.assertEqual(len(self.listing()["expenses"]), 1)
        other = self.make_trip(name="other")
        response = self.client.post(
            f"/api/trips/{other['id']}/expenses", json={"title": "x", "amount": 1, "client_id": "abc"}
        )
        self.error(response, 422, "invalid_reference")

    def test_references(self):
        other = self.make_trip(name="other")
        foreign = self.make_item(other["days"][0]["id"])
        for field, value in (
            ("itinerary_item_id", foreign["id"]),
            ("itinerary_item_id", 999),
            ("payer_id", 999),
            ("share_person_ids", [1, 999]),
            ("category_id", 1),  # 결제 수단 id
            ("payment_method_id", 999),
            ("currency", "XXX"),
        ):
            with self.subTest(field=field, value=value):
                response = self.client.post(self.url, json={"title": "x", "amount": 1, field: value})
                self.assertEqual(self.error(response, 422, "invalid_reference")["field"], field)
        e = self.add()
        response = self.client.patch(f"/api/expenses/{e['id']}", json={"itinerary_item_id": foreign["id"]})
        self.error(response, 422, "invalid_reference")

    def test_unsettled_and_solo(self):
        self.add(amount=500)  # 낸 사람 미정
        self.add(amount=3200, currency="JPY", payer_id=1)  # 환율 미정
        self.add(amount=700, payer_id=2, share_person_ids=[2])  # 혼자 쓴 돈
        deleted = self.add(amount=99999, payer_id=1)
        self.ok(self.client.delete(f"/api/expenses/{deleted['id']}"), 204)
        s = self.listing()["summary"]
        self.assertEqual((s["total"], s["count"]), (1200, 2))
        self.assertEqual(s["excluded"]["no_payer"], {"count": 1, "amount": 500})
        self.assertEqual(s["excluded"]["no_rate"]["count"], 1)
        self.assertEqual(s["transfers"], [])
        self.assertEqual([(p["paid"], p["share"]) for p in s["people"]], [(0, 0), (700, 700)])
        self.assertEqual(s["by_date"][0]["amount"], 1200)

    def test_limit(self):
        self.add()
        with mock.patch("app.routers.expenses.MAX_TRIP_EXPENSES", 1):
            response = self.client.post(self.url, json={"title": "x", "amount": 1})
        self.assertEqual(self.error(response, 422, "limit_reached")["limit"], 1)

    def test_requires_login(self):
        self.client.cookies.clear()
        for url in (self.url, "/api/people", "/api/choices", "/api/currencies"):
            self.assertEqual(self.client.get(url).status_code, 401, url)


if __name__ == "__main__":
    unittest.main()
