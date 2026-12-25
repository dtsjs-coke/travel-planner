"""옛 프론트가 일정의 금액 칸으로 보낸 값(v2 명세 8.6, 14장)."""

import unittest

from tests import support  # noqa: I001  (app보다 먼저)

from sqlmodel import Session, select

from app.db import engine
from app.models import Expense, ItineraryItem, Trip


class LegacyCostTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.day = self.trip["days"][1]
        self.url = f"/api/trips/{self.trip['id']}/expenses"

    def old(self, item, status=200, **fields):
        """옛 화면의 수정."""
        return self.ok(self.client.patch(f"/api/items/{item['id']}", json=fields), status)

    def new(self, expense, **fields):
        """새 화면의 수정."""
        return self.ok(self.client.patch(f"/api/expenses/{expense['id']}", json=fields))

    def expenses(self) -> list[dict]:
        return self.ok(self.client.get(self.url))["expenses"]

    def only(self) -> dict:
        [expense] = self.expenses()
        return expense

    def stored(self) -> int:
        """지운 것까지 포함한 지출 수."""
        with Session(engine) as db:
            return len(db.exec(select(Expense.id)).all())

    def settlement(self) -> dict:
        return self.ok(self.client.get(f"/api/trips/{self.trip['id']}/settlement"))

    def test_1_add_item_with_cost(self):
        item = self.make_item(self.day["id"], "라멘", cost_amount=3200.5, paid_by="participant_2")
        e = self.only()
        self.assertEqual((e["title"], e["spent_on"], e["itinerary_item_id"]), ("라멘", self.day["date"], item["id"]))
        self.assertEqual((e["amount"], e["currency"], e["base_amount"], e["fx_source"]), (3201, "KRW", 3201, "same"))
        self.assertEqual(e["payer_id"], 2)
        self.assertEqual([s["person_id"] for s in e["shares"]], [1, 2])
        self.assertEqual((item["cost_amount"], item["paid_by"]), (3200.5, "participant_2"))

        self.make_item(self.day["id"], "금액 없음", paid_by="participant_1")
        self.make_item(self.day["id"], "공짜", cost_amount=0)
        self.assertEqual([x["title"] for x in self.expenses()], ["공짜", "라멘"])

    def test_1_shares_follow_trip_participants(self):
        self.ok(self.client.post("/api/people", json={"name": "민수", "trip_id": self.trip["id"]}), 201)
        self.make_item(self.day["id"], cost_amount=100)
        self.assertEqual([s["person_id"] for s in self.only()["shares"]], [1, 2, 3])

    def test_2_change_amount(self):
        item = self.make_item(self.day["id"], cost_amount=1000, paid_by="participant_1")
        e = self.new(self.only(), title="새 제목", memo="메모", payer_id=2, share_person_ids=[2])
        self.old(item, cost_amount=2500)
        after = self.only()
        self.assertEqual((after["amount"], after["base_amount"]), (2500, 2500))
        for field in ("id", "title", "memo", "payer_id"):
            self.assertEqual(after[field], e[field], field)
        self.assertEqual(after["shares"], [{"person_id": 2, "amount": 2500}])

    def test_2_amount_uses_the_saved_rate(self):
        item = self.make_item(self.day["id"], cost_amount=1000)
        self.new(self.only(), currency="JPY", fx_rate=9.35)
        self.old(item, cost_amount=3200)
        e = self.only()
        self.assertEqual((e["amount"], e["currency"], e["base_amount"], e["fx_rate"]), (3200, "JPY", 29920, 9.35))

    def test_3_payer_only_keeps_amount_from_new_screen(self):
        item = self.make_item(self.day["id"], cost_amount=1000, paid_by="participant_1")
        self.new(self.only(), amount=7777)
        self.old(item, paid_by="participant_2")
        e = self.only()
        self.assertEqual((e["amount"], e["base_amount"], e["payer_id"]), (7777, 7777, 2))
        self.old(item, paid_by=None)
        self.assertIsNone(self.only()["payer_id"])

    def test_4_clear_amount(self):
        item = self.make_item(self.day["id"], cost_amount=1000)
        self.old(item, cost_amount=None)
        self.assertEqual((self.expenses(), self.stored()), ([], 1))
        self.old(item, cost_amount=None)
        self.old(item, paid_by="participant_1")
        self.assertEqual((self.expenses(), self.stored()), ([], 1))

    def test_5_clear_then_enter_again(self):
        item = self.make_item(self.day["id"], cost_amount=1000, paid_by="participant_1")
        first = self.only()
        self.old(item, cost_amount=None)
        self.old(item, paid_by="participant_2")  # 금액이 없는 동안 바꾼 낸 사람
        self.old(item, cost_amount=500)
        e = self.only()
        self.assertEqual((e["id"], e["amount"], e["payer_id"], self.stored()), (first["id"], 500, 2, 1))

    def test_5_deleted_on_new_screen_comes_back_only_with_amount(self):
        item = self.make_item(self.day["id"], cost_amount=1000)
        self.ok(self.client.delete(f"/api/expenses/{self.only()['id']}"), 204)
        self.old(item, paid_by="participant_2")
        self.assertEqual(self.expenses(), [])
        self.old(item, cost_amount=1200)
        e = self.only()
        self.assertEqual((e["amount"], e["payer_id"], self.stored()), (1200, 2, 1))

    def test_6_payer_first_then_amount(self):
        item = self.make_item(self.day["id"])
        self.old(item, paid_by="participant_2")
        self.assertEqual(self.stored(), 0)
        self.old(item, cost_amount=900)
        e = self.only()
        self.assertEqual((e["amount"], e["payer_id"]), (900, 2))

    def test_7_other_fields_do_not_touch_expense(self):
        item = self.make_item(self.day["id"], "a", cost_amount=1000)
        before = self.new(self.only(), amount=1)
        self.old(item, title="b", notes="n", is_must_visit=True)
        self.assertEqual(self.only(), before)

    def test_foreign_and_unknown_currency(self):
        item = self.make_item(self.day["id"], cost_amount=12.345, cost_currency=" thb ")
        e = self.only()
        self.assertEqual((e["amount"], e["currency"], e["base_amount"], e["fx_source"]), (12.35, "THB", None, "none"))
        self.old(item, cost_currency=None)  # 비우면 여행 통화
        e = self.only()
        self.assertEqual((e["amount"], e["currency"], e["base_amount"]), (12, "KRW", 12))

    def test_too_large_amount_changes_nothing(self):
        item = self.make_item(self.day["id"], cost_amount=5)
        response = self.client.patch(f"/api/items/{item['id']}", json={"cost_amount": 1e13, "title": "x"})
        self.error(response, 422, "amount_too_large")
        self.assertEqual(self.only()["amount"], 5)
        [saved] = self.ok(self.client.get(f"/api/days/{self.day['id']}/items"))
        self.assertEqual((saved["cost_amount"], saved["title"]), (5, item["title"]))

    def test_old_value_skipped_by_migration_does_not_block_payer(self):
        item = self.make_item(self.day["id"])
        for bad in (-5.0, 1e13):
            with Session(engine) as db:
                row = db.get(ItineraryItem, item["id"])
                row.cost_amount = bad
                db.add(row)
                db.commit()
            self.old(item, paid_by="participant_1")
        self.assertEqual(self.stored(), 0)

    def test_long_title_can_be_saved_back(self):
        self.make_item(self.day["id"], "가" * 150, cost_amount=1)
        e = self.only()
        self.assertEqual(self.new(e, title=e["title"], amount=2)["amount"], 2)

    def test_old_settlement_shape_and_numbers(self):
        a = self.make_item(self.day["id"], cost_amount=1000, paid_by="participant_1")
        self.make_item(self.day["id"], cost_amount=400, paid_by="participant_2")
        self.make_item(self.day["id"], cost_amount=70)
        self.make_item(self.day["id"], cost_amount=3200, cost_currency="JPY", paid_by="participant_1")
        one = {"key": "participant_1", "name": "희경"}
        two = {"key": "participant_2", "name": "재승"}
        expected = {
            "trip_id": self.trip["id"],
            "currency": "KRW",
            "participants": [one, two],
            "per_person": [
                {"participant": one, "paid": 1000, "item_count": 1},
                {"participant": two, "paid": 400, "item_count": 1},
            ],
            "total": 1400,
            "per_person_share": 700,
            "transfer": {"from_participant": two, "to_participant": one, "amount": 300},
            "unassigned_amount": 70,
            "unassigned_item_count": 1,
            "excluded_currencies": [{"currency": "JPY", "amount": 3200, "item_count": 1}],
            "has_mixed_currency": True,
        }
        self.assertEqual(self.settlement(), expected)

        # 옛 화면에서만 입력하면 새 정산도 같은 결론이다.
        summary = self.ok(self.client.get(self.url))["summary"]
        self.assertEqual(summary["total"], 1470)
        self.assertEqual(summary["excluded"]["no_payer"], {"count": 1, "amount": 70})
        self.assertEqual(summary["transfers"], [{"from_person_id": 2, "to_person_id": 1, "amount": 300}])

        # 새 화면의 수정은 옛 정산에 나타나지 않는다(옛 카드의 금액과 합계가 서로 맞는다).
        expense = next(e for e in self.expenses() if e["itinerary_item_id"] == a["id"])
        self.new(expense, amount=5000)
        self.assertEqual(self.settlement(), expected)


