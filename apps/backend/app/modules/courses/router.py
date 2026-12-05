from collections import Counter, defaultdict

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from datetime import UTC, datetime
from random import choice
import re
from typing import Literal
from sqlalchemy import select

from app.core.database import SessionFactory
from app.modules.auth.dependencies import AdminUser
from app.modules.courses.mapping import ACTIVE, course_candidates, decision_codes, decisions
from app.modules.courses.models import CourseQuestionOverride, PracticeCourse
from app.modules.practice.models import PracticeAttempt
from app.modules.practice.router import CurrentUser, all_questions
from app.modules.questions.models import Question, Rubric
from app.modules.knowledge.service import get_graph_store
from app.core.exceptions import AppError
from app.modules.study.router import available_questions
from app.modules.study.models import StudySession

router = APIRouter(tags=["practice-courses"])

ATTEMPT_QUESTION = PracticeAttempt.snapshot["payload"]["rubric"]["question_id"].as_string()


def book_order(question, snapshot):
    original = snapshot.nodes[question["id"]]
    book = min(original["book_ids"], key=lambda id_: (snapshot.books[id_].get("year") or 0, id_))
    page = min((p for ref in original["sources"] if ref["source_id"] == book
                for p in ref["pdf_pages"]), default=100_000)
    number = re.match(r"\s*(?:câu\s+)?(\d+)\b", original["title"], re.IGNORECASE)
    return snapshot.books[book].get("year") or 0, book, page, int(number[1]) if number else 100_000, question["id"]


@router.get("/practice/learning-path")
async def learning_path(
    user: CurrentUser,
    course: str | None = Query(default=None, max_length=32),
    topic: str | None = Query(default=None, max_length=200),
    after: str | None = Query(default=None, max_length=300),
    repeat: bool = False,
):
    if course is not None and course not in ACTIVE and course != "unassigned":
        raise HTTPException(404, "Course not found")

    snapshot = await get_graph_store().snapshot()
    async with SessionFactory() as session:
        bank = await available_questions(snapshot, session)
        if course is not None:
            mapping = await decisions(session)
            bank = {
                k: q for k, q in bank.items()
                if (not decision_codes(mapping.get(k)) if course == "unassigned"
                    else course in decision_codes(mapping.get(k)))
            }
        study_done, drafts = set(), {}
        rows = await session.execute(
            select(StudySession.id, StudySession.status, StudySession.questions, StudySession.answers)
            .where(StudySession.user_id == user.id)
            .order_by(StudySession.updated_at.desc(), StudySession.id)
        )
        for id_, status, questions, answers in rows:
            if status == "submitted":
                study_done.update(q["id"] for q in questions if (answers.get(q["id"]) or "").strip())
            elif len(questions) == 1:
                drafts.setdefault(questions[0]["id"], str(id_))

        graded = await session.execute(
            select(ATTEMPT_QUESTION, Question.import_metadata)
            .join(Question, Question.id == PracticeAttempt.question_id)
            .where(PracticeAttempt.user_id == user.id,
                   PracticeAttempt.status.in_(("completed", "teaching_failed")))
        )
        practice_done = set()
        for id_, metadata in graded:
            practice_done.add(id_)
            if (metadata or {}).get("source_type") == "book_question_completed":
                study_done.update(metadata.get("original_ids") or [])

    def study_item(q):
        return {"id": q["id"], "kind": "study", "title": q["title"], "draft_id": drafts.get(q["id"])}

    books = sorted((q for q in bank.values() if q["origin"] == "book"), key=lambda q: book_order(q, snapshot))
    book_counts = {"book_total": len(books), "book_done": sum(q["id"] in study_done for q in books)}
    if next_book := next((q for q in books if q["id"] not in study_done), None):
        return {**book_counts, "mode": "study", "next": study_item(next_book)}

    practice = await all_questions(include_courses=True)
    practice = [q for q in practice if not q["book_question"] and (not topic or q.get("topic") == topic)
                and (course is None or (not q["course_codes"] if course == "unassigned" else course in q["course_codes"]))]
    review = [study_item(q) for q in bank.values()
              if not topic and q["origin"] == "kg_template" and q.get("reference_answer")]
    review += [{"id": q["question_id"], "kind": "practice", "title": q["question"]} for q in practice]
    remaining = [q for q in review if q["id"] not in
                 (study_done if q["kind"] == "study" else practice_done)]
    candidates = [q for q in remaining if q["id"] != after] or remaining
    if repeat and not remaining:
        candidates = [q for q in review if q["id"] != after] or review
    in_progress = next((q for q in candidates if q.get("draft_id")), None)
    return {
        **book_counts, "mode": "review" if candidates else "complete",
        "review_total": len(review), "review_done": len(review) - len(remaining),
        "next": in_progress or (choice(candidates) if candidates else None),
    }


