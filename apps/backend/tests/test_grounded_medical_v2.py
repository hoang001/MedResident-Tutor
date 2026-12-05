from copy import deepcopy

import pytest
from src.medical.grounded_v2 import VERSION, build_messages, validate_replay

from tests.test_practice_contracts import PAYLOAD


@pytest.mark.parametrize(
    ("answer", "status", "quote", "score"),
    [
        ("Không xác định A trong hình.", "incorrect", "Không xác định A", 0),
        ("Tôi xác định cấu trúc B.", "incorrect", "cấu trúc B", 0),
        ("Tôi thấy một dấu hiệu A.", "partial", "một dấu hiệu A", 0.5),
        ("Tôi bỏ qua câu hỏi.", "missing", None, 0),
        ("Tôi xác định dấu hiệu A.", "met", "dấu hiệu A", 1),
    ],
)
def test_development_replay(answer, status, quote, score):
    payload = deepcopy(PAYLOAD)
    payload["student_answer"] = answer
    criterion = payload["rubric"]["criteria"][0]
    result = {
        "schema_version": VERSION,
        "correct_points": [],
        "incorrect_points": [],
        "missing_points": [],
        "sufficient_evidence": True,
        "evidence_refs": ["SU"],
        "total_score": score,
        "max_score": 1,
        "rubric_scores": [
            {
                "criterion_id": criterion["criterion_id"],
                "criterion": criterion["description"],
                "score": score,
                "max_score": 1,
                "reason": "Fixture tổng hợp để kiểm tra contract.",
            }
        ],
        "criterion_anchors": [
            {
                "criterion_id": criterion["criterion_id"],
                "assessment": status,
                "answer_quote": quote,
                "evidence_ids": ["SU"],
            }
        ],
    }
    assert len(build_messages(payload)) == 2
    assert validate_replay(payload, result) == result
    fabricated = deepcopy(result)
    fabricated["criterion_anchors"][0]["answer_quote"] = "Chi tiết không có trong bài."
    with pytest.raises(ValueError, match="verbatim"):
        validate_replay(payload, fabricated)
    invalid_evidence = deepcopy(result)
    invalid_evidence["criterion_anchors"][0]["evidence_ids"] = ["OTHER"]
    with pytest.raises(ValueError, match="declared evidence"):
        validate_replay(payload, invalid_evidence)
