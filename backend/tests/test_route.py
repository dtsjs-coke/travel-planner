import datetime as dt
import unittest

from tests import support  # noqa: I001  (app보다 먼저)

from sqlmodel import Session

from app.db import engine
from app.models import ItineraryItem, RouteMemo


class RouteCase(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}"
        self.d1, self.d2, self.d3 = (d["id"] for d in self.trip["days"])
        self.a, self.b, self.c = (self.make_item(self.d1, t)["id"] for t in "abc")

    def day(self, day_id=None) -> dict:
        body = self.ok(self.client.get(f"{self.url}/bundle"))
        return next(d for d in body["days"] if d["id"] == (day_id or self.d1))

    def legs(self, *legs, day=None, status=200):
        rows = [dict(zip(("from_item_id", "to_item_id", "mode", "memo"), leg)) for leg in legs]
        return self.ok(self.client.put(f"/api/days/{day or self.d1}/legs", json={"legs": rows}), status)

    def shown_legs(self, day_id=None) -> list[tuple]:
        """화면과 같은 규칙: 바로 앞 장소에서 오는 길일 때만 쓴다."""
        items = self.day(day_id)["items"]
        return [
            (i["leg_mode"], i["leg_memo"]) if i["leg_from_id"] == before["id"] else (None, None)
            for before, i in zip(items, items[1:])
        ]

    def memo(self, text="메모", status=201, day=None, **fields):
        return self.ok(self.client.post(f"/api/days/{day or self.d1}/memos", json={"text": text, **fields}), status)

    def reorder(self, *ids):
        self.ok(self.client.post(f"/api/days/{self.d1}/items/reorder", json={"ordered_item_ids": list(ids)}))

    def delete_item(self, item_id):
        self.ok(self.client.delete(f"/api/items/{item_id}"), 204)

    def restore_item(self, item_id):
        self.ok(self.client.post(f"/api/items/{item_id}/restore"))

    def layout(self, day_id=None) -> list[str]:
        """화면(`features/plan/route.ts`)과 같은 규칙으로 늘어놓은 하루."""
        day = self.day(day_id)
        ids = [i["id"] for i in day["items"]]
        slots: list[list[str]] = [[] for _ in range(len(ids) + 1)]
        for m in day["memos"]:
            after = m["after_item_id"]
            slot = ids.index(after) + 1 if after in ids else min(m["position"], len(ids))
            slots[slot].append(f"({m['text']})")
        out = [*slots[0]]
        for item, memos in zip(day["items"], slots[1:]):
            out += [item["title"], *memos]
        return out


class LegTest(RouteCase):
    def test_set_change_and_clear(self):
        self.assertEqual(self.shown_legs(), [(None, None)] * 2)
        rows = self.legs((self.a, self.b, "rail", " 공항 급행 "))
        self.assertEqual((rows[0]["id"], rows[0]["leg_mode"], rows[0]["leg_memo"]), (self.b, "rail", "공항 급행"))
        self.legs((self.b, self.c, "taxi", ""))
        self.assertEqual(self.shown_legs(), [("rail", "공항 급행"), ("taxi", None)])
        self.legs((self.a, self.b, "car"))  # 보내지 않은 칸은 그대로
        self.assertEqual(self.shown_legs()[0], ("car", "공항 급행"))
        url, pair = f"/api/days/{self.d1}/legs", {"from_item_id": self.a, "to_item_id": self.b}
        self.ok(self.client.put(url, json={"legs": [{**pair, "memo": "1번 출구"}]}))
        self.assertEqual(self.shown_legs()[0], ("car", "1번 출구"))
        self.legs((self.a, self.b, None, None))
        self.assertEqual(self.shown_legs()[0], (None, None))

    def test_whole_day_at_once(self):
        self.legs((self.a, self.b, "rail", "메모"))
        self.legs((self.a, self.b, "car"), (self.b, self.c, "car"))
        self.assertEqual(self.shown_legs(), [("car", "메모"), ("car", None)])

    def test_follows_the_pair_not_the_place(self):
        self.legs((self.a, self.b, "taxi", "x"), (self.b, self.c, "walk", None))
        self.reorder(self.b, self.a, self.c)
        self.assertEqual(self.shown_legs(), [(None, None)] * 2)
        self.reorder(self.a, self.b, self.c)
        self.assertEqual(self.shown_legs(), [("taxi", "x"), ("walk", None)])
        self.delete_item(self.b)
        self.assertEqual(self.shown_legs(), [(None, None)])
        self.restore_item(self.b)
        self.assertEqual(self.shown_legs(), [("taxi", "x"), ("walk", None)])

    def test_memo_of_another_pair_is_not_carried_over(self):
        self.legs((self.a, self.b, "taxi", "a에서 오는 길"))
        self.reorder(self.c, self.b, self.a)
        self.legs((self.c, self.b, "walk"))
        self.assertEqual(self.shown_legs()[0], ("walk", None))

    def test_refuses_bad_input(self):
        other = self.make_item(self.d2, "x")["id"]
        url = f"/api/days/{self.d1}/legs"
        for legs, status in (
            ([], 422),
            ([{"from_item_id": self.a, "to_item_id": self.b, "mode": "rocket"}], 422),
            ([{"from_item_id": self.a}], 422),
            ([{"from_item_id": self.a, "to_item_id": self.b, "mode": "walk", "memo": "가" * 201}], 422),
            ([{"from_item_id": self.a, "to_item_id": other, "mode": "walk"}], 404),
            ([{"from_item_id": other, "to_item_id": self.b, "mode": "walk"}], 404),
        ):
            with self.subTest(legs):
                self.assertEqual(self.client.put(url, json={"legs": legs}).status_code, status)
        self.delete_item(self.c)
        # 하나라도 틀리면 아무것도 바꾸지 않는다.
        self.legs((self.a, self.b, "walk"), (self.b, self.c, "walk"), status=404)
        self.assertEqual(self.shown_legs(), [(None, None)])
        self.assertEqual(self.client.put("/api/days/999/legs", json={"legs": []}).status_code, 422)
        self.legs((self.a, self.b, "walk"), day=999, status=404)

    def test_old_item_edit_does_not_touch_the_leg(self):
        self.legs((self.a, self.b, "bus", "m"))
        self.ok(self.client.patch(f"/api/items/{self.b}", json={"notes": "n", "leg_mode": "car"}))
        self.assertEqual(self.shown_legs()[0], ("bus", "m"))


