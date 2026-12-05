"""Course IDs from editorial decisions and explicit import provenance."""

import json
from functools import lru_cache

from sqlalchemy import select

from app.core.config import get_settings

# Exact external IDs in data/processed/qa_items.jsonl, all with course_id B21CN1.
PILOT_IDS = frozenset(f"ORTHO_B21CN1_Q_{number:04}" for number in range(1, 19))


def course_candidates(metadata, rubric_metadata):
    question_fields = metadata.get("dataset_fields") or {}
    rubric_fields = rubric_metadata.get("dataset_fields") or {}
    approved_rubric = (metadata.get("approved_package") or {}).get("payload", {}).get("rubric", {})
    explicit = {
        code
        for code in (
            question_fields.get("course_id"),
            rubric_fields.get("course_id"),
            approved_rubric.get("course_id"),
        )
        if isinstance(code, str) and code
    }
    # The pilot crosswalk is valid only for the importer that recorded the original IDs.
    if metadata.get("batch") == "bank-expansion-20261116" and PILOT_IDS.intersection(
        metadata.get("original_ids") or []
    ):
        explicit.add("B21CN1")
    if len(explicit) > 1:
        return []
    return sorted(explicit)



# Scope of the project catalog, independent of the curriculum roster.
ACTIVE = {
    "B21CN1": "Xử trí ban đầu và các vấn đề cấp cứu chấn thương chỉnh hình.",
    "B21CN7": "Tổn thương, chẩn đoán và điều trị chi trên.",
    "B21CN8": "Tổn thương, chẩn đoán và điều trị chi dưới.",
    "B21CN10": "Chấn thương cột sống cổ, ngực và thắt lưng.",
}


@lru_cache(maxsize=4)
def _load_decisions(path, modified):
    entries = {}
    with path.open(encoding="utf8") as src:
        for line in src:
            item = json.loads(line)
            if item["id"] in entries:
                raise ValueError("Duplicate course decision")
            entries[item["id"]] = item
    return entries


def defaults():
    path = get_settings().knowledge_data_root / "curriculum/course-question-decisions.jsonl"
    return _load_decisions(path, path.stat().st_mtime_ns) if path.is_file() else {}


async def decisions(session):
    from app.modules.courses.models import CourseQuestionOverride

    overrides = await session.scalars(select(CourseQuestionOverride))
    return defaults() | {r.question_id: r.decision for r in overrides}


def decision_codes(decision):
    if not decision or decision["status"] not in {"assigned", "multiple"}:
        return []
    return [c for c in dict.fromkeys([decision["primary"], *decision["related"]]) if c in ACTIVE]
