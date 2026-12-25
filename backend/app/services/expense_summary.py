"""지출 정산 계산(v2 명세 8.4, 8.5). 순수 함수 — DB와 HTTP를 모른다.

금액은 모두 통화의 최소 단위 정수다. 응답에 낼 때만 `to_amount`로 바꾼다.
"""

import datetime as dt
from collections.abc import Iterable, Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class ExpenseRow:
    id: int
    amount_minor: int
    currency: str
    base_amount_minor: int | None  # None = 환율 미정
    payer_id: int | None
    share_person_ids: tuple[int, ...]
    category_id: int | None
    payment_method_id: int | None
    spent_on: dt.date


def to_amount(minor: int, decimals: int) -> int | float:
    return minor if decimals == 0 else minor / 10**decimals


def split_even(total: int, person_ids: list[int], expense_id: int) -> dict[int, int]:
    ids = sorted(person_ids)
    n = len(ids)
    quotient, remainder = divmod(total, n)
    start = expense_id % n
    return {p: quotient + (1 if (i - start) % n < remainder else 0) for i, p in enumerate(ids)}


def build_transfers(net: dict[int, int]) -> list[tuple[int, int, int]]:  # (보낼 사람, 받을 사람, 금액)
    net = {p: v for p, v in net.items() if v}
    out = []
    for debtor in sorted(p for p, v in net.items() if v < 0):  # 1) 딱 맞는 짝
        match = next((c for c in sorted(net) if net[c] == -net[debtor]), None)
        if match is not None:
            out.append((debtor, match, -net[debtor]))
            net[debtor] = net[match] = 0
    while any(net.values()):  # 2) 큰 금액끼리
        debtor = min(net, key=lambda p: (net[p], p))
        creditor = min(net, key=lambda p: (-net[p], p))
        amount = min(-net[debtor], net[creditor])
        out.append((debtor, creditor, amount))
        net[debtor] += amount
        net[creditor] -= amount
    return out


def _add(bucket: dict, key, amount: int) -> None:
    total, count = bucket.get(key, (0, 0))
    bucket[key] = (total + amount, count + 1)


def build_summary(
    rows: Iterable[ExpenseRow],
    *,
    base_currency: str,
    participant_ids: Iterable[int],
    decimals: Mapping[str, int],
) -> dict:
    """`ExpenseSummary`. `rows`에는 지운 지출을 넣지 않는다."""
    rows = list(rows)
    in_trip = set(participant_ids)
    people_ids = set(in_trip)
    for row in rows:
        people_ids.update(row.share_person_ids)
        if row.payer_id is not None:
            people_ids.add(row.payer_id)

    paid = dict.fromkeys(people_ids, 0)
    share = dict.fromkeys(people_ids, 0)
    total = count = 0
    no_payer_count = no_payer_amount = 0
    no_rate_count = 0
    by_category: dict = {}
    by_method: dict = {}
    by_date: dict = {}
    by_currency: dict[str, list[int]] = {}  # [쓴 통화 합, 정산 금액 합, 건수]
    no_rate_by_currency: dict = {}

    for row in rows:
        bucket = by_currency.setdefault(row.currency, [0, 0, 0])
        bucket[0] += row.amount_minor
        bucket[2] += 1
        base = row.base_amount_minor
        if base is None:
            no_rate_count += 1
            _add(no_rate_by_currency, row.currency, row.amount_minor)
            continue
        bucket[1] += base
        total += base
        count += 1
        _add(by_category, row.category_id, base)
        _add(by_method, row.payment_method_id, base)
        _add(by_date, row.spent_on, base)
        if row.payer_id is None:
            no_payer_count += 1
            no_payer_amount += base
            continue
        if not row.share_person_ids:
            continue
        paid[row.payer_id] += base
        for person_id, part in split_even(base, list(row.share_person_ids), row.id).items():
            share[person_id] += part

    base_decimals = decimals[base_currency]

    def money(minor: int) -> int | float:
        return to_amount(minor, base_decimals)

    def choice_totals(bucket: dict) -> list[dict]:
        ordered = sorted(bucket.items(), key=lambda kv: (-kv[1][0], kv[0] is None, kv[0] or 0))
        return [{"choice_id": key, "amount": money(a), "count": c} for key, (a, c) in ordered]

    net = {p: paid[p] - share[p] for p in people_ids}
    return {
        "base_currency": base_currency,
        "total": money(total),
        "count": count,
        "people": [
            {
                "person_id": p,
                "in_trip": p in in_trip,
                "paid": money(paid[p]),
                "share": money(share[p]),
                "net": money(net[p]),
            }
            for p in sorted(people_ids)
        ],
        "transfers": [
            {"from_person_id": a, "to_person_id": b, "amount": money(v)}
            for a, b, v in build_transfers(net)
        ],
        "by_category": choice_totals(by_category),
        "by_payment_method": choice_totals(by_method),
        "by_date": [
            {"date": day, "amount": money(a), "count": c} for day, (a, c) in sorted(by_date.items())
        ],
        "by_currency": [
            {
                "currency": code,
                "amount": to_amount(amount, decimals[code]),
                "base_amount": money(base),
                "count": c,
            }
            for code, (amount, base, c) in sorted(by_currency.items())
        ],
        "excluded": {
            "no_payer": {"count": no_payer_count, "amount": money(no_payer_amount)},
            "no_rate": {
                "count": no_rate_count,
                "by_currency": [
                    {"currency": code, "amount": to_amount(a, decimals[code]), "count": c}
                    for code, (a, c) in sorted(no_rate_by_currency.items())
                ],
            },
        },
    }
