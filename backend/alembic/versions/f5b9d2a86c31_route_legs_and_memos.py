"""이동수단(itinerary_item.leg_*)과 경로 메모(route_memo)

칸 세 개는 모두 비워 둘 수 있고 표 하나를 더할 뿐이라, 옛 서버도 이 스키마에서 그대로 돈다.

Revision ID: f5b9d2a86c31
Revises: c3a7e1f50d28
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'f5b9d2a86c31'
down_revision: Union[str, Sequence[str], None] = 'c3a7e1f50d28'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('itinerary_item', sa.Column('leg_from_id', sa.Integer(), nullable=True))
    op.add_column('itinerary_item', sa.Column('leg_mode', sa.String(), nullable=True))
    op.add_column('itinerary_item', sa.Column('leg_memo', sa.String(), nullable=True))
    op.create_table(
        'route_memo',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('day_id', sa.Integer(), sa.ForeignKey('day.id', ondelete='CASCADE'), nullable=False),
        sa.Column('after_item_id', sa.Integer(), sa.ForeignKey('itinerary_item.id', ondelete='SET NULL'), nullable=True),
        sa.Column('position', sa.Integer(), nullable=False),
        sa.Column('text', sa.String(), nullable=False),
        sa.Column('time', sa.Time(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_route_memo_day_id', 'route_memo', ['day_id'])


def downgrade() -> None:
    op.drop_index('ix_route_memo_day_id', table_name='route_memo')
    op.drop_table('route_memo')
    op.drop_column('itinerary_item', 'leg_memo')
    op.drop_column('itinerary_item', 'leg_mode')
    op.drop_column('itinerary_item', 'leg_from_id')
