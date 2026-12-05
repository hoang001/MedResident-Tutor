"""Build the self-study review bundle offline. Run from the repository root."""

import argparse
import hashlib
import json
import random
import sys
from collections import Counter, defaultdict
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/backend"))

from app.modules.knowledge.service import Snapshot
from app.modules.study.questions import enrich_question, fingerprint, original_question_bank, source_key

KG = ROOT / "data/knowledge-extraction/v2"
SCOPE = KG / "source-review-20261102-2021-completion"
SNAPSHOT = SCOPE / "imports/completion/after-all.json"
CATALOG = ROOT / "data/library/catalog.json"
LOCATORS = [
    KG / "source-review-20261102/combined/audit/locators.json",
    SCOPE / "combined/audit/locators.json",
]
OUTPUT = ROOT / "data/knowledge-extraction/self-study-enrichment"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def hash_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write(path, content):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(content, encoding="utf-8")
    temporary.replace(path)


def write_rows(path, rows):
    write(path, "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows))


def load_snapshot():
    data = read(SNAPSHOT)
    nodes = {row["element_id"]: row for row in data["nodes"]}
    edges = [
        {"start": nodes[e["start_node"]]["properties"]["id"],
         "end": nodes[e["end_node"]]["properties"]["id"],
         "type": e["type"], "p": e["properties"]}
        for e in data["relationships"]
    ]
    return Snapshot(
        [{"labels": row["labels"], "p": row["properties"]} for row in nodes.values()],
        edges, read(CATALOG), {},
    )


def locator_index(snapshot):
    result = {}
    for path in LOCATORS:
        pages = defaultdict(list)
        with path.with_name("pages.jsonl").open(encoding="utf-8-sig") as stream:
            for line in stream:
                page = json.loads(line)
                pages[(page["source_id"], page["pdf_page"], page["ocr_sha256"])].append(
                    " ".join(page["text"].split())
                )
        for row in read(path):
            book = snapshot.books.get(row["source_id"])
            if not book or row["source_sha256"] != book["sha256"]:
                continue
            page = row["pdf_page"]
            if not 1 <= page <= book["pages"]:
                continue
            key = source_key(dict(source_id=book["id"], pdf_pages=[page], excerpt=row["text"]))
            if not key[2] or not any(
                key[2] in text for text in pages[(book["id"], page, row["ocr_sha256"])]
            ):
                continue
            fields = (
                "locator_id", "document_edition_id", "ocr_sha256", "raw_char_start",
                "raw_char_end", "corrected_char_start", "corrected_char_end",
                "correction_revision", "patch_ids",
            )
            result.setdefault(key, {key: row[key] for key in fields if key in row})
    return result


REASONS = {
    "book_answer_requires_source_review": "Tìm đoạn trả lời cho từng yêu cầu của đề gốc, rồi đối chiếu PDF.",
    "figure_table_or_unresolved_transcription": "Mở đúng trang PDF, kiểm hình/bảng hoặc chữ chưa được xác minh.",
    "chapter_scope_ambiguous": "Xác định mục nguồn và phạm vi bài trước khi chọn chủ thể.",
    "relation_endpoints_have_same_label": "Đối chiếu locator để phân biệt hai đầu cùng tên.",
    "relation_direction_and_condition_require_review": "Kiểm chiều quan hệ, điều kiện và phủ định trên đoạn dẫn trước khi viết đáp án.",
    "long_basis_requires_selection": "Đọc các đoạn dẫn, chọn và tách ý trả lời; giữ điều kiện và ngoại lệ.",
    "answer_scope_requires_editor": "Đối chiếu locator và chọn các ý trả lời cần biên soạn.",
    "no_short_whole_source_unit": "Đối chiếu mục nguồn rồi biên soạn; không dùng nguyên các đoạn dài hoặc không khớp locator.",
    "extractive_draft": "So đề với câu trích và xác nhận đủ ý trước khi cho người học xem.",
}


def preview(path, rows, review_ids, candidates, snapshot):
    articles = []
    for row in rows:
        eid = escape(row["id"])
        books = ",".join(row["book_ids"])
        chapters = " / ".join(
            chapter["title"]
            for section in row["chapters"]
            for chapter in snapshot.books[section["source_id"]]["chapters"]
            if chapter["number"] == section["number"]
        )
        changed = row["title"] != row["original_question"]
        citation_html = "".join(
            f"<li>{escape(ref['title'])}, PDF {escape(str(ref['pdf_pages']))}"
            f"<p>{escape(ref['excerpt'])}</p></li>" for ref in row["sources"]
        )
        answers = "".join(
            f"<li>{escape(point['text'])}<br>"
            + ", ".join(escape(ref["locator_id"]) for ref in point["sources"]) + "</li>"
            for point in row.get("key_points", [])
        )
        articles.append(
            f'<article data-book="{escape(books)}" data-origin="{row["origin"]}" '
            f'data-status="{row["processing_reason"]}" data-changed="{int(changed)}" '
            f'data-sample="{int(row["id"] in review_ids)}" '
            f'data-duplicate="{int(row["id"] in candidates)}">'
            f'<details><summary>{escape(row["title"])}</summary>'
            f'<p>{escape(chapters)}</p><p><strong>Đề gốc</strong> {escape(row["original_question"])}</p>'
            f'<p>{escape(REASONS[row["processing_reason"]])}</p>'
            f'<p>{escape(row.get("reference_answer", "Chưa có đáp án tham chiếu"))}</p>'
            f'<ul>{answers}</ul><details><summary>Các đoạn nguồn</summary><ul>{citation_html}</ul></details>'
            f'<p class="id">{eid}</p></details></article>'
        )
    book_options = "".join(
        f'<option value="{escape(b["id"])}">{escape(b["title"])}</option>'
        for b in snapshot.books.values()
    )
    statuses = "".join(
        f'<option value="{code}">{escape(label)}</option>' for code, label in REASONS.items()
    )
    write(path, f"""<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rà soát câu tự học</title>
<style>body{{font:1rem/1.55 system-ui;color:#142d4e;margin:2rem auto;padding:0 1rem;max-width:70rem}}
label{{display:inline-block;margin:0 .7rem .5rem 0}}input,select{{font:inherit;max-width:100%}}
article{{padding:.65rem 0;border-top:1px solid #d9e2ec}}summary{{cursor:pointer}}
p,li{{max-width:75ch}}.id{{overflow-wrap:anywhere}}</style>
<h1>Rà soát câu tự học</h1><p>Dữ liệu soạn thảo. Mẫu tham chiếu trích nguồn đang chờ xác nhận nội dung.</p>
<label>Tìm đề, bài hoặc ID <input id="search" type="search"></label>
<label>Sách <select id="book"><option value="">Tất cả</option>{book_options}</select></label>
<label>Nguồn câu <select id="origin"><option value="">Tất cả</option><option value="book">Sách</option>
<option value="kg_template">KG</option></select></label>
<label>Việc cần làm <select id="status"><option value="">Tất cả</option>{statuses}</select></label>
<label><input type="checkbox" id="changed"> Đề đã sửa</label>
<label><input type="checkbox" id="duplicate"> Đề cần đối chiếu trùng</label>
<label><input type="checkbox" id="sample"> Mẫu rà phân tầng</label>
<p id="count" role="status">{len(rows)} câu</p>
{''.join(articles)}
<script>
const items = [...document.querySelectorAll('article')];
const search = document.getElementById('search');
const facets = ['book','origin','status','changed','duplicate','sample'].map(id => document.getElementById(id));
const indexedText = items.map(item => item.textContent.toLocaleLowerCase('vi'));
function filter() {{
  const query = search.value.trim().toLocaleLowerCase('vi');
  let visible = 0;
  items.forEach((item,i) => {{
    const included = indexedText[i].includes(query) && facets.every(control =>
      control.type === 'checkbox' ? !control.checked || item.dataset[control.id] === '1'
      : !control.value || item.dataset[control.id].split(',').includes(control.value));
    item.hidden = !included;
    if (included) visible++;
  }});
  document.getElementById('count').textContent = visible + ' câu';
}}
search.addEventListener('input',filter);
facets.forEach(control => control.addEventListener('change',filter));
</script></html>""")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--output", type=Path, default=OUTPUT)
    args = cli.parse_args()
    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    paths = [SNAPSHOT, CATALOG, *LOCATORS, *(p.with_name("pages.jsonl") for p in LOCATORS),
             Path(__file__).resolve(),
             ROOT / "apps/backend/app/modules/study/questions.py",
             ROOT / "apps/backend/app/modules/knowledge/service.py"]
    files = {p.relative_to(ROOT).as_posix(): hash_file(p) for p in paths}
    manifest = {"source_snapshot": SNAPSHOT.relative_to(ROOT).as_posix(), "sha256": files,
                "batch_size": 40, "requests": 0, "input_tokens": 0, "output_tokens": 0}
    manifest["fingerprint"] = fingerprint(manifest)
    manifest_path = out / "job-manifest.json"
    if manifest_path.exists() and read(manifest_path) != manifest:
        raise SystemExit("Inputs or code changed. Use a new --output directory.")
    write(manifest_path, json.dumps(manifest, indent=2))
    snapshot = load_snapshot()
    locators = locator_index(snapshot)
    bank = original_question_bank(snapshot)
    old = [bank[key] for key in sorted(bank)]
    assert len(old) == len(bank)
    write_rows(out / "inventory.jsonl", old)
    checkpoint_dir = out / "checkpoints"
    checkpoint_dir.mkdir(exist_ok=True)
    rows = []
    resumed = 0
    for i in range(0, len(old), 40):
        batch = old[i:i+40]
        checkpoint = checkpoint_dir / f"{i//40+1:04d}.json"
        if checkpoint.exists():
            group = read(checkpoint)
            resumed += 1
        else:
            group = [
                enrich_question(row, snapshot, locator_index=locators)
                | {"publication_status": "draft", "canonical_id": row["id"]}
                for row in batch
            ]
            write(checkpoint, json.dumps(group, ensure_ascii=False))
        if [row["id"] for row in group] != [row["id"] for row in batch]:
            raise ValueError(f"Checkpoint does not match input: {checkpoint.name}")
        rows.extend(group)
    assert len({row["id"] for row in rows}) == len(old)
    for row in rows:
        assert row["title"].strip() and all(node in snapshot.nodes for node in row["node_ids"])
        for point in row.get("key_points", []):
            assert point["text"] and point["sources"]
            for ref in point["sources"]:
                assert source_key(ref) in locators and ref["locator_id"]
    by_text = defaultdict(list)
    strata = defaultdict(list)
    for row in rows:
        by_text[row["original_question"]].append(row)
        strata[(tuple(row["book_ids"]), row["task"], row["processing_reason"])].append(row)
    groups = [group for group in by_text.values() if len(group) > 1]
    decisions = [
        {"old_ids": [row["id"] for row in group], "original_question": group[0]["original_question"],
         "display_titles": sorted({row["title"] for row in group}),
         "contexts": [
             {"id": row["id"], "chapters": row["chapters"], "node_ids": row["node_ids"],
              "basis_sha256": fingerprint(row.get("study_basis", row["sources"]))}
             for row in group
         ],
         "action": "keep_for_scope_review",
         "reason": "Cùng đề gốc. Đối chiếu bài, nguồn, điều kiện và ý trả lời trước khi gộp."}
        for group in groups
    ]
    candidates = {row["id"] for group in groups for row in group}
    rng = random.Random(23112026)
    sample = [row["id"] for group in strata.values() for row in rng.sample(group, min(5, len(group)))]
    write_rows(out / "questions-enriched.jsonl", rows)
    write_rows(out / "question-id-map.jsonl", [
        {"old_id": row["id"], "canonical_id": row["canonical_id"],
         "status": row["processing_reason"]} for row in rows
    ])
    write_rows(out / "duplicate-decisions.jsonl", decisions)
    write_rows(out / "source-review-queue.jsonl", [
        {"id": row["id"], "title": row["title"], "reason": row["processing_reason"],
         "action": REASONS[row["processing_reason"]], "sources": row["sources"],
         "node_ids": row["node_ids"]} for row in rows
    ])
    stats = {
        "inputs": len(old), "independent_records": len(rows), "merged": 0,
        "changed_titles": sum(r["title"] != r["original_question"] for r in rows),
        "approved_answers": 0,
        "extractive_drafts": sum("reference_answer" in r for r in rows),
        "by_origin_and_task": dict(Counter(f"{r['origin']}/{r['task']}" for r in rows)),
        "by_book": dict(Counter(b for r in rows for b in r["book_ids"])),
        "by_chapter": dict(Counter(
            f"{c['source_id']}/{c['number']}" for r in rows for c in r["chapters"]
        )),
        "by_reason": dict(Counter(r["processing_reason"] for r in rows)),
        "identical_original_groups": len(groups),
        "extra_records_same_original_title": sum(len(g)-1 for g in groups),
        "distinct_display_titles": len({r["title"] for r in rows}),
        "checkpoints": (len(old)+39)//40, "reused_checkpoints": resumed,
        "sample_seed": 23112026, "sample_ids": sample,
    }
    write(out / "processing-manifest.json", json.dumps(manifest | stats, ensure_ascii=False, indent=2))
    preview(out / "review.html", rows, set(sample), candidates, snapshot)
    print(json.dumps({k: v for k,v in stats.items() if k not in ("sample_ids","by_chapter")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