class MemoTest(RouteCase):
    def test_create_edit_delete_restore(self):
        made = self.memo(" 교통카드 충전 ", time="09:05", after_item_id=self.a)
        self.assertEqual((made["text"], made["time"], made["after_item_id"]), ("교통카드 충전", "09:05:00", self.a))
        self.assertEqual(self.layout(), ["a", "(교통카드 충전)", "b", "c"])
        url = f"/api/memos/{made['id']}"
        self.ok(self.client.patch(url, json={"text": "환전"}))
        self.assertEqual(self.day()["memos"][0]["time"], "09:05:00")
        self.ok(self.client.patch(url, json={"time": None, "after_item_id": self.c}))
        self.assertEqual(self.layout(), ["a", "b", "c", "(환전)"])
        self.ok(self.client.patch(url, json={"after_item_id": None}))
        self.assertEqual(self.layout(), ["(환전)", "a", "b", "c"])
        self.assertIsNone(self.day()["memos"][0]["time"])
        for _ in range(2):
            self.ok(self.client.delete(url), 204)
        self.assertEqual(self.day()["memos"], [])
        self.assertEqual(self.client.patch(url, json={"text": "x"}).status_code, 404)
        for _ in range(2):
            self.ok(self.client.post(f"{url}/restore"))
        self.assertEqual(self.layout(), ["(환전)", "a", "b", "c"])

    def test_refuses_bad_input(self):
        other = self.make_item(self.d2, "x")["id"]
        for fields, status in (
            ({"text": "  "}, 422),
            ({"text": "가" * 501}, 422),
            ({"time": "25:00"}, 422),
            ({"after_item_id": other}, 404),
            ({"after_item_id": 999}, 404),
        ):
            with self.subTest(fields):
                self.memo(status=status, **fields)
        self.memo(day=999, status=404)
        made = self.memo()
        for body, status in (({"text": None}, 422), ({"text": ""}, 422), ({"after_item_id": other}, 404)):
            self.assertEqual(self.client.patch(f"/api/memos/{made['id']}", json=body).status_code, status)
        self.assertEqual(self.client.delete("/api/memos/999").status_code, 404)

    def test_limit(self):
        for _ in range(50):
            made = self.memo()
        self.error(self.client.post(f"/api/days/{self.d1}/memos", json={"text": "x"}), 422, "limit_reached")
        self.ok(self.client.delete(f"/api/memos/{made['id']}"), 204)
        self.memo()

    def test_follows_the_place_before_it(self):
        self.memo("m", after_item_id=self.b)
        self.reorder(self.c, self.b, self.a)
        self.assertEqual(self.layout(), ["c", "b", "(m)", "a"])
        # 다른 날로 옮기고 되돌리기
        self.ok(self.client.post(f"/api/items/{self.b}/move", json={"target_day_id": self.d2}))
        self.assertEqual((self.layout(), self.layout(self.d2)), (["c", "a"], ["b", "(m)"]))
        self.ok(self.client.post(f"/api/items/{self.b}/move", json={"target_day_id": self.d1}))
        self.reorder(self.a, self.b, self.c)
        self.assertEqual(self.layout(), ["a", "b", "(m)", "c"])

    def test_stays_when_the_place_is_deleted(self):
        self.memo("m", after_item_id=self.b)
        self.delete_item(self.b)
        self.assertEqual(self.layout(), ["a", "(m)", "c"])
        self.restore_item(self.b)
        self.assertEqual(self.layout(), ["a", "b", "(m)", "c"])
        self.delete_item(self.b)
        # 30일 뒤 장소가 아주 없어져도 그 자리에 남는다.
        with Session(engine) as db:
            row = db.get(ItineraryItem, self.b)
            row.deleted_at = dt.datetime.utcnow() - dt.timedelta(days=31)
            db.add(row)
            db.commit()
        gone = self.make_item(self.d2, "x")["id"]
        self.delete_item(gone)  # 정리를 부른다
        with Session(engine) as db:
            self.assertIsNone(db.get(ItineraryItem, self.b))
        self.assertEqual(self.layout(), ["a", "(m)", "c"])

    def test_deleted_memo_comes_back_next_to_its_place(self):
        made = self.memo("m", after_item_id=self.b)
        self.ok(self.client.delete(f"/api/memos/{made['id']}"), 204)
        self.ok(self.client.post(f"/api/items/{self.b}/move", json={"target_day_id": self.d2}))
        self.ok(self.client.post(f"/api/memos/{made['id']}/restore"))
        self.assertEqual(self.layout(self.d2), ["b", "(m)"])

    def test_purge(self):
        old, new = self.memo("old"), self.memo("new")
        for made in (old, new):
            self.ok(self.client.delete(f"/api/memos/{made['id']}"), 204)
        with Session(engine) as db:
            row = db.get(RouteMemo, old["id"])
            row.deleted_at = dt.datetime.utcnow() - dt.timedelta(days=31)
            db.add(row)
            db.commit()
        self.delete_item(self.a)
        self.assertEqual(self.client.post(f"/api/memos/{old['id']}/restore").status_code, 404)
        self.ok(self.client.post(f"/api/memos/{new['id']}/restore"))

    def test_deleted_trip(self):
        made = self.memo()
        self.ok(self.client.delete(self.url), 204)
        self.memo(status=404)
        for method, url in (("patch", ""), ("post", "/restore")):
            response = getattr(self.client, method)(f"/api/memos/{made['id']}{url}", json={})
            self.assertEqual(response.status_code, 404)
        self.legs((self.a, self.b, "walk"), status=404)

    def test_other_features_do_not_see_memos(self):
        self.memo("비밀메모", after_item_id=self.a, time="10:00")
        self.assertEqual([i["title"] for i in self.ok(self.client.get(f"/api/days/{self.d1}/items"))], ["a", "b", "c"])
        self.assertNotIn("비밀메모", self.client.get(f"{self.url}/export.ics").text)


