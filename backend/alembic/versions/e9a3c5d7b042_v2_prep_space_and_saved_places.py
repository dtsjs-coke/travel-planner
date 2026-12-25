"""v2-3: 준비 공간(checklist 확장, trip_note), 관심 장소(saved_place), api_usage

Revision ID: e9a3c5d7b042
Revises: d1f7b2c96e34
"""
import datetime as dt
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'e9a3c5d7b042'
down_revision: Union[str, Sequence[str], None] = 'd1f7b2c96e34'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PLACE_CATEGORIES = [  # key, name, color, icon
    ('heritage', '유적지', '#7a3b12', 'gate'),
    ('museum', '박물관·미술관', '#6a2fb0', 'frame'),
    ('park', '공원', '#16804c', 'tree'),
    ('market', '시장', '#b85600', 'basket'),
    ('nature', '호수·자연', '#007b9e', 'wave'),
    ('sight', '명소·전망대', '#17389c', 'tower'),
    ('other', '기타', '#3b4852', 'dot'),
]


def upgrade() -> None:
    now = dt.datetime.utcnow()
    choice = sa.table('choice', *[sa.column(c, t) for c, t in (
        ('kind', sa.String), ('key', sa.String), ('name', sa.String), ('color', sa.String),
        ('icon', sa.String), ('sort_order', sa.Integer), ('created_at', sa.DateTime))])
    op.bulk_insert(choice, [
        dict(kind='place_category', key=k, name=n, color=c, icon=i, sort_order=idx, created_at=now)
        for idx, (k, n, c, i) in enumerate(PLACE_CATEGORIES)
    ])

    op.create_table(
        'saved_place',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('category_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('source', sa.String(), nullable=False),
        sa.Column('place_id', sa.String(), nullable=True),
        sa.Column('address', sa.String(), nullable=True),
        sa.Column('place_category', sa.String(), nullable=True),
        sa.Column('region_name', sa.String(), nullable=True),
        sa.Column('lat', sa.Float(), nullable=True),
        sa.Column('lng', sa.Float(), nullable=True),
        sa.Column('url', sa.String(), nullable=True),
        sa.Column('memo', sa.String(), nullable=True),
        sa.Column('added_by_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_saved_place_trip_id', 'saved_place', ['trip_id'])
    # SQLite는 FK가 붙은 컬럼을 ALTER로 더하지 못해 batch가 표를 다시 만든다(env.py 엔진은 FK 강제가 꺼져 있어
    # 그 과정에서 CASCADE가 일어나지 않는다). Postgres에서는 ALTER TABLE 두 줄이다.
    with op.batch_alter_table('itinerary_item') as b:
        b.add_column(sa.Column('saved_place_id', sa.Integer(), nullable=True))
        b.create_foreign_key('fk_itinerary_item_saved_place', 'saved_place',
                             ['saved_place_id'], ['id'], ondelete='SET NULL')

    with op.batch_alter_table('checklist_item') as b:
        b.add_column(sa.Column('kind', sa.String(), nullable=False, server_default='pack'))
        b.add_column(sa.Column('due_date', sa.Date(), nullable=True))
        b.add_column(sa.Column('assignee_id', sa.Integer(), nullable=True))
        b.create_foreign_key('fk_checklist_item_assignee', 'person', ['assignee_id'], ['id'])

    op.create_table(
        'trip_note',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('body', sa.String(), nullable=True),
        sa.Column('url', sa.String(), nullable=True),
        sa.Column('is_pinned', sa.Boolean(), nullable=False),
        sa.Column('author_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('booking_date', sa.Date(), nullable=True),
        sa.Column('booking_time', sa.Time(), nullable=True),
        sa.Column('booking_code', sa.String(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_trip_note_trip_id', 'trip_note', ['trip_id'])
    op.create_table(
        'trip_note_reply',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('note_id', sa.Integer(), sa.ForeignKey('trip_note.id', ondelete='CASCADE'), nullable=False),
        sa.Column('text', sa.String(), nullable=False),
        sa.Column('author_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_trip_note_reply_note_id', 'trip_note_reply', ['note_id'])
    op.create_table(
        'api_usage',
        sa.Column('day', sa.Date(), primary_key=True),
        sa.Column('feature', sa.String(), primary_key=True),
        sa.Column('count', sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    for t in ('api_usage', 'trip_note_reply', 'trip_note'):
        op.drop_table(t)
    with op.batch_alter_table('checklist_item') as b:
        b.drop_constraint('fk_checklist_item_assignee', type_='foreignkey')
        b.drop_column('assignee_id')
        b.drop_column('due_date')
        b.drop_column('kind')
    with op.batch_alter_table('itinerary_item') as b:
        b.drop_constraint('fk_itinerary_item_saved_place', type_='foreignkey')
        b.drop_column('saved_place_id')
    op.drop_table('saved_place')
    op.execute("DELETE FROM choice WHERE kind = 'place_category'")
