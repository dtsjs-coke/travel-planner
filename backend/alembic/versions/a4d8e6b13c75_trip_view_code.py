"""여행별 보기용 접속코드(trip_view_code, ADR-0019)

새 테이블 하나만 만든다. 기존 테이블은 건드리지 않아 옛 서버도 이 스키마에서 그대로 돈다.

Revision ID: a4d8e6b13c75
Revises: e9a3c5d7b042
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'a4d8e6b13c75'
down_revision: Union[str, Sequence[str], None] = 'e9a3c5d7b042'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'trip_view_code',
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('code', sa.String(), nullable=False),
        sa.Column('key', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('code', name='uq_trip_view_code_code'),
    )


def downgrade() -> None:
    op.drop_table('trip_view_code')