class CarryTest(RouteCase):
    def setUp(self):
        super().setUp()
        self.legs((self.a, self.b, "rail", "급행"), (self.b, self.c, "walk", None))
        self.memo("맨앞")
        self.memo("b뒤", after_item_id=self.b, time="12:00")

    def test_copy(self):
        self.memo("지운메모")
        memo = self.day()["memos"][-1]["id"]
        self.ok(self.client.delete(f"/api/memos/{memo}"), 204)
        self.delete_item(self.a)
        original = self.day()
        body = {"name": "복사", "start_date": "2026-12-01"}
        for include, titles in ((["items"], ["(맨앞)", "b", "(b뒤)", "c"]), (["notes"], [])):
            with self.subTest(include):
                made = self.ok(self.client.post(f"{self.url}/copy", json={**body, "include": include}), 201)
                source, self.url = self.url, f"/api/trips/{made['id']}"
                day = made["days"][0]["id"]
                self.assertEqual(self.layout(day), titles)
                if titles:
                    self.assertEqual(self.shown_legs(day), [("walk", None)])
                    # 앞 장소를 복사하지 않은 길은 남기지 않는다.
                    self.assertIsNone(self.day(day)["items"][0]["leg_memo"])
                    ids = {i["id"] for i in original["items"]} | {m["id"] for m in original["memos"]}
                    copied = self.day(day)
                    self.assertFalse(ids & {copied["items"][0]["id"], copied["items"][0]["leg_from_id"]})
                self.url = source
        self.assertEqual(self.day(), original)

    def test_moving_the_trip_dates(self):
        self.make_item(self.d2, "d")
        change = {"start_date": "2026-11-01", "end_date": "2026-11-01", "day_shift": "keep_order"}
        self.ok(self.client.patch(self.url, json=change))
        self.assertEqual(self.layout(), ["(맨앞)", "a", "b", "(b뒤)", "c", "d"])
        self.assertEqual(self.shown_legs(), [("rail", "급행"), ("walk", None), (None, None)])

    def test_merging_a_day_with_memos_into_another(self):
        d = self.make_item(self.d2, "d")["id"]
        self.memo("d앞", day=self.d2)
        self.memo("d뒤", day=self.d2, after_item_id=d)
        self.ok(self.client.patch(self.url, json={"end_date": "2026-10-03", "day_shift": "keep_order"}))
        self.assertEqual(self.layout(), ["(맨앞)", "a", "b", "(b뒤)", "c", "(d앞)", "d", "(d뒤)"])

    def test_viewers_can_read_them(self):
        code = self.ok(self.client.put(f"{self.url}/view-code", json={}))["code"]
        viewer = support.TestClient(support.app)
        self.addCleanup(viewer.close)
        self.ok(viewer.post("/api/auth/login", json={"passcode": code}))
        self.assertEqual(self.ok(viewer.get(f"{self.url}/bundle"))["days"][0], self.day())


if __name__ == "__main__":
    unittest.main()
