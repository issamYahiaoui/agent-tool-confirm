"""Create the spent-token table.

Same table, columns and index as ts/migrations/0000_spent_tokens.sql, so Python and TypeScript
services can share one database whichever tool created it.

Revision ID: countersign_0000
Revises:
Create Date: 2026-12-14
"""

import sqlalchemy as sa
from alembic import op

revision = "countersign_0000"
down_revision = None
branch_labels = ("countersign",)
depends_on = None


def upgrade() -> None:
    op.create_table(
        "countersign_spent_tokens",
        sa.Column("jti", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("spent_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("jti", name="countersign_spent_tokens_pkey"),
    )
    op.create_index("countersign_spent_tokens_expires_at_idx", "countersign_spent_tokens", ["expires_at"])


def downgrade() -> None:
    op.drop_index("countersign_spent_tokens_expires_at_idx", table_name="countersign_spent_tokens")
    op.drop_table("countersign_spent_tokens")
