"""겹친 요청. SQLite는 행 잠금이 없어 재현되지 않으므로 Postgres에서만 돈다.

`TEST_POSTGRES_URL`을 주고 실행한다(`tests/support.py`).
"""

import threading
import unittest

from tests import support  # noqa: I001  (app보다 먼저)

ROUNDS = 40


@unittest.skipUnless(support.POSTGRES_URL, "TEST_POSTGRES_URL이 있을 때만")
class ConcurrencyTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        self.trip = self.make_trip()
        self.url = f"/api/trips/{self.trip['id']}/expenses"

    def together(self, *calls) -> list[int]:
        barrier, codes = threading.Barrier(len(calls)), []

        def run(call):
            barrier.wait()
            codes.append(call().status_code)

        threads = [threading.Thread(target=run, args=(call,)) for call in calls]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        return sorted(codes)

    def patch(self, url, **fields):
        return lambda: self.client.patch(url, json=fields)

    def expenses(self) -> list[dict]:
        return self.ok(self.client.get(self.url))["expenses"]

    def test_old_amount_and_payer(self):
        day = self.trip["days"][0]["id"]
        for n in range(ROUNDS):
            item = self.make_item(day)["id"]
            url = f"/api/items/{item}"
            codes = self.together(
                self.patch(url, cost_amount=n + 1),
                self.patch(url, paid_by="participant_2"),
                self.patch(url, cost_amount=n + 1),
            )
            self.assertEqual(codes, [200] * 3)
            [expense] = [e for e in self.expenses() if e["itinerary_item_id"] == item]
            self.assertEqual((expense["amount"], expense["payer_id"]), (n + 1, 2))

    def test_expense_amount_rate_and_shares(self):
        for _ in range(ROUNDS):
            body = {"title": "x", "amount": 100, "currency": "JPY", "fx_rate": 9}
            expense = self.ok(self.client.post(self.url, json=body), 201)["id"]
            url = f"/api/expenses/{expense}"
            codes = self.together(
                self.patch(url, amount=200),
                self.patch(url, fx_rate=10),
                self.patch(url, share_person_ids=[1]),
                self.patch(url, share_person_ids=[2]),
            )
            self.assertEqual(codes, [200] * 4)
            [after] = [e for e in self.expenses() if e["id"] == expense]
            self.assertEqual((after["base_amount"], len(after["shares"])), (2000, 1))

    def test_same_client_id(self):
        body = {"title": "x", "amount": 1, "client_id": "same"}
        codes = self.together(*[lambda: self.client.post(self.url, json=body)] * 8)
        self.assertEqual(codes, [200] * 7 + [201])
        self.assertEqual(len(self.expenses()), 1)

    def test_view_code(self):
        url = f"/api/trips/{self.trip['id']}/view-code"
        seen: list[str] = []

        def call(method, path=url):
            response = self.client.request(method, path)
            if response.content:
                seen.append(response.json()["code"])
            return response

        for _ in range(ROUNDS):
            seen.clear()
            codes = self.together(*[lambda: call("PUT")] * 8)
            self.assertEqual((codes, len(set(seen))), ([200] * 8, 1))
            self.assertEqual(self.ok(self.client.get(url))["code"], seen[0])

            # 바꾸기, 만들기, 끄기가 겹쳐도 오류가 없고 코드는 하나 이하다.
            codes = self.together(
                *[lambda: call("POST", f"{url}/rotate")] * 3, lambda: call("PUT"), lambda: call("DELETE")
            )
            self.assertEqual(codes, [200] * 4 + [204])
            self.assertIn(self.ok(self.client.get(url))["code"], [None, *seen])
            self.ok(self.client.delete(url), 204)


if __name__ == "__main__":
    unittest.main()
