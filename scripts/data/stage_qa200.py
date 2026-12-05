"""Validate and stage the fixed QA200 delivery without executing archive code."""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/knowledge-extraction"
OUT = DATA / "qa200-20261123"


def sha(value):
    return hashlib.sha256(value.encode("utf-8") if isinstance(value, str) else value).hexdigest()


def rows(content):
    return [json.loads(line) for line in content.splitlines()]


def index(records, key):
    result = {r[key]: r for r in records}
    assert len(result) == len(records), key
    return result


def write_rows(name, records):
    (OUT / name).write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("archive", type=Path)
    archive = cli.parse_args().archive
    with ZipFile(archive) as z:
        for name, digest in json.loads(z.read("checksums.json")).items():
            assert sha(z.read(name)) == digest, name
        questions = rows(z.read("selected-200-completed.jsonl"))
        units = index(rows(z.read("source-units.jsonl")), "source_unit_id")
        locators = index(rows(z.read("locators.jsonl")), "locator_id")
        id_map = index(rows(z.read("audit/question-id-map.jsonl")), "id")
        catalog = json.loads(z.read("source-catalog.json"))
        notes = index(rows(z.read("audit/editorial-notes.jsonl")), "id")
        local = index(rows((DATA / "self-study-200-work/selected-200.jsonl").read_bytes()), "id")
        base = index(rows((DATA / "self-study-200-v3/selected-200.jsonl").read_bytes()), "id")
        assert len(questions) == 200 and index(questions, "id").keys() == base.keys() == local.keys() == id_map.keys()
        assert Counter(q["origin"] for q in questions) == {"book": 120, "kg_template": 80}
        pdfs = {}
        for path in (ROOT / "data/raw-source").rglob("*.pdf"):
            if "005844" in path.name or "cap-cuu-ngoai-khoa" in path.name.lower():
                pdfs[sha(path.read_bytes())] = path.relative_to(ROOT).as_posix()
        for u in units.values():
            book = catalog[u["source_id"]]
            assert u["source_sha256"] in pdfs and u["source_sha256"] == book["sha256"]
            assert 1 <= u["pdf_page"] <= book["page_count"] and sha(u["content"]) == u["content_sha256"]
        for locator in locators.values():
            u = units[locator["source_unit_id"]]
            start, end = locator["char_start"], locator["char_end"]
            assert (u["source_id"], u["pdf_page"]) == (locator["source_id"], locator["pdf_page"])
            assert 0 <= start < end <= len(u["content"])
            assert u["content"][start:end] == locator["excerpt"] and sha(locator["excerpt"]) == locator["excerpt_sha256"]
        comparisons = []
        normalized = Counter()
        for q in questions:
            ident = q["id"]
            assert all(q[k] == base[ident][k] == local[ident][k] for k in ("original_question", "revision", "origin", "node_ids"))
            assert q["answer_revision"] == id_map[ident]["answer_revision"]
            assert q["question"] == id_map[ident]["output_question"]
            assert q["publication_status"] == "draft_for_review" and q["expert_verified"] is False
            assert q["question"].strip() and q["reference_answer"].strip() and q["key_points"] and q["source_of_question"]
            assert q["question"].strip() != q["reference_answer"].strip()
            normalized[re.sub(r"\W+", "", q["question"].casefold())] += 1
            assert all(p["text"].strip() and p["requirement"].strip() and p["sources"] for p in q["key_points"])
            for ref in q["source_of_question"] + [s for p in q["key_points"] for s in p["sources"]]:
                canonical = locators[ref["locator_id"]]
                assert all(ref[k] == v for k, v in canonical.items())
            if local[ident]["reference_answer"] != base[ident]["reference_answer"]:
                comparisons.append({"id": ident, "local": local[ident], "incoming": q})
        cast = questions[0]
        assert cast["id"] == "DRN_2b449ca775a4546b970502f187188fbb"
        point = cast["key_points"][0]
        old_text = point["text"]
        assert "teo cơ và cứng khớp" in old_text
        old_ref, = point["sources"]
        unit = units[old_ref["source_unit_id"]]
        assert unit["pdf_page"] == 20
        content = unit["content"]
        start = content.index("Biến chứng của bột")
        end = content.index("e Theo dõi sau bó bột", start)
        excerpt = content[start:end].rstrip()
        end = start + len(excerpt)
        digest = sha(excerpt)
        locator_id = "QA200LOC_" + sha(f"{unit['source_unit_id']}:{start}:{end}:{digest}")[:24]
        direct_ref = {**old_ref, "locator_id": locator_id, "char_start": start, "char_end": end,
                      "excerpt": excerpt, "excerpt_sha256": digest}
        locators[locator_id] = direct_ref
        point["text"] = old_text.replace("huyết khối do bất động; teo cơ và cứng khớp",
                                         "viêm, huyết khối tĩnh mạch và tắc mạch phổi do bất động lâu; cứng khớp")
        point["sources"] = [direct_ref]
        assert old_text in cast["reference_answer"]
        cast["reference_answer"] = cast["reference_answer"].replace(old_text, point["text"], 1)
        incoming_revision = cast["answer_revision"]
        cast["answer_revision"] = sha(json.dumps(
            {"question": cast["question"], "key_points": cast["key_points"]},
            ensure_ascii=False, sort_keys=True,
        ))
        change = {"id": cast["id"], "before": old_text, "after": point["text"],
                  "incoming_answer_revision": incoming_revision, "answer_revision": cast["answer_revision"],
                  "before_locator_id": old_ref["locator_id"], "after_locator_id": locator_id}
        id_map[cast["id"]].update(answer_revision=cast["answer_revision"],
                                  incoming_answer_revision=incoming_revision)
        OUT.mkdir(exist_ok=True)
        for n in ("source-catalog.json", "source-units.jsonl", "audit/editorial-notes.jsonl", "audit/ocr-corrections.jsonl"):
            (OUT / Path(n).name).write_bytes(z.read(n))
        (OUT / "review-original-zip.html").write_bytes(z.read("review-200.html"))
        write_rows("locators.jsonl", locators.values())
        write_rows("question-id-map.jsonl", id_map.values())
        write_rows("change-log.jsonl", [change])
        write_rows("selected-200.jsonl", questions)
        write_rows("local-comparison.jsonl", comparisons)
        checks = {"questions": len(questions), "points": sum(len(q["key_points"]) for q in questions),
                  "units": len(units), "locators": len(locators), "pdfs": pdfs,
                  "local_alternates": len(comparisons), "editorial_notes": len(notes),
                  "normalized_duplicate_groups": sum(n > 1 for n in normalized.values())}
        (OUT / "validation.json").write_text(json.dumps(checks, indent=2), encoding="utf-8")
        print(json.dumps(checks))


if __name__ == "__main__":
    main()
