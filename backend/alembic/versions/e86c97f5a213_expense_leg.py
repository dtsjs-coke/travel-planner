"""실제 지출과 이동 구간의 연결. 기존 지출과 분담 내역은 그대로 둔다."""

from alembic import op
import sqlalchemy as sa

revision = "e86c97f5a213"
down_revision = "f5b9d2a86c31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "expense_leg",
        sa.Column("expense_id", sa.Integer(), sa.ForeignKey("expense.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("from_item_id", sa.Integer(), sa.ForeignKey("itinerary_item.id", ondelete="CASCADE"), nullable=False),
        sa.Column("to_item_id", sa.Integer(), sa.ForeignKey("itinerary_item.id", ondelete="CASCADE"), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("expense_leg")
