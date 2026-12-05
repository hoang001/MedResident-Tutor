"""Import the QA200 archive as unscored drafts in the local question bank."""
import argparse
import asyncio
import json
from collections import defaultdict
from pathlib import Path

from sqlalchemy import select, text

import app.main  # Register the application ORM mappings.
from app.common.enums import QuestionType, UserRole
from app.core.database import SessionFactory
from app.modules.documents.models import Document
from app.modules.documents.source_units import SourceUnit
from app.modules.questions.models import Question
from app.modules.users.models import User

DELIVERY = "qa200-20261123"


def rows(directory, name):
    return [json.loads(line) for line in (directory / name).read_text(encoding="utf-8").splitlines()]


async def run(directory, apply):
    records = rows(directory, "selected-200.jsonl")
    units = rows(directory, "source-units.jsonl")
    comparisons = {r["id"]: r["local"] for r in rows(directory, "local-comparison.jsonl")}
    corrections = {r["id"]: r for r in rows(directory, "change-log.jsonl")}
    assert len({r["id"] for r in records}) == len(records) == 200
    mapping = {}
    inserted = reused = corrected = 0
    async with SessionFactory() as session:
        await session.execute(text("SELECT pg_advisory_xact_lock(20261123200)"))
        actor = await session.scalar(select(User.id).where(User.role == UserRole.ADMIN).order_by(User.id).limit(1))
        if actor is None:
            raise RuntimeError("An existing local admin account is required")
        hashes = {r["source_sha256"] for r in units}
        documents = (await session.scalars(select(Document).where(Document.source_sha256.in_(hashes)))).all()
        candidates = defaultdict(list)
        for unit, doc in await session.execute(
            select(SourceUnit, Document).join(Document).where(Document.source_sha256.in_(hashes))
        ):
            if unit.pdf_page_start == unit.pdf_page_end:
                candidates[doc.source_sha256, unit.pdf_page_start, unit.content].append((unit, doc))
        for row in units:
            archive_id = row["source_unit_id"]
            digest, page = row["source_sha256"], row["pdf_page"]
            matches = sorted(
                candidates[digest, page, row["content"]],
                key=lambda pair: (pair[0].external_id != archive_id,
                                  pair[1].external_id != row["source_id"], pair[0].external_id),
            )
            if matches:
                unit, doc = matches[0]
                reused += 1
            else:
                doc = min((d for d in documents if d.source_sha256 == digest),
                          key=lambda d: (d.external_id != row["source_id"], d.external_id))
                unit = SourceUnit(
                    external_id=archive_id, document_id=doc.id, title=row["title"],
                    content=row["content"], pdf_page_start=page, pdf_page_end=page,
                    import_metadata={
                        "delivery": DELIVERY, "archive_source_id": row["source_id"],
                        "archive_source_unit_id": archive_id, "year": row["year"],
                        "content_sha256": row["content_sha256"], "raw_ocr_sha256": row["raw_ocr_sha256"],
                        "expert_review": {"status": "unverified"},
                    },
                )
                session.add(unit)
            mapping[archive_id] = {"source_unit_id": unit.external_id, "source_id": doc.external_id,
                                   "archive_source_id": row["source_id"], "pdf_page": page,
                                   "source_sha256": digest}
        await session.flush()
        existing = {q.external_id: q for q in await session.scalars(
            select(Question).where(Question.external_id.in_([r["id"] for r in records]))
        )}
        for row in records:
            def source(ref):
                actual = mapping[ref["source_unit_id"]]
                return {**ref, **actual, "archive_source_unit_id": ref["source_unit_id"]}

            ident = row["id"]
            draft = {
                **row,
                "delivery": DELIVERY,
                "key_points": [{**p, "sources": [source(ref) for ref in p["sources"]]} for p in row["key_points"]],
                "source_of_question": [source(ref) for ref in row["source_of_question"]],
                "local_alternate": comparisons.get(ident),
            }
            if ident in existing:
                question = existing[ident]
                metadata = question.import_metadata or {}
                imported = metadata.get("self_study_draft", {})
                revision = imported.get("imported_answer_revision", imported.get("answer_revision"))
                if imported.get("delivery") == DELIVERY and revision == row["answer_revision"]:
                    continue
                correction = corrections.get(ident, {})
                if not (imported.get("delivery") == DELIVERY
                        and question.bank_version == 1 and not question.is_available
                        and not metadata.get("self_study_release")
                        and revision == correction.get("incoming_answer_revision")
                        and row["answer_revision"] == correction.get("answer_revision")):
                    raise RuntimeError(f"Existing question requires manual reconciliation: {ident}")
                question.reference_answer = row["reference_answer"]
                question.import_metadata = {**metadata, "self_study_draft": draft | {
                    "previous_answer_revision": imported,
                }}
                question.bank_version += 1
                corrected += 1
                continue
            session.add(Question(
                external_id=ident, content=row["question"], reference_answer=row["reference_answer"],
                question_type=QuestionType.SHORT_ANSWER, created_by=actor, is_available=False,
                import_metadata={"origin": "admin_ui", "bank_review": {"status": "needs_review"},
                                 "authoring": {"topic": row["topic"]}, "self_study_draft": draft},
            ))
            inserted += 1
        await session.flush()
        if apply:
            await session.commit()
            (directory / "source-mapping.jsonl").write_text(
                "".join(json.dumps({"archive_source_unit_id": k, **v}) + "\n" for k, v in mapping.items()),
                encoding="utf-8",
            )
        else:
            await session.rollback()
    print(json.dumps({"applied": apply, "drafts_inserted": inserted, "drafts_existing": len(existing),
                      "drafts_corrected": corrected,
                      "sources_reused": reused, "sources_to_create": len(mapping) - reused,
                      "sources_mapped": len(mapping)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    asyncio.run(run(args.directory, args.apply))
