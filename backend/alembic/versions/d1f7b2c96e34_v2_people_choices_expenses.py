"""v2-2: person, trip_participant, currency, choice, expense, expense_share + 기존 금액 이전

Revision ID: d1f7b2c96e34
Revises: c8e4a1d05f21
"""
import datetime as dt
import math
from decimal import ROUND_HALF_UP, Decimal
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'd1f7b2c96e34'
down_revision: Union[str, Sequence[str], None] = 'c8e4a1d05f21'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# 이 파일은 app 코드를 import하지 않는다. 나중에 앱 상수가 바뀌어도 과거 마이그레이션 결과가 같아야 한다.
CURRENCIES = [  # code, name, symbol, decimals
    ('KRW', '원', '₩', 0), ('USD', '달러', '$', 2), ('JPY', '엔', '¥', 0), ('EUR', '유로', '€', 2),
]
CHOICES = [  # kind, key, name, color, icon
    ('payment_method', 'credit_card', '신용카드', None, None),
    ('payment_method', 'debit_card', '체크카드', None, None),
    ('payment_method', 'cash', '현금', None, None),
    ('payment_method', 'transfer', '계좌이체·간편결제', None, None),
    ('expense_category', 'meal', '식사', None, 'bowl'),
    ('expense_category', 'cafe', '카페', None, 'cup'),
    ('expense_category', 'drink', '술', None, 'beer'),
    ('expense_category', 'lodging', '숙소', None, 'bed'),
    ('expense_category', 'transport', '교통', None, 'train'),
    ('expense_category', 'admission', '박물관·입장료', None, 'ticket'),
    ('expense_category', 'activity', '액티비티', None, 'flag'),
    ('expense_category', 'shopping', '기념품·쇼핑', None, 'bag'),
    ('expense_category', 'other', '기타', None, 'dots'),
]


