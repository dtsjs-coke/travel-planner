"""보기용 코드마다 지출을 보일지 정한다(trip_view_code.show_expenses)

이미 만든 코드는 지금처럼 지출이 보인다. 기본값이 있어 옛 서버도 이 스키마에서 그대로 돈다.

Revision ID: c3a7e1f50d28
Revises: a4d8e6b13c75
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'c3a7e1f50d28'
down_revision: Union[str, Sequence[str], None] = 'a4d8e6b13c75'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('trip_view_code', sa.Column('show_expenses', sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    op.drop_column('trip_view_code', 'show_expenses')
