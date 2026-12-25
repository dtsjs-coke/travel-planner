import datetime as dt
import random
import unittest

from app.services.expense_summary import ExpenseRow, build_summary, build_transfers, split_even

DAY = dt.date(2026, 10, 3)
DECIMALS = {"KRW": 0, "JPY": 0, "USD": 2}


def row(id, base, payer, shares, *, amount=None, currency="KRW", category=None, method=None, day=DAY):
    return ExpenseRow(
        id=id,
        amount_minor=base if amount is None else amount,
        currency=currency,
        base_amount_minor=base,
        payer_id=payer,
        share_person_ids=tuple(shares),
        category_id=category,
        payment_method_id=method,
        spent_on=day,
    )


# 명세 8.4의 예제 (1 희경, 2 재승, 3 민수)
EXAMPLE = [
    row(1, 100_000, 1, (1, 2, 3)),
    row(2, 29_920, 2, (1, 2, 3), amount=3200, currency="JPY"),
    row(3, 18_279, 3, (1, 3), amount=1250, currency="USD"),
    row(4, 50_000, 2, (2,)),
]


class SpecExampleTest(unittest.TestCase):
    def test_shares(self):
        self.assertEqual(split_even(100_000, [1, 2, 3], 1), {1: 33_333, 2: 33_334, 3: 33_333})
        self.assertEqual(split_even(29_920, [1, 2, 3], 2), {1: 9_973, 2: 9_973, 3: 9_974})
        self.assertEqual(split_even(18_279, [1, 3], 3), {1: 9_139, 3: 9_140})
        self.assertEqual(split_even(50_000, [2], 4), {2: 50_000})

    def test_summary(self):
        summary = build_summary(
            EXAMPLE, base_currency="KRW", participant_ids=[1, 2, 3], decimals=DECIMALS
        )
        self.assertEqual(summary["total"], 198_199)
        self.assertEqual(summary["count"], 4)
        self.assertEqual(
            [(p["paid"], p["share"], p["net"]) for p in summary["people"]],
            [(100_000, 52_445, 47_555), (79_920, 93_307, -13_387), (18_279, 52_447, -34_168)],
        )
        self.assertEqual(
            summary["transfers"],
            [
                {"from_person_id": 3, "to_person_id": 1, "amount": 34_168},
                {"from_person_id": 2, "to_person_id": 1, "amount": 13_387},
            ],
        )
        usd = next(c for c in summary["by_currency"] if c["currency"] == "USD")
        self.assertEqual(usd, {"currency": "USD", "amount": 12.5, "base_amount": 18_279, "count": 1})


class SummaryRulesTest(unittest.TestCase):
    def test_no_payer_and_no_rate(self):
        rows = [
            row(1, 1000, 1, (1, 2), category=8),
            row(2, 500, None, (1, 2)),
            row(3, None, 2, (1, 2), amount=3200, currency="JPY"),
            row(4, 300, 9, (9,), category=8, day=dt.date(2026, 10, 1)),
        ]
        s = build_summary(rows, base_currency="KRW", participant_ids=[1, 2], decimals=DECIMALS)
        self.assertEqual((s["total"], s["count"]), (1800, 3))
        self.assertEqual(s["total"], sum(p["paid"] for p in s["people"]) + s["excluded"]["no_payer"]["amount"])
        self.assertEqual(s["excluded"]["no_payer"], {"count": 1, "amount": 500})
        self.assertEqual(
            s["excluded"]["no_rate"],
            {"count": 1, "by_currency": [{"currency": "JPY", "amount": 3200, "count": 1}]},
        )
        self.assertEqual([(p["person_id"], p["in_trip"]) for p in s["people"]], [(1, True), (2, True), (9, False)])
        self.assertEqual(s["by_category"][0], {"choice_id": 8, "amount": 1300, "count": 2})
        self.assertEqual(s["by_category"][1], {"choice_id": None, "amount": 500, "count": 1})
        self.assertEqual([d["date"] for d in s["by_date"]], [dt.date(2026, 10, 1), DAY])
        jpy = next(c for c in s["by_currency"] if c["currency"] == "JPY")
        self.assertEqual(jpy["base_amount"], 0)

    def test_exact_pairs_first(self):
        self.assertEqual(
            build_transfers({1: -500, 2: -300, 3: 300, 4: 500}), [(1, 4, 500), (2, 3, 300)]
        )

    def test_random_invariants(self):
        rng = random.Random(20261224)
        for _ in range(3000):
            people = list(range(1, rng.randint(2, 8) + 1))
            rows = [
                row(
                    rng.randint(1, 10_000),
                    rng.choice([0, 1, rng.randint(0, 10**9)]),
                    rng.choice(people),
                    rng.sample(people, rng.randint(1, len(people))),
                )
                for _ in range(rng.randint(1, 10))
            ]
            s = build_summary(rows, base_currency="KRW", participant_ids=people, decimals=DECIMALS)
            net = {p["person_id"]: p["net"] for p in s["people"]}
            self.assertEqual(sum(net.values()), 0)
            for t in s["transfers"]:
                self.assertGreater(t["amount"], 0)
                net[t["from_person_id"]] += t["amount"]
                net[t["to_person_id"]] -= t["amount"]
            self.assertFalse(any(net.values()))
            self.assertLessEqual(len(s["transfers"]), len(people) - 1)


if __name__ == "__main__":
    unittest.main()
