"""공유용 코드마다 수정 허용을 따로 설정한다. 기존 코드는 읽기 전용이다."""

from alembic import op
import sqlalchemy as sa

revision = "39c22ee6f680"
down_revision = "e86c97f5a213"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("trip_view_code", sa.Column("allow_edit", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("trip_view_code", "allow_edit")