def course_view(course):
    return {
        "code": course.code,
        "name": course.name,
        "training_year": course.training_year,
        "credits": course.credits,
        "source": course.source,
        "scope": ACTIVE.get(course.code),
    }


@router.get("/practice/courses")
async def courses(user: CurrentUser):
    items = await all_questions(include_courses=True)
    async with SessionFactory() as session:
        roster = list(
            await session.scalars(select(PracticeCourse).order_by(PracticeCourse.position))
        )
        practiced = set(
            await session.scalars(
                select(ATTEMPT_QUESTION).where(PracticeAttempt.user_id == user.id).distinct()
            )
        )
        study = await self_study_counts(session)
    practice = defaultdict(set)
    completed = Counter()
    for item in items:
        for code in item["course_codes"]:
            practice[code].add(item["question_id"])
            if item["question_id"] in practiced:
                completed[code] += 1
    return {"courses": [
        {**course_view(course),
         "available": len(practice[course.code] | study.get(course.code, set())),
         "practice_available": len(practice[course.code]),
         "study_available": len(study.get(course.code, set())),
         "practiced": completed[course.code]}
        for course in roster if course.code in ACTIVE and (practice[course.code] or study.get(course.code))
    ]}


@router.get("/practice/courses/{code}")
async def course_detail(code: str, user: CurrentUser):
    async with SessionFactory() as session:
        course = await session.get(PracticeCourse, code)
        if course is None or code not in ACTIVE:
            raise HTTPException(404, "Course not found")
        # Include retired revisions in history. Match against original grade snapshots
        # and the exact revision's imported provenance, never a successor question.
        rows = await session.execute(
            select(
                Question.external_id,
                Question.import_metadata,
                Rubric.import_metadata.label("rubric_meta"),
            )
            .outerjoin(Rubric, Rubric.question_id == Question.id)
            .where(
                Question.id.in_(
                    select(PracticeAttempt.question_id).where(PracticeAttempt.user_id == user.id)
                )
            )
        )
        ids = [
            row.external_id
            for row in rows
            if code in course_candidates(row.import_metadata or {}, row.rubric_meta or {})
        ]
        history = await session.scalars(
            select(PracticeAttempt)
            .where(PracticeAttempt.user_id == user.id)
            .order_by(PracticeAttempt.created_at.desc(), PracticeAttempt.id)
        )
        history = [row for row in history if (
            code in row.snapshot["course_codes"] if "course_codes" in row.snapshot
            else row.snapshot["payload"]["rubric"]["question_id"] in ids
        )][:10]
        study = await self_study_counts(session)
        practice = await all_questions(include_courses=True)
        return {
            **course_view(course),
            "study_available": len(study.get(code, set())),
            "practice_available": sum(code in item["course_codes"] for item in practice),
            "history": [
                dict(
                    id=str(row.id),
                    status=row.status,
                    created_at=row.created_at,
                    question=row.snapshot["payload"]["question"],
                )
                for row in history
            ],
        }


async def unassigned_questions(session):
    codes = set(await session.scalars(select(PracticeCourse.code)))
    mapping = await decisions(session)
    rows = await session.execute(
        select(Question, Rubric)
        .outerjoin(Rubric, Rubric.question_id == Question.id)
        .where(Question.external_id.is_not(None))
        .order_by(Question.external_id)
    )
    return [
        q
        for q, r in rows
        if not (
            decision_codes(mapping[q.external_id]) if q.external_id in mapping
            else codes.intersection(course_candidates(
                q.import_metadata or {}, (r.import_metadata or {}) if r else {}
            ))
        )
    ]


