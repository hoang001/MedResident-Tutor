"""Supplementary KG integration smoke. Run against the isolated fixture service."""
import asyncio
import logging
import os
import uuid
from io import BytesIO

import httpx
from pypdf import PdfWriter

import app.models  # noqa: F401
from app.ai.retrieval.books import resolve_web_sources
from app.ai.retrieval.graph import Neo4jEvidenceRepository
from app.core.config import get_settings

BASE = os.getenv("KG_TEST_API", "http://127.0.0.1:8000/api/v1")


async def run():
    with httpx.Client(base_url=BASE, timeout=20) as http:
        response = http.post("/auth/login", json={
            "email": "kg-check-admin@example.com", "password": "KGBrowserFixture123!",
        })
        response.raise_for_status()
        http.headers["Authorization"] = "Bearer " + response.json()["access_token"]

        def upload(name, data, mime):
            return http.post("/admin/kg/documents", data={"title": name},
                             files={"file": (name, data, mime)})

        def analysis(doc, **scope):
            return http.post(f"/admin/kg/documents/{doc}/analysis", json=scope).raise_for_status().json()

        def search(value):
            return http.get("/admin/kg/nodes", params={"q": value}).raise_for_status().json()

        assert upload("wrong.exe", b"data", "application/octet-stream").status_code == 415
        assert upload("big.txt", b"x" * (11 * 1024**2), "text/plain").status_code == 413
        writer = PdfWriter()
        writer.add_blank_page(400, 500)
        blank = BytesIO()
        writer.write(blank)
        pdf = upload("blank.pdf", blank.getvalue(), "application/pdf").raise_for_status().json()
        assert analysis(pdf["id"], preview=True)["state"] == "needs_ocr"
        assert analysis(pdf["id"])["state"] == "needs_ocr"

        irrelevant = upload("catalog.txt", b"Warehouse floor color and inventory codes.", "text/plain")
        doc = irrelevant.raise_for_status().json()
        assert upload("another.txt", b"Warehouse floor color and inventory codes.", "text/plain").json()["id"] == doc["id"]
        job = analysis(doc["id"])
        assert analysis(doc["id"])["id"] == job["id"]
        for _ in range(20):
            view = http.get("/admin/kg/jobs/"+job["id"]).raise_for_status().json()
            if view["job"]["state"] == "completed":
                break
            await asyncio.sleep(.5)
        assert view["classification"] == "irrelevant" and view["proposals"] == []
        assert view["job"]["state"] == "completed"
        failing = upload("controlled-error.txt", ("KG-FIXTURE-ERROR\n"+uuid.uuid4().hex).encode(),
                         "text/plain").raise_for_status().json()
        failed = analysis(failing["id"])
        job_path = "/admin/kg/jobs/"+failed["id"]
        for attempt in (1, 2):
            for _ in range(20):
                state = http.get(job_path).raise_for_status().json()["job"]
                if state["state"] == "failed":
                    break
                await asyncio.sleep(.5)
            assert state["state"] == "failed" and state["data"]["tasks"][0]["tries"] == attempt
            response = http.post(job_path+"/resume")
            assert response.status_code == (200 if attempt == 1 else 409)
        for _ in range(4):
            cancel_doc = upload("cancel-fixture.txt", ("KG-FIXTURE-ERROR\n"+uuid.uuid4().hex).encode(),
                                "text/plain").raise_for_status().json()
            cancel_job = analysis(cancel_doc["id"])
            cancel_path = "/admin/kg/jobs/"+cancel_job["id"]
            response = http.post(cancel_path+"/cancel")
            if response.status_code == 200:
                assert response.json()["state"] == "cancelled"
                assert http.get(cancel_path).json()["job"]["state"] == "cancelled"
                break
        else:
            raise AssertionError("Unable to exercise cancellation before the fixture finished")

        term = "fixture " + uuid.uuid4().hex[:8]
        quote = "Đoạn kiểm tra dữ liệu nguồn đã duyệt."
        d = upload("grounding.txt", f"KG-TEST: {term}\n{quote}".encode(), "text/plain").raise_for_status().json()
        jobs = analysis(d["id"])
        for _ in range(20):
            detail = http.get("/admin/kg/jobs/"+jobs["id"]).raise_for_status().json()
            if detail["proposals"]:
                break
            await asyncio.sleep(.5)
        prop = detail["proposals"][0]
        data = prop["data"]
        change = {"action": "create", "kind": data["kind"], "name": term,
                  "excerpt": quote, "unit": data["unit"]}
        assert not search(term)["nodes"]
        assert http.post("/admin/kg/proposals/"+prop["id"], json={
            "status": "accepted", "change": {**change, "excerpt": "fabricated quote"},
        }).status_code == 422
        http.post("/admin/kg/proposals/"+prop["id"], json={
            "status": "accepted", "change": change,
        }).raise_for_status()
        body = {"change_set_id": str(uuid.uuid4()), "proposals": [prop["id"]]}
        applied = http.post("/admin/kg/apply", json=body).raise_for_status().json()
        assert http.post("/admin/kg/apply", json=body).json()["id"] == applied["id"]
        node = search(term)["nodes"][0]
        repo = Neo4jEvidenceRepository(get_settings())
        try:
            candidates = await repo.lookup([], question=f"Tìm {term} trong tài liệu")
            live = await resolve_web_sources(candidates.references(), [d["source_id"]])
            assert len(live) == 1 and quote in live[0][0]["content"]
            assert not await resolve_web_sources(candidates.references(), ["OUT_OF_SCOPE"])
            impact = http.get("/admin/kg/impact/"+node["id"]).raise_for_status().json()
            delete = {"change_set_id": str(uuid.uuid4()), "changes": [
                {"action": "delete", "target": node["id"], "impact": impact["impact"], "revision": node["revision"]},
            ]}
            http.post("/admin/kg/apply", json=delete).raise_for_status()
            after = await repo.lookup([node["id"]])
            assert not after.nodes and not await resolve_web_sources(after.references(), [d["source_id"]])
            assert http.get("/admin/kg/source/"+d["source_id"]).status_code == 200
        finally:
            await repo.close()
    print("PASS: upload limits, OCR, deduplication, irrelevant, retry limit, cancellation, provenance, idempotency, live retrieval/deletion")


if __name__ == "__main__":
    assert get_settings().kg_extract_provider == "fixture"
    logging.getLogger("neo4j.notifications").setLevel(logging.ERROR)
    asyncio.run(run())
