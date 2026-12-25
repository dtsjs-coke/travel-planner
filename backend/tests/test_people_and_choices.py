import unittest

from tests import support  # noqa: I001  (app보다 먼저)

from sqlmodel import Session

from app.db import engine
from app.models import AppSettings, SavedPlace


class PeopleTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()

    def add(self, name, **fields):
        return self.ok(self.client.post("/api/people", json={"name": name, **fields}), 201)

    def spend(self, **fields):
        payload = {"title": "x", "amount": 3000, **fields}
        return self.ok(self.client.post(f"/api/trips/{self.trip['id']}/expenses", json=payload), 201)

    def summary(self):
        return self.ok(self.client.get(f"/api/trips/{self.trip['id']}/expenses"))["summary"]

    def test_unused_deleted_used_archived(self):
        unused = self.add("민수", trip_id=self.trip["id"])
        self.assertEqual(unused, {"id": 3, "name": "민수", "is_member": False, "is_archived": False})
        self.assertEqual(self.ok(self.client.delete(f"/api/people/{unused['id']}")), {"result": "deleted"})

        used = self.add("지수", trip_id=self.trip["id"])
        self.spend(payer_id=used["id"])
        self.assertEqual(self.ok(self.client.delete(f"/api/people/{used['id']}")), {"result": "archived"})
        people = self.ok(self.client.get("/api/people"))
        self.assertTrue(next(p for p in people if p["id"] == used["id"])["is_archived"])
        # 참여자에서 빠진 사람도 정산에는 남는다.
        entry = next(p for p in self.summary()["people"] if p["person_id"] == used["id"])
        self.assertEqual((entry["in_trip"], entry["paid"]), (False, 3000))
        # 새 지출에는 고를 수 없다.
        response = self.client.post(
            f"/api/trips/{self.trip['id']}/expenses", json={"title": "x", "amount": 1, "payer_id": used["id"]}
        )
        self.assertEqual(self.error(response, 422, "invalid_reference")["field"], "payer_id")
        # 보관된 이름은 다시 쓸 수 있고, 그러면 옛 사람은 되살릴 수 없다.
        self.add("지수")
        self.error(
            self.client.patch(f"/api/people/{used['id']}", json={"is_archived": False}), 422, "duplicate_name"
        )

    def test_members_are_locked_and_names_unique(self):
        for response in (self.client.delete("/api/people/1"), self.client.patch("/api/people/2", json={"is_archived": True})):
            self.error(response, 409, "person_locked")
        self.add("Min")
        self.error(self.client.post("/api/people", json={"name": " min "}), 422, "duplicate_name")
        self.error(self.client.patch("/api/people/1", json={"name": "MIN"}), 422, "duplicate_name")
        self.assertEqual(self.client.patch("/api/people/1", json={"name": None}).status_code, 422)
        self.assertEqual(self.client.post("/api/people", json={"name": "x" * 21}).status_code, 422)
        self.error(self.client.post("/api/people", json={"name": "a", "trip_id": 999}), 422, "invalid_reference")

    def test_participants(self):
        url = f"/api/trips/{self.trip['id']}/participants"
        third = self.add("민수")
        for _ in range(2):
            result = self.ok(self.client.put(url, json={"person_ids": [1, 2, third["id"]]}))
            self.assertEqual([p["id"] for p in result], [1, 2, third["id"]])
        self.assertEqual(self.client.put(url, json={"person_ids": []}).status_code, 422)
        self.error(self.client.put(url, json={"person_ids": [999]}), 422, "invalid_reference")
        self.spend(payer_id=third["id"])
        self.ok(self.client.put(url, json={"person_ids": [1]}))
        people = {p["person_id"]: p["in_trip"] for p in self.summary()["people"]}
        self.assertEqual(people, {1: True, 2: False, third["id"]: False})

    def test_settings_compatibility(self):
        settings = self.ok(self.client.get("/api/settings"))
        self.assertEqual(
            settings["participants"],
            [{"key": "participant_1", "name": "희경"}, {"key": "participant_2", "name": "재승"}],
        )
        changed = self.ok(self.client.patch("/api/settings", json={"participants": {"participant_1": "H"}}))
        self.assertEqual(changed["participants"][0], {"key": "participant_1", "name": "H"})
        self.assertEqual(self.ok(self.client.get("/api/people"))[0]["name"], "H")
        self.ok(self.client.patch("/api/people/2", json={"name": "J"}))
        self.assertEqual(self.ok(self.client.get("/api/settings"))["participants"][1]["name"], "J")
        with Session(engine) as db:
            row = db.get(AppSettings, 1)
            self.assertEqual((row.participant_1_name, row.participant_2_name), ("H", "J"))
        duplicate = self.client.patch("/api/settings", json={"participants": {"participant_1": "j"}})
        self.assertEqual(duplicate.status_code, 422)
        self.add("민수")
        other = self.client.patch("/api/settings", json={"participants": {"participant_1": "민수"}})
        self.assertEqual(other.status_code, 422)
        self.assertIsInstance(other.json()["detail"], str)


