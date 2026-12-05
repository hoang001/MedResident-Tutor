import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path

root = Path("data")
out = root / "knowledge-extraction/qa200-20261123"


def read(path):
    contents = path.read_text(encoding="utf-8")
    return json.loads(contents) if path.suffix == ".json" else [
        json.loads(line) for line in contents.splitlines()
    ]


def words(text):
    nfd = unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
    return re.findall(r"[a-z0-9]+", "".join(c for c in nfd if not unicodedata.combining(c)))


def vector(text):
    tokens = words(text)
    return Counter(zip(tokens, tokens[1:]))


def cosine(a, b):
    count = sum(v * b[k] for k, v in a.items())
    denom = math.sqrt(sum(v * v for v in a.values()) * sum(v * v for v in b.values()))
    return count / denom if denom else 0


files = {
    "Dev100": "medical-essay-dev100/runs/medical-dev100-20261122/dev-inputs.jsonl",
    "Essay120": "medical-essay-v1/dataset/test-inputs.jsonl",
    "Few-shot Dev100": "medical-essay-dev100/runs/medical-dev100-20261122/few-shot.json",
}
questions = read(out / "selected-200.jsonl")
summary = {}
results = []
for name, path in files.items():
    targets = {}
    for row in read(root / "evaluation" / path):
        payload = row["payload"]
        prompt = payload["question"]
        if prompt in targets:
            continue
        criteria = " ".join(c.get("description", "") for c in payload["rubric"]["criteria"])
        answer = payload["rubric"].get("reference_answer") or ""
        pages = {(e["source_id"], page) for e in payload["evidence"]
                 if e.get("page_start") and e.get("page_end")
                 for page in range(e["page_start"], e["page_end"] + 1)}
        targets[prompt] = (row.get("case_id", row.get("sample_id")), words(prompt),
                           vector(prompt), vector(criteria + " " + answer), pages)
    exact_questions = set()
    candidates = set()
    for q in questions:
        qwords = words(q["question"])
        qvec = vector(q["question"])
        answer = vector(q["reference_answer"])
        pages = {(s["source_id"], s["pdf_page"]) for p in q["key_points"] for s in p["sources"]}
        for prompt, (ident, other_words, other_vec, other_answer, other_pages) in targets.items():
            question_similarity = cosine(qvec, other_vec)
            answer_similarity = cosine(answer, other_answer)
            shared = sorted(pages & other_pages)
            exact = qwords == other_words
            if exact:
                exact_questions.add(q["id"])
            if exact or question_similarity >= 0.50 or (shared and answer_similarity >= 0.15):
                candidates.add(q["id"])
                results.append({"id": q["id"], "benchmark": name, "benchmark_id": ident,
                                "benchmark_question": prompt, "exact_question": exact,
                                "question_bigram_cosine": round(question_similarity, 4),
                                "answer_vs_rubric_bigram_cosine": round(answer_similarity, 4),
                                "shared_answer_source_pages": shared})
    summary[name] = {"unique_benchmark_questions": len(targets), "exact": len(exact_questions),
                     "questions_with_candidates": len(candidates)}
(out / "overlap-candidates.jsonl").write_text(
    "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in results), encoding="utf-8"
)
print(json.dumps(summary))
