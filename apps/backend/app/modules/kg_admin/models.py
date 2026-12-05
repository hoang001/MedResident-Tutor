from sqlalchemy import JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from app.common.models import TimestampMixin, UUIDPrimaryKeyMixin
from app.core.database import Base


class KGRecord(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "kg_admin_records"

    kind: Mapped[str] = mapped_column(String(20), index=True)
    state: Mapped[str] = mapped_column(String(24), index=True)
    actor: Mapped[str] = mapped_column(String(36))
    key: Mapped[str | None] = mapped_column(String(128), unique=True)
    data: Mapped[dict] = mapped_column(JSON)