class ChoiceTest(support.ApiTestCase):
    def choices(self, kind):
        return self.ok(self.client.get("/api/choices", params={"kind": kind}))

    def builtin(self, kind, key):
        return next(c for c in self.choices(kind) if c["key"] == key)

    def add(self, kind="place_category", name="관심 숙소", **fields):
        return self.ok(self.client.post("/api/choices", json={"kind": kind, "name": name, **fields}), 201)

    def test_create_update_and_revive(self):
        self.assertEqual(len(self.ok(self.client.get("/api/choices"))), 20)
        made = self.add(color="#1864AB", icon="lodging")
        self.assertEqual((made["sort_order"], made["color"], made["key"]), (7, "#1864ab", None))
        self.error(self.client.post("/api/choices", json={"kind": "place_category", "name": "관심 숙소"}), 422, "duplicate_name")
        for bad in ({"color": "red"}, {"icon": "A B"}):
            self.assertEqual(self.client.patch(f"/api/choices/{made['id']}", json=bad).status_code, 422)
        cleared = self.ok(self.client.patch(f"/api/choices/{made['id']}", json={"color": None}))
        self.assertIsNone(cleared["color"])
        self.ok(self.client.patch(f"/api/choices/{made['id']}", json={"is_archived": True}))
        again = self.add()
        self.assertEqual((again["id"], again["is_archived"]), (made["id"], False))

    def test_limit_per_kind(self):
        for i in range(50 - len(self.choices("payment_method"))):
            self.add("payment_method", f"p{i}")
        response = self.client.post("/api/choices", json={"kind": "payment_method", "name": "one more"})
        self.assertEqual(self.error(response, 422, "limit_reached")["limit"], 50)

    def test_delete_rules(self):
        trip = self.make_trip()
        locked = self.builtin("place_category", "park")
        other = self.builtin("expense_category", "other")
        for choice in (locked, other):
            self.error(self.client.delete(f"/api/choices/{choice['id']}"), 409, "builtin_locked")
        self.ok(self.client.patch(f"/api/choices/{locked['id']}", json={"name": "정원"}))

        unused = self.add("payment_method", "상품권")
        self.assertEqual(
            self.ok(self.client.delete(f"/api/choices/{unused['id']}")), {"result": "deleted", "moved": 0}
        )

        meal = self.builtin("expense_category", "meal")
        cash = self.builtin("payment_method", "cash")
        expense = self.ok(
            self.client.post(
                f"/api/trips/{trip['id']}/expenses", json={"title": "x", "amount": 1, "category_id": meal["id"]}
            ),
            201,
        )
        self.assertEqual(
            self.ok(self.client.delete(f"/api/choices/{meal['id']}")), {"result": "archived", "moved": 0}
        )
        # 보관된 값이 이미 저장돼 있으면 그대로 보내도 통과한다.
        self.ok(self.client.patch(f"/api/expenses/{expense['id']}", json={"category_id": meal["id"]}))
        response = self.client.post(
            f"/api/trips/{trip['id']}/expenses", json={"title": "x", "amount": 1, "category_id": meal["id"]}
        )
        self.error(response, 422, "invalid_reference")
        for target in (cash["id"], meal["id"], 999):
            response = self.client.delete(f"/api/choices/{meal['id']}", params={"move_to": target})
            self.error(response, 422, "invalid_reference")
        self.assertEqual(
            self.ok(self.client.delete(f"/api/choices/{meal['id']}", params={"move_to": other["id"]})),
            {"result": "deleted", "moved": 1},
        )

    def test_place_category_in_use(self):
        trip = self.make_trip()
        mine = self.add()
        target = self.builtin("place_category", "other")
        with Session(engine) as db:  # 관심 장소 API는 다음 작업이라 직접 넣는다.
            db.add(SavedPlace(trip_id=trip["id"], category_id=mine["id"], title="a", source="manual"))
            db.commit()
        for response in (
            self.client.delete(f"/api/choices/{mine['id']}"),
            self.client.patch(f"/api/choices/{mine['id']}", json={"is_archived": True}),
        ):
            self.assertEqual(self.error(response, 409, "category_in_use")["count"], 1)
        self.assertEqual(
            self.ok(self.client.delete(f"/api/choices/{mine['id']}", params={"move_to": target["id"]})),
            {"result": "deleted", "moved": 1},
        )


class CurrencyTest(support.ApiTestCase):
    def test_currency_rules(self):
        made = self.ok(self.client.post("/api/currencies", json={"code": "thb", "name": "바트", "symbol": "฿"}), 201)
        self.assertEqual((made["code"], made["decimals"], made["is_builtin"]), ("THB", 2, False))
        vnd = self.ok(self.client.post("/api/currencies", json={"code": "VND", "name": "동"}), 201)
        self.assertEqual(vnd["decimals"], 0)
        self.error(self.client.post("/api/currencies", json={"code": "THB", "name": "x"}), 422, "duplicate_name")
        self.assertEqual(
            self.ok(self.client.patch("/api/currencies/thb", json={"name": "태국 바트"}))["name"], "태국 바트"
        )
        self.error(self.client.delete("/api/currencies/KRW"), 409, "builtin_locked")
        self.assertEqual(self.ok(self.client.delete("/api/currencies/VND")), {"result": "deleted"})

        trip = self.make_trip()
        self.ok(
            self.client.post(f"/api/trips/{trip['id']}/expenses", json={"title": "x", "amount": 1, "currency": "THB"}),
            201,
        )
        self.assertEqual(self.ok(self.client.delete("/api/currencies/THB")), {"result": "archived"})
        response = self.client.post(
            f"/api/trips/{trip['id']}/expenses", json={"title": "x", "amount": 1, "currency": "THB"}
        )
        self.error(response, 422, "invalid_reference")
        revived = self.ok(
            self.client.post("/api/currencies", json={"code": "THB", "name": "바트", "decimals": 0}), 201
        )
        self.assertEqual((revived["decimals"], revived["is_archived"]), (2, False))

        self.ok(self.client.post("/api/currencies", json={"code": "GBP", "name": "파운드"}), 201)
        self.make_trip(currency="GBP", start_date=None, end_date=None)
        self.assertEqual(self.ok(self.client.delete("/api/currencies/GBP")), {"result": "archived"})


if __name__ == "__main__":
    unittest.main()
