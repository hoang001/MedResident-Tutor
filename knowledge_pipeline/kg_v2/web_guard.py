"""Coordinate offline KG v2 apply with the web writer without graph metadata."""
from contextlib import contextmanager
import os


@contextmanager
def protect_web_changes(values, graph, apply):
    if not apply:
        yield
        return
    uri = os.environ.get("KG_ADMIN_JOURNAL_DATABASE_URL") or values.get("KG_ADMIN_JOURNAL_DATABASE_URL")
    if not uri:
        raise ValueError("kg_admin_journal_database_url_required_for_apply")
    import psycopg

    ids = {node["id"] for node in graph["nodes"]} | {edge["id"] for edge in graph["edges"]}
    for edge in graph["edges"]:
        ids.update((edge["from_id"], edge["to_id"]))
    with psycopg.connect(uri.replace("postgresql+asyncpg://", "postgresql://", 1)) as conn:
        conn.execute("SELECT pg_advisory_xact_lock(41126805)")
        for state, data in conn.execute(
            "SELECT state, data FROM kg_admin_records WHERE kind='change' AND state IN ('applying','applied')"
        ):
            if state == "applying":
                raise ValueError("kg_web_changeset_requires_reconciliation")
            protected = {p["id"] for p in data["plans"]}
            protected.update(e["props"].get("id") for p in data["plans"] for e in p.get("incident", []))
            if ids & protected:
                raise ValueError("offline_apply_overlaps_web_managed_identity")
        yield
