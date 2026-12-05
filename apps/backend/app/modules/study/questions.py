"""Source-scoped self-study questions from KG; no generation model or grading.

Prompts are templates, not book quotations. Source statements stay separate by
book/year. No clinical case, diagnosis, scoring rubric or canonical fact is invented.
"""

import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path

from app.modules.knowledge.service import folded

VERSION = "kg-self-study-v1"
ENRICHMENT_VERSION = "source-scoped-v1"
TASKS = {
    "Condition": "Trình bày nội dung nguồn về",
    "Anatomy": "Mô tả các đặc điểm giải phẫu được nguồn nêu về",
    "Finding": "Mô tả dấu hiệu được nguồn nêu về",
    "Classification": "Trình bày cách phân loại được nguồn mô tả về",
    "ClassificationCategory": "Nêu các tiêu chí và điều kiện của nhóm",
    "DiagnosticMethod": "Trình bày phương pháp và điều kiện áp dụng được nguồn nêu về",
    "Intervention": "Trình bày nội dung can thiệp và các điều kiện được nguồn nêu về",
    "ClinicalPrinciple": "Giải thích nguyên tắc được nguồn nêu về",
    "Skill": "Trình bày các bước hoặc yêu cầu được nguồn nêu về",
}


def fingerprint(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def usable_ref(ref, book):
    pages = ref.get("pdf_pages", [])
    return (
        bool(str(ref.get("excerpt", "")).strip())
        and bool(pages)
        and all(type(p) is int and 1 <= p <= book["pages"] for p in pages)
        and bool(re.fullmatch(r"[a-f0-9]{64}", book.get("sha256", "")))
    )


def chapters_for(refs, book):
    pages = {p for r in refs for p in r["pdf_pages"]}
    return [
        {"source_id": book["id"], "number": c["number"]}
        for c in book["chapters"]
        if any(c["start"] <= p <= c["end"] for p in pages)
    ]


def sourced_refs(refs, books):
    grouped = {}
    for ref in refs:
        book = books.get(ref.get("source_id"))
        if book and usable_ref(ref, book):
            grouped.setdefault(book["id"], {})[fingerprint(ref)] = ref
    return {book: [rows[k] for k in sorted(rows)] for book, rows in grouped.items()}


def original_question_bank(snapshot):
    bank = {}
    for node in sorted(snapshot.nodes.values(), key=lambda n: n["id"]):
        if node["type"] == "SampleQuestion":
            related = {
                n
                for e in snapshot.edges
                if node["id"] in (e["start"], e["end"])
                for n in (e["start"], e["end"])
                if not snapshot.nodes[n]["curricular"]
            }
            bank[node["id"]] = {
                k: node[k] for k in ("id", "title", "sources", "book_ids", "chapters", "revision")
            } | {
                "origin": "book",
                "task": "source_question",
                "node_ids": sorted(related | {node["id"]}),
                "review_status": node["review_status"],
                "expert_verified": False,
            }
            continue
        if node["curricular"] or node["type"] not in TASKS:
            continue
        # A node may aggregate books: question bases are split by book, never fused.
        grouped = {}
        for block in node["content"]:
            if not block["text"].strip():
                continue
            for book_id, refs in sourced_refs(block["sources"], snapshot.books).items():
                grouped.setdefault(book_id, []).append({"text": block["text"], "sources": refs})
        for book_id, blocks in grouped.items():
            unique = {fingerprint(b): b for b in blocks}
            blocks = [unique[k] for k in sorted(unique)]
            # Do not truncate conditions or claim broad coverage on oversized concepts.
            if sum(len(b["text"]) for b in blocks) > 12000:
                continue
            book = snapshot.books[book_id]
            refs = sourced_refs([r for b in blocks for r in b["sources"]], snapshot.books)[book_id]
            prompt = (
                f"Theo {book['title']} ({book.get('year', 'không rõ năm')}), "
                f"{TASKS[node['type']].lower()} “{node['title']}” trong phạm vi trang được dẫn. "
                "Giữ các điều kiện và ngoại lệ nếu nguồn có nêu."
            )
            add_question(bank, [node], book, refs, prompt, blocks, "source_recall")
    # Only explicit clinical relationships with their own source support qualify.
    for edge in snapshot.edges:
        left, right = snapshot.nodes[edge["start"]], snapshot.nodes[edge["end"]]
        if (
            left["curricular"]
            or right["curricular"]
            or left["id"] == right["id"]
            or left["type"] not in TASKS
            or right["type"] not in TASKS
        ):
            continue
        for book_id, refs in sourced_refs(edge["sources"], snapshot.books).items():
            book = snapshot.books[book_id]
            prompt = (
                f"Theo {book['title']} ({book.get('year', 'không rõ năm')}), "
                f"trình bày mối liên hệ được nguồn nêu giữa “{left['title']}” "
                f"và “{right['title']}”, trong phạm vi trang được dẫn. "
                "Nêu điều kiện áp dụng hoặc giới hạn nếu có; "
                "không suy ra quan hệ nhân quả khi nguồn không nêu."
            )
            basis = [
                {
                    "relation_type": edge["type"],
                    "condition": edge.get("condition", ""),
                    "sources": refs,
                }
            ]
            add_question(bank, [left, right], book, refs, prompt, basis, "source_relation")
    return bank


def question_bank(snapshot, approved=None):
    approved = approved or {}
    return {
        identifier: apply_approved(enrich_question(question, snapshot), approved.get(identifier))
        for identifier, question in original_question_bank(snapshot).items()
    }


@lru_cache(maxsize=4)
def approved_questions(path: Path, modified_ns: int):
    """Only operator-approved, local records are eligible for the learner response."""
    rows = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if row.get("publication_status") != "approved_for_self_study":
            continue
        if row["id"] in rows:
            raise ValueError("Duplicate approved question ID")
        if not row.get("reference_answer") or not row.get("key_points"):
            raise ValueError("Approved question must have a reference answer and key points")
        rows[row["id"]] = row
    return rows


def apply_approved(question, approved):
    if not approved or approved.get("revision") != question["revision"]:
        return question
    fields = ("title", "reference_answer", "key_points", "answer_revision", "faculty_confirmation", "review_status", "hide_from_new_study")
    sources = list(question["sources"])
    for source in approved.get("delivery_sources") or ():
        if source not in sources:
            sources.append(source)
    updated = {**question, **{key: approved[key] for key in fields if key in approved},
               "sources": sources}
    confirmation=updated.get("faculty_confirmation")
    if confirmation:
        raw=json.dumps(dict(question=updated["title"],reference_answer=updated.get("reference_answer")),
            ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()
        if hashlib.sha256(raw).hexdigest()!=confirmation.get("content_sha256"):
            for key in ("faculty_confirmation","hide_from_new_study"):
                updated.pop(key,None)
            updated["review_status"]=question["review_status"]
    return updated


def enrich_question(question, snapshot, *, locator_index=None):
    """Keep the previous fingerprint and derive a separate display/answer revision."""
    row = {**question, "original_question": question["title"],
           "enrichment_version": ENRICHMENT_VERSION}
    if question["origin"] == "book":
        row["processing_reason"] = (
            "figure_table_or_unresolved_transcription"
            if re.search(r"\b(?:hình|bảng|ảnh|phim)\s+(?:\d|số|sau|dưới đây|trên đây)\b",
                         question["title"], re.I)
            else "book_answer_requires_source_review"
        )
        return row
    book = snapshot.books[question["book_ids"][0]]
    scope = [
        chapter["title"] for chapter in book["chapters"]
        if {"source_id": book["id"], "number": chapter["number"]} in question["chapters"]
    ]
    if len(scope) != 1 or not scope[0]:
        row["processing_reason"] = "chapter_scope_ambiguous"
        return row
    nodes = [snapshot.nodes[key] for key in question["node_ids"]]
    title = f"Theo {book['title']} ({book['year']}), trong bài “{scope[0]}”"
    blocks = question["study_basis"]
    if question["task"] == "source_relation":
        left, right = (node["title"] for node in nodes)
        if folded(left) == folded(right):
            row["processing_reason"] = "relation_endpoints_have_same_label"
            return row
        inquiry = {
            "IS_A": f"nguồn xếp “{left}” vào nhóm “{right}” như thế nào?",
            "HAS_FINDING": f"nguồn liên hệ “{left}” với dấu hiệu “{right}” ra sao?",
            "EVALUATED_BY": f"nguồn mô tả việc đánh giá “{left}” bằng “{right}” ra sao?",
        }.get(blocks[0]["relation_type"], f"nguồn mô tả “{left}” liên hệ với “{right}” như thế nào?")
        condition = blocks[0].get("condition")
        qualifier = (
            "Nêu rõ phạm vi hoặc điều kiện của mối liên hệ."
            if condition else "Nêu điều kiện hoặc ngoại lệ nếu đoạn dẫn có ghi."
        )
        row["title"] = (
            f"{title}, {inquiry} {qualifier}"
        )
        row["processing_reason"] = "relation_direction_and_condition_require_review"
        return row
    subject = nodes[0]["title"]
    row["title"] = (
        f"{title}, {TASKS[nodes[0]['type']].lower()} “{subject}” "
        "trong đoạn được dẫn. Nêu điều kiện và ngoại lệ nếu có."
    )
    if sum(len(block["text"]) for block in blocks) > 1500:
        row["processing_reason"] = "long_basis_requires_selection"
        return row
    if not locator_index:
        row["processing_reason"] = "answer_scope_requires_editor"
        return row
    if len(blocks) != 1:
        row["processing_reason"] = "no_short_whole_source_unit"
        return row
    block = blocks[0]
    answer = block["text"].strip()
    if re.search(r"[\[\]�]|\b(?:hình|bảng)\s*\d", answer, re.I):
        row["processing_reason"] = "figure_table_or_unresolved_transcription"
        return row
    refs = [
        ref for ref in block["sources"]
        if " ".join(answer.split()) == " ".join(ref["excerpt"].split())
        and source_key(ref) in locator_index
    ]
    # One short, verbatim source unit is eligible for an extractive draft.
    if not refs or not 40 <= len(answer) <= 420 or not answer.endswith((".", "!", ")")):
        row["processing_reason"] = "no_short_whole_source_unit"
        return row
    citations = [
        {**ref, **locator_index[source_key(ref)], "year": book["year"],
         "source_sha256": book["sha256"]}
        for ref in refs
    ]
    row.update(
        reference_answer=answer,
        key_points=[{"text": answer, "sources": citations}],
        processing_reason="extractive_draft",
    )
    return row


def source_key(ref):
    return ref["source_id"], tuple(ref["pdf_pages"]), " ".join(ref["excerpt"].split())


def add_question(bank, nodes, book, refs, prompt, basis, task):
    if len(prompt) > 4000:
        return
    data = {
        "generator_version": VERSION,
        "node_ids": [n["id"] for n in nodes],
        "node_revisions": {n["id"]: n["revision"] for n in nodes},
        "source_sha256": book["sha256"],
        "sources": refs,
        "basis": basis,
        "title": prompt,
        "task": task,
    }
    revision = fingerprint(data)
    identifier = "KGQ:" + revision
    bank[identifier] = {
        "id": identifier,
        "title": prompt,
        "revision": revision,
        "origin": "kg_template",
        "task": task,
        "book_ids": [book["id"]],
        "chapters": chapters_for(refs, book),
        "sources": refs,
        "node_ids": data["node_ids"],
        "provenance": {
            "generator_version": VERSION,
            "node_revisions": data["node_revisions"],
            "source_sha256": book["sha256"],
            "source_year": book.get("year"),
        },
        "study_basis": basis,
        "review_status": "needs_review",
        "expert_verified": False,
    }


def question_view(question, *, show_basis=False):
    # Catalog and draft responses contain citations/locators, not answer-bearing excerpts.
    private = {"study_basis", "reference_answer", "key_points", "processing_reason"}
    result = {k: v for k, v in question.items() if k not in private}
    if question.get("origin") == "kg_template" and not show_basis:
        result["sources"] = [{**r, "excerpt": ""} for r in question["sources"]]
    if show_basis and "study_basis" in question:
        result["study_basis"] = question["study_basis"]
    if show_basis and question.get("reference_answer"):
        result["reference_answer"] = question["reference_answer"]
        result["key_points"] = question["key_points"]
    return result


def search_questions(bank, *, q="", book="", chapter=None, origin="all", node_ids=None):
    text = folded(q)
    rows = [
        row
        for row in bank.values()
        if (not book or book in row["book_ids"])
        and (
            chapter is None
            or any(
                c["number"] == chapter and (not book or c["source_id"] == book)
                for c in row["chapters"]
            )
        )
        and (origin == "all" or (row.get("origin") == "book") == (origin == "book"))
        and (not text or text in folded(row["title"]))
        and (node_ids is None or bool(set(row.get("node_ids", [])) & node_ids))
    ]
    return sorted(rows, key=lambda r: (r.get("origin") != "book", r["title"], r["id"]))