class TripCurrencyTest(support.ApiTestCase):
    def test_currency_is_locked_once_used(self):
        trip = self.make_trip()
        url = f"/api/trips/{trip['id']}"
        self.assertEqual(self.ok(self.client.patch(url, json={"currency": " usd "}))["currency"], "USD")
        self.ok(self.client.patch(url, json={"currency": "KRW"}))
        for bad in (None, " "):
            self.assertEqual(self.client.patch(url, json={"currency": bad}).status_code, 422)

        e = self.ok(self.client.post(f"{url}/expenses", json={"title": "x", "amount": 1}), 201)
        self.ok(self.client.patch(url, json={"currency": "krw", "name": "새 이름"}))
        self.error(self.client.patch(url, json={"currency": "USD", "name": "z"}), 409, "currency_in_use")
        self.ok(self.client.delete(f"/api/expenses/{e['id']}"), 204)
        self.error(self.client.patch(url, json={"currency": "USD"}), 409, "currency_in_use")
        self.assertEqual(self.ok(self.client.get(url))["name"], "새 이름")

    def test_unnormalized_saved_currency_is_the_same_currency(self):
        trip = self.make_trip()
        with Session(engine) as db:
            row = db.get(Trip, trip["id"])
            row.currency = " krw"
            db.add(row)
            db.commit()
        url = f"/api/trips/{trip['id']}"
        self.ok(self.client.post(f"{url}/expenses", json={"title": "x", "amount": 1}), 201)
        self.assertEqual(self.ok(self.client.patch(url, json={"currency": "KRW"}))["currency"], "KRW")


if __name__ == "__main__":
    unittest.main()