def upgrade() -> None:
    now = dt.datetime.utcnow()
    bind = op.get_bind()

    # 1) 테이블 만들기 (참조되는 쪽부터)
    person = op.create_table(
        'person',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('member_key', sa.String(), nullable=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('member_key', name='uq_person_member_key'),
    )
    participant = op.create_table(
        'trip_participant',
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('person_id', sa.Integer(), sa.ForeignKey('person.id'), primary_key=True),
    )
    currency = op.create_table(
        'currency',
        sa.Column('code', sa.String(), primary_key=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('symbol', sa.String(), nullable=True),
        sa.Column('decimals', sa.Integer(), nullable=False),
        sa.Column('is_builtin', sa.Boolean(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
    )
    choice = op.create_table(
        'choice',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('kind', sa.String(), nullable=False),
        sa.Column('key', sa.String(), nullable=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('color', sa.String(), nullable=True),
        sa.Column('icon', sa.String(), nullable=True),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('kind', 'key', name='uq_choice_kind_key'),
    )
    expense = op.create_table(
        'expense',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('amount_minor', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(), sa.ForeignKey('currency.code'), nullable=False),
        sa.Column('base_currency', sa.String(), sa.ForeignKey('currency.code'), nullable=False),
        sa.Column('fx_rate', sa.Float(), nullable=True),
        sa.Column('fx_source', sa.String(), nullable=False),
        sa.Column('base_amount_minor', sa.BigInteger(), nullable=True),
        sa.Column('spent_on', sa.Date(), nullable=False),
        sa.Column('payer_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('payment_method_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=True),
        sa.Column('category_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=True),
        sa.Column('memo', sa.String(), nullable=True),
        sa.Column('itinerary_item_id', sa.Integer(),
                  sa.ForeignKey('itinerary_item.id', ondelete='SET NULL'), nullable=True),
        sa.Column('legacy_item_id', sa.Integer(),
                  sa.ForeignKey('itinerary_item.id', ondelete='SET NULL'), nullable=True),
        sa.Column('client_id', sa.String(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.UniqueConstraint('legacy_item_id', name='uq_expense_legacy_item_id'),
        sa.UniqueConstraint('client_id', name='uq_expense_client_id'),
    )
    op.create_index('ix_expense_trip_id', 'expense', ['trip_id'])
    share = op.create_table(
        'expense_share',
        sa.Column('expense_id', sa.Integer(), sa.ForeignKey('expense.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('person_id', sa.Integer(), sa.ForeignKey('person.id'), primary_key=True),
    )

    # 2) 기본 목록 넣기. id를 직접 적지 않는다(Postgres 시퀀스가 어긋나면 다음 INSERT가 PK 충돌).
    op.bulk_insert(currency, [
        dict(code=c, name=n, symbol=s, decimals=d, is_builtin=True, archived_at=None, created_at=now)
        for c, n, s, d in CURRENCIES
    ])
    op.bulk_insert(choice, [
        dict(kind=k, key=key, name=n, color=color, icon=icon, sort_order=i, archived_at=None, created_at=now)
        for i, (k, key, n, color, icon) in enumerate(CHOICES)
    ])

    # 3) 사람 두 명: 설정에 저장된 현재 이름을 그대로 옮긴다. 설정 행이 없으면 모델 기본값.
    row = bind.execute(sa.text(
        'SELECT participant_1_name, participant_2_name FROM app_settings WHERE id = 1')).first()
    names = tuple(row) if row else ('희경', '재승')
    op.bulk_insert(person, [
        dict(member_key=f'participant_{i}', name=name, archived_at=None, created_at=now)
        for i, name in enumerate(names, start=1)
    ])
    person_by_key = {k: pid for pid, k in bind.execute(sa.select(person.c.id, person.c.member_key))}

    # 4) 모든 기존 여행에 두 사람을 참여자로
    trips = bind.execute(sa.text('SELECT id, currency FROM trip')).all()
    if trips:
        op.bulk_insert(participant, [
            dict(trip_id=t.id, person_id=pid) for t in trips for pid in person_by_key.values()
        ])

    # 5) 일정에 적힌 금액 -> 지출. 원래 컬럼은 지우지도 고치지도 않는다(원본 백업 겸 되돌리기용).
    base_of = {t.id: (t.currency or '').strip().upper() or 'KRW' for t in trips}
    items = bind.execute(sa.text(
        'SELECT i.id, i.title, i.cost_amount, i.cost_currency, i.paid_by, d.trip_id '
        'FROM itinerary_item i JOIN day d ON d.id = i.day_id '
        'WHERE i.cost_amount IS NOT NULL ORDER BY i.id')).all()
    # DATE는 원문 SQL로 읽으면 SQLite가 문자열을 주므로 타입을 지정해 따로 읽는다.
    day_t = sa.table('day', sa.column('id', sa.Integer), sa.column('date', sa.Date))
    item_t = sa.table('itinerary_item', sa.column('id', sa.Integer), sa.column('day_id', sa.Integer))
    date_of = dict(bind.execute(
        sa.select(item_t.c.id, day_t.c.date).join(day_t, day_t.c.id == item_t.c.day_id)).all())

    decimals = {c: d for c, _n, _s, d in CURRENCIES}
    moved = skipped = 0
    for it in items:
        base = base_of[it.trip_id]
        cur = (it.cost_currency or '').strip().upper() or base
        # 정수로 바꿀 수 없는 값은 옮기지 않고 남겨 둔다. 여기서 예외를 던지면 서버가 뜨지 않는다.
        if not math.isfinite(it.cost_amount) or not 0 <= it.cost_amount <= 1e12:
            print(f'[v2] itinerary_item {it.id}: cost not moved (out of range)')
            skipped += 1
            continue
        for code in (cur, base):  # 목록에 없는 통화가 있으면 FK 실패 대신 등록하고 진행
            if code not in decimals:
                op.bulk_insert(currency, [dict(code=code, name=code, symbol=None, decimals=2,
                                               is_builtin=False, archived_at=None, created_at=now)])
                decimals[code] = 2
        minor = int((Decimal(str(it.cost_amount)) * 10 ** decimals[cur]).quantize(Decimal(1), ROUND_HALF_UP))
        same = cur == base
        bind.execute(sa.insert(expense).values(
            trip_id=it.trip_id, title=it.title, amount_minor=minor, currency=cur, base_currency=base,
            fx_rate=1.0 if same else None, fx_source='same' if same else 'none',
            base_amount_minor=minor if same else None, spent_on=date_of[it.id],
            payer_id=person_by_key.get(it.paid_by), itinerary_item_id=it.id, legacy_item_id=it.id,
            created_at=now, updated_at=now))
        moved += 1
    # 나눌 사람 = 두 사람 모두 (지금까지의 정산 규칙과 같다)
    ids = [r[0] for r in bind.execute(sa.select(expense.c.id))]
    if ids:
        op.bulk_insert(share, [dict(expense_id=e, person_id=p) for e in ids for p in person_by_key.values()])
    print(f'[v2] expenses moved={moved} skipped={skipped}')


def downgrade() -> None:
    # 새 화면에서 넣은 지출이 사라진다. 원래 일정 금액 컬럼은 그대로다. 로컬 전용.
    for t in ('expense_share', 'expense', 'choice', 'currency', 'trip_participant', 'person'):
        op.drop_table(t)
