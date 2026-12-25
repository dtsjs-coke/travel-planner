"""v2-1: soft delete columns, itinerary_item.visited_at, trip.local_currency

Revision ID: c8e4a1d05f21
Revises: b7d3e9a41c06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'c8e4a1d05f21'
down_revision: Union[str, Sequence[str], None] = 'b7d3e9a41c06'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 전부 nullable 컬럼 추가다. 테이블 재작성도 백필도 없고, 옛 코드는 이 컬럼을 모른 채 계속 돈다.
    op.add_column('trip', sa.Column('deleted_at', sa.DateTime(), nullable=True))
    op.add_column('trip', sa.Column('local_currency', sa.String(), nullable=True))
    op.add_column('itinerary_item', sa.Column('deleted_at', sa.DateTime(), nullable=True))
    op.add_column('itinerary_item', sa.Column('visited_at', sa.DateTime(), nullable=True))
    op.add_column('checklist_item', sa.Column('deleted_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    # 주의: 지운 것으로 표시된 행이 다시 보이게 된다(로컬 전용, 운영에서는 쓰지 않는다).
    with op.batch_alter_table('checklist_item') as b:
        b.drop_column('deleted_at')
    with op.batch_alter_table('itinerary_item') as b:
        b.drop_column('visited_at')
        b.drop_column('deleted_at')
    with op.batch_alter_table('trip') as b:
        b.drop_column('local_currency')
        b.drop_column('deleted_at')
