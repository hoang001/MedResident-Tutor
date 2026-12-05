from types import SimpleNamespace

import pytest

from app.modules.study.questions import (
    apply_approved,
    enrich_question,
    original_question_bank,
    question_bank,
    question_view,
    source_key,
)


@pytest.fixture
def snapshot():
    book = {
        "id": "book", "title": "Sách mẫu", "year": 2021, "pages": 10, "sha256": "a" * 64,
        "chapters": [
            {"number": 1, "title": "Chủ đề A", "start": 1, "end": 5},
            {"number": 2, "title": "Chủ đề B", "start": 6, "end": 10},
        ],
    }
    nodes = {}
    for name, kind in (("Điều trị bảo tồn", "Intervention"), ("X quang", "DiagnosticMethod")):
        for page in (2, 7):
            key = f"{kind}-{page}"
            excerpt = "Đoạn nguồn mẫu có điều kiện áp dụng, không dùng ngoài phạm vi đã nêu."
            ref = {"source_id": "book", "pdf_pages": [page], "excerpt": excerpt}
            nodes[key] = {
                "id": key, "type": kind, "title": name, "curricular": False, "revision": key,
                "content": [{"text": excerpt, "sources": [ref]}],
            }
    nodes["empty"] = {**nodes["Intervention-2"], "id": "empty", "content": []}
    edge = {
        "start": "Intervention-2", "end": "DiagnosticMethod-2", "type": "EVALUATED_BY",
        "condition": "Không áp dụng khi thiếu điều kiện.",
        "sources": nodes["Intervention-2"]["content"][0]["sources"],
    }
    return SimpleNamespace(nodes=nodes, edges=[edge], books={"book": book})


def test_context_uses_source_chapter_and_preserves_ids(snapshot):
    old = original_question_bank(snapshot)
    updated = question_bank(snapshot)
    assert old.keys() == updated.keys()
    for identifier, row in updated.items():
        assert row["original_question"] == old[identifier]["title"]
        assert row["revision"] == old[identifier]["revision"]
        assert "empty" not in row["node_ids"]
    for kind in ("Intervention", "DiagnosticMethod"):
        rows = [row for row in updated.values() if row["task"] == "source_recall"
                and row["node_ids"][0].startswith(kind)]
        assert len(rows) == 2 and rows[0]["title"] != rows[1]["title"]
        assert all("Chủ đề" in row["title"] for row in rows)


def test_relation_condition_stays_private_and_no_answer_is_invented(snapshot):
    rel = next(row for row in question_bank(snapshot).values()
               if row["task"] == "source_relation")
    assert "điều kiện" in rel["title"]
    assert "Không áp dụng" not in rel["title"]
    assert "study_basis" not in question_view(rel)
    assert question_view(rel, show_basis=True)["study_basis"][0]["condition"].startswith("Không")
    assert "reference_answer" not in rel


def test_draft_requires_locator_and_publication_matching_revision(snapshot):
    original = next(row for row in original_question_bank(snapshot).values()
                    if row["task"] == "source_recall")
    ref = original["sources"][0]
    draft = enrich_question(original, snapshot, locator_index={
        source_key(ref): {"locator_id": "verified-locator"},
    })
    assert draft["processing_reason"] == "extractive_draft"
    runtime = question_bank(snapshot)[original["id"]]
    assert "reference_answer" not in runtime
    assert apply_approved(runtime, {**draft, "revision": "stale"}) == runtime
    published = apply_approved(runtime, draft)
    draft_view = question_view(published)
    assert "reference_answer" not in draft_view and "key_points" not in draft_view
    after = question_view(published, show_basis=True)
    assert "không dùng" in after["reference_answer"]
    assert after["key_points"][0]["sources"][0]["locator_id"] == "verified-locator"