@router.get("/admin/questions-without-course")
async def questions_without_course(admin: AdminUser):
    async with SessionFactory() as session:
        return [
            {"question_id": q.external_id, "is_available": q.is_available, "question": q.content}
            for q in await unassigned_questions(session)
        ]

async def self_study_counts(session):
    try:
        graph = await get_graph_store().snapshot()
    except AppError:
        return {}
    mapping = await decisions(session)
    bank = await available_questions(graph, session)
    scoped = defaultdict(set)
    for key, question in bank.items():
        if question.get("reference_answer"):
            for code in decision_codes(mapping.get(key)):
                scoped[code].add(key)
    return scoped


@router.get("/admin/course-assignments")
async def assignment_list(
    admin: AdminUser,
    course: str = "",
    status: str = "",
    q: str = Query(default="", max_length=255),
    offset: int = Query(default=0, ge=0),
):
    async with SessionFactory() as session:
        mapping = await decisions(session)
        roster = list(await session.scalars(select(PracticeCourse).order_by(PracticeCourse.position)))
        web = {r.external_id: r for r in await session.scalars(
            select(Question).where(Question.external_id.is_not(None))
        )}
        for key, row in web.items():
            mapping.setdefault(key, {
                "id": key, "title": row.content, "primary": None, "related": [], "proposed": [],
                "topic": None, "source_chapters": [], "status": "pending",
                "reason": "Câu nhập mới, chưa rà học phần.", "review_level": "pending",
            })
        practice = Counter(code for item in await all_questions(include_courses=True)
                           for code in item["course_codes"])
        study = await self_study_counts(session)
        drafts = Counter(code for key, row in web.items() if not row.is_available
                         for code in decision_codes(mapping.get(key)))
        results = []
        for key, item in mapping.items():
            links = [item["primary"], *item["related"], *item["proposed"]]
            if course and course not in links:
                continue
            if status and item["status"] != status:
                continue
            if q.casefold() not in (key + " " + item["title"]).casefold():
                continue
            results.append(item)
        results.sort(key=lambda r: (r["status"] != "pending", r["id"]))
        return {"total": len(results), "items": results[offset:offset + 25], "courses": [
            {**course_view(c), "enabled": c.code in ACTIVE, "practice_available": practice[c.code],
             "study_available": len(study.get(c.code, set())), "drafts": drafts[c.code]}
            for c in roster
        ]}


class AssignmentEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["confirm", "reject"]
    primary: str | None = None
    related: list[str] = Field(default_factory=list, max_length=10)
    topic: str | None = Field(default=None, max_length=255)
    reason: str = Field(min_length=1, max_length=1000)


@router.put("/admin/course-assignments/{question_id}")
async def edit_assignment(question_id: str, edit: AssignmentEdit, admin: AdminUser):
    async with SessionFactory() as session, session.begin():
        existing = await session.get(CourseQuestionOverride, question_id, with_for_update=True)
        item = (await decisions(session)).get(question_id)
        if not item:
            q = await session.scalar(select(Question).where(Question.external_id == question_id))
            if not q:
                raise HTTPException(404, "Question not found")
            item = {"id": question_id, "title": q.content, "proposed": [], "source_chapters": []}
        codes = set(await session.scalars(select(PracticeCourse.code)))
        related = sorted(set(edit.related) - {edit.primary})
        if edit.action == "confirm" and (edit.primary not in codes or not set(related) <= codes):
            raise HTTPException(422, "Unknown course")
        rejected = edit.action == "reject"
        revised = {**item, "primary": None if rejected else edit.primary,
            "related": [] if rejected else related, "topic": edit.topic,
            "status": "outside" if rejected else "multiple" if related else "assigned",
            "reason": edit.reason, "review_level": "admin_rejected" if rejected else "admin_confirmed",
            "reviewed_by": str(admin.id), "reviewed_at": datetime.now(UTC).isoformat()}
        if existing:
            existing.decision = revised
        else:
            session.add(CourseQuestionOverride(question_id=question_id, decision=revised))
        return revised
