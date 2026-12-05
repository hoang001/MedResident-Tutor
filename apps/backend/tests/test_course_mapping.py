from app.modules.courses.mapping import course_candidates


def test_course_map_uses_explicit_provenance_and_flags_conflicts():
    pilot = {"dataset_fields": {"course_id": "B21CN1"}}
    assert course_candidates(pilot, pilot) == ["B21CN1"]
    assert course_candidates(pilot, {"dataset_fields": {"course_id": "B21CN7"}}) == []
    assert course_candidates({"authoring": {"course": "B21CN1"}}, {}) == []
    assert course_candidates({"original_ids": ["ORTHO_B21CN1_Q_0002"]}, {}) == []
    imported = {"batch": "bank-expansion-20261116", "original_ids": ["ORTHO_B21CN1_Q_0002"]}
    assert course_candidates(imported, {}) == ["B21CN1"]
    assert course_candidates({**imported, "original_ids": ["ORTHO_B21CN1_Q_9999"]}, {}) == []
