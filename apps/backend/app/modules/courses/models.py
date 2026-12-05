from sqlalchemy import JSON, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PracticeCourse(Base):
    __tablename__ = "practice_courses"

    code: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    training_year: Mapped[int | None] = mapped_column(Integer)
    credits: Mapped[int | None] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(64))
    position: Mapped[int] = mapped_column(Integer)


class CourseQuestionOverride(Base):
    """Editorial overrides for stable IDs from PostgreSQL or the shared study library."""

    __tablename__ = "course_question_overrides"

    question_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    decision: Mapped[dict] = mapped_column(JSON)
