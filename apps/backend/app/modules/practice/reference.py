"""Build a result projection exclusively from saved attempt data."""


def compose_reference(snapshot, medical):
    payload = snapshot["payload"]
    approved = snapshot.get("approved_package")
    scores = {item["criterion_id"]: item for item in medical["rubric_scores"]}
    criteria = []
    for item in payload["rubric"]["criteria"]:
        score = scores[item["criterion_id"]]
        points = score["score"]
        maximum = score["max_score"]
        attainment = "met" if points == maximum else "partial" if points > 0 else "not_met"
        criteria.append(
            {
                "criterion_id": item["criterion_id"],
                "description": item["description"],
                "score": points,
                "max_score": maximum,
                "attainment": attainment,
                "source_unit_ids": item.get("required_source_unit_ids", []),
            }
        )
    retrieval = snapshot.get("retrieval", {})
    source = (
        "approved_reference"
        if approved
        else "retrieved_reference"
        if retrieval.get("status") == "retrieved_unadjudicated"
        else "prelinked_reference"
    )
    return {
        "schema_version": 1,
        "source": source,
        "total_score": medical["total_score"],
        "max_score": medical["max_score"],
        "criteria": criteria,
        "reference_answer": (approved or snapshot).get("reference_answer"),
        "explanation": (approved or snapshot).get("explanation"),
        "source_unit_ids": [item["source_unit_id"] for item in payload["evidence"]],
    }
