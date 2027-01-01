"""숙소 고정과 일정 보관함."""

from alembic import op
import sqlalchemy as sa

revision = "b487c963ea21"
down_revision = "39c22ee6f680"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("itinerary_item", sa.Column("is_lodging", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("itinerary_item", sa.Column("departure_from_id", sa.Integer()))
    op.add_column("itinerary_item", sa.Column("archive_group", sa.String(32)))


def downgrade() -> None:
    op.drop_column("itinerary_item", "archive_group")
    op.drop_column("itinerary_item", "departure_from_id")
    op.drop_column("itinerary_item", "is_lodging")
