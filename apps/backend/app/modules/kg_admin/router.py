"""Administrator-only KG API. Uploaded documents and model proposals cannot write Neo4j."""
import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from copy import deepcopy
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import cast, or_, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import engine, get_db
from app.modules.auth.dependencies import AdminUser
from app.modules.documents.models import Document
from app.modules.documents.router import get_service
from app.modules.documents.service import DocumentService
from app.modules.documents.source_units import SourceUnit
from app.modules.knowledge.service import get_graph_store
from app.modules.questions.models import Question
from document_toolkit.common import fingerprint
from knowledge_pipeline.kg_v2.registry import new_canonical_id

from . import graph, jobs
from .models import KGRecord

router = APIRouter(prefix="/admin/kg", tags=["kg-admin"])
DB = Annotated[AsyncSession, Depends(get_db)]
DocumentAPI = Annotated[DocumentService, Depends(get_service)]
writer_lock = asyncio.Lock()


@asynccontextmanager
async def write_lock():
    async with writer_lock, engine.connect() as connection:
        postgres = connection.dialect.name == "postgresql"
        if postgres:
            await connection.execute(text("SELECT pg_advisory_lock(41126805)"))
        try:
            yield
        finally:
            if postgres:
                await connection.execute(text("SELECT pg_advisory_unlock(41126805)"))


def public(row):
    return dict(id=str(row.id), state=row.state, actor=row.actor,
                data=row.data, updated_at=row.updated_at)


@router.get("/schema")
async def schema(admin: AdminUser):
    return dict(types=[*graph.MEDICAL, "Skill"], relations={k: [sorted(x) for x in v] for k,v in graph.RELATIONS.items()},
                extraction=get_settings().kg_extract_provider, max_pages=jobs.MAX_PAGES,
                max_chunks=jobs.MAX_CHUNKS)


@router.get("/nodes")
async def search(admin: AdminUser, q: str = Query("", max_length=200), kind: str = Query("", max_length=60),
                 source: str = Query("", max_length=255), offset: int = Query(0, ge=0),
                 limit: int = Query(24, ge=1, le=40)):
    async with graph.transaction() as tx:
        result = await graph.nodes(tx, q, kind, source, offset, limit)
    # Search responses remain summaries; source blocks are served on selection.
    result["nodes"] = [{k: n[k] for k in ("id", "name", "type", "aliases", "revision")} for n in result["nodes"]]
    return result


@router.get("/overview")
async def overview(admin: AdminUser, course: str = Query("", max_length=64)):
    async with graph.transaction() as tx:
        return await graph.overview(tx, course)


@router.get("/overview-courses")
async def overview_courses(admin: AdminUser):
    async with graph.transaction() as tx:
        return await graph.overview_courses(tx)


@router.get("/nodes/{id_}")
async def detail(id_: str, admin: AdminUser, db: DB, offset: int = Query(0, ge=0, le=4000),
                 direction: Literal["both", "in", "out"] = "both", relation: str = Query("", max_length=60)):
    if relation and relation not in graph.RELATIONS:
        raise HTTPException(422, "KG_RELATION_INVALID")
    async with graph.transaction() as tx:
        result = await graph.detail(tx, id_, offset, direction, relation)
    result["neighbours"] = [{k: n[k] for k in ("id", "name", "type", "aliases", "revision")} for n in result["neighbours"]]
    refs = [*result["node"]["sources"], *(ref for block in result["node"]["content"] for ref in block["sources"]),
            *(ref for edge in result["edges"] for ref in edge["sources"])]
    source_ids = {ref["source_id"] for ref in refs}
    if source_ids:
        catalog_path = get_settings().knowledge_data_root / "library/catalog.json"
        books = json.loads(catalog_path.read_text(encoding="utf-8"))["books"] if catalog_path.is_file() else []
        metadata = {book["id"]: dict(title=book["title"], year=book.get("year"), edition=book.get("edition"))
                    for book in books if book["id"] in source_ids}
        docs = (await db.scalars(select(Document).where(Document.external_id.in_(source_ids)))).all()
        for doc in docs:
            known = metadata.get(doc.external_id, {})
            metadata[doc.external_id] = dict(title=doc.name, year=(doc.import_metadata or {}).get("year") or known.get("year"),
                                             edition=(doc.import_metadata or {}).get("edition") or known.get("edition"))
        for ref in refs:
            ref.update(metadata.get(ref["source_id"], {}))
    return result


class RegionQuery(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=180)
    relation: str = Field("", max_length=60)


@router.post("/region-links")
async def region_links(body: RegionQuery, admin: AdminUser):
    if body.relation and body.relation not in graph.RELATIONS:
        raise HTTPException(422, "KG_RELATION_INVALID")
    if any(not item or len(item)>255 for item in body.ids):
        raise HTTPException(422, "KG_NODE_INVALID")
    async with graph.transaction() as tx:
        return await graph.region_links(tx, list(dict.fromkeys(body.ids)), body.relation)


@router.get("/source-units")
async def source_units(admin: AdminUser, db: DB, q: str = Query("", max_length=120),
                       offset: int = Query(0, ge=0)):
    rows = (await db.execute(select(SourceUnit, Document).join(Document)
            .where(SourceUnit.title.ilike("%"+q+"%") | SourceUnit.external_id.ilike("%"+q+"%")
                   | Document.name.ilike("%"+q+"%"))
            .order_by(SourceUnit.external_id).offset(offset).limit(21))).all()
    return dict(more=len(rows)>20, units=[dict(id=u.external_id, title=d.name, content=u.content[:6000],
        source_id=d.external_id, page=u.pdf_page_start, locator=(u.import_metadata or {}).get("locator", u.external_id))
        for u,d in rows[:20]])


async def reference(db, unit_id, excerpt):
    row = (await db.execute(select(SourceUnit, Document).join(Document)
           .where(SourceUnit.external_id == unit_id))).first()
    if not row or not excerpt.strip() or excerpt not in row[0].content or not row[1].external_id:
        raise HTTPException(422, "KG_SOURCE_EXCERPT_MISMATCH")
    u,d = row
    return dict(source_id=d.external_id, locator_id=u.external_id,
                pdf_pages=list(range(u.pdf_page_start, u.pdf_page_end+1)),
                printed_pages=[str(p) for p in range(u.printed_page_start, u.printed_page_end+1)]
                    if u.printed_page_start and u.printed_page_end else [],
                excerpt=excerpt)


@router.get("/source/{source_id}")
async def source_file(source_id: str, admin: AdminUser, db: DB):
    doc = await db.scalar(select(Document).where(Document.external_id == source_id))
    if doc and (path := jobs.file_path(doc)).is_file():
        return FileResponse(path, media_type=doc.mime_type, filename=doc.original_filename,
                            content_disposition_type="inline" if doc.mime_type == "application/pdf" else "attachment")
    s = get_settings()
    from pathlib import Path
    catalog = json.loads((s.knowledge_data_root / "library/catalog.json").read_text(encoding="utf-8"))
    book = next((b for b in catalog["books"] if b["id"] == source_id), None)
    base = (s.knowledge_data_root / "raw-source").resolve()
    if book and (path := (base/book["filename"]).resolve()).is_relative_to(base) and path.is_file():
        return FileResponse(path, media_type="application/pdf")
    raise HTTPException(404, "KG_SOURCE_FILE_NOT_FOUND")


class Change(BaseModel):
    action: str = Field(pattern=r"^(create|edit|append|alias|edge|edit_edge|delete|delete_edge|restore)$")
    target: str = Field("", max_length=255)
    related: str = Field("", max_length=255)
    source_node: str = Field("", max_length=255)
    kind: str = Field("", max_length=60)
    name: str = Field("", max_length=255)
    aliases: list[str] = Field(default_factory=list, max_length=30)
    unit: str = Field("", max_length=255)
    excerpt: str = Field("", max_length=5000)
    condition: str = Field("", max_length=500)
    revision: str = Field("", max_length=64)
    impact: str = Field("", max_length=64)
    block_index: int | None = Field(None, ge=0)
    remove_block: bool = False
    remove_source: int | None = Field(None, ge=0)
    skill_kind: Literal["", "cognitive", "practical"] = ""
    content_text: str = Field("", max_length=10000)


class Batch(BaseModel):
    change_set_id: uuid.UUID
    changes: list[Change] = Field(default_factory=list, max_length=20)
    proposals: list[uuid.UUID] = Field(default_factory=list, max_length=20)


def edge_row(body, refs, id_):
    props = dict(id=id_, sources=json.dumps(refs, ensure_ascii=False, sort_keys=True))
    if body.condition.strip():
        props["condition"] = body.condition.strip()
    return dict(source=body.target, target=body.related, type=body.kind, props=props)


async def active_references(db, id_, relation):
    """Published question metadata can explicitly link KG identity."""
    keys = ("kg_edge_ids", "edge_ids") if relation else ("kg_node_ids", "node_ids")
    metadata = cast(Question.import_metadata, JSONB)
    matches = [
        payload[key].contains([id_])
        for payload in (metadata, metadata["self_study_release"])
        for key in keys
    ]
    return list(await db.scalars(select(Question.id).where(Question.is_available.is_(True), or_(*matches)).limit(20)))


@router.get("/impact/{id_}")
async def preview_delete(id_: str, admin: AdminUser, db: DB, relation: bool = False):
    async with graph.transaction() as tx:
        found = await graph.locate(tx, id_, relation)
        if not found:
            raise HTTPException(404, "KG_ELEMENT_NOT_FOUND")
        adjacent = [] if relation else await graph.incident(tx, id_, 81)
    if len(adjacent)>80:
        raise HTTPException(409, "KG_DELETE_IMPACT_TOO_LARGE")
    target = graph.edge(found) if relation else graph.node(found)
    return dict(target=target, edges=[graph.edge(row) for row in adjacent],
                impact=graph.revision(adjacent), references=[str(id_) for id_ in await active_references(db,id_,relation)],
                historical_snapshots="preserved")


async def plan_change(db, tx, body):
    action = body.action
    if action == "restore":
        try:
            record = await db.get(KGRecord, uuid.UUID(body.target))
        except ValueError as exc:
            raise HTTPException(422, "KG_AUDIT_ID_INVALID") from exc
        if not record or record.kind != "change" or record.state != "applied":
            raise HTTPException(404, "KG_AUDIT_NOT_FOUND")
        plans = [p for p in record.data["plans"] if p["before"] and not p["after"]]
        if len(plans)!=1:
            raise HTTPException(422, "KG_RESTORE_REQUIRES_ONE_DELETION")
        p = plans[0]
        links = [dict(id=r["props"].get("id"), before=None, after=r, is_edge=True)
                 for r in p.get("incident", [])]
        if any(not r["id"] for r in links):
            raise HTTPException(409, "KG_RESTORE_EDGE_WITHOUT_ID")
        return dict(id=p["id"], before=None, after=p["before"], is_edge=p["is_edge"], restore_edges=links)
    is_edge = action in {"edge", "edit_edge", "delete_edge"}
    found = None if action in {"create", "edge"} else graph.comparable(await graph.locate(tx, body.target, is_edge))
    if not found and action not in {"create", "edge"}:
        raise HTTPException(404, "KG_ELEMENT_NOT_FOUND")
    current = (graph.edge(found) if is_edge else graph.node(found)) if found else None
    if current and body.revision != current["revision"]:
        raise HTTPException(409, "KG_REVISION_CONFLICT")
    id_ = body.target
    adjacent = []
    if action in {"delete", "delete_edge"}:
        if ((not is_edge and current["type"] not in [*graph.MEDICAL, "Skill"])
                or (is_edge and current["type"] not in graph.RELATIONS)):
            raise HTTPException(422, "KG_NODE_READ_ONLY")
        adjacent = [] if is_edge else await graph.incident(tx, id_, 81)
        if len(adjacent)>80 or graph.revision(adjacent)!=body.impact:
            raise HTTPException(409, "KG_DELETE_IMPACT_CHANGED")
        if adjacent:
            raise HTTPException(409, "KG_NODE_HAS_RELATIONS")
        if await active_references(db, id_, is_edge):
            raise HTTPException(409, "KG_ELEMENT_IN_USE")
        after = None
    elif is_edge:
        source = await reference(db, body.unit, body.excerpt) if body.unit or body.excerpt else None
        refs = list(current["sources"]) if current else []
        if not current and not source:
            raise HTTPException(422, "KG_SOURCE_EXCERPT_MISMATCH")
        if body.remove_source is not None:
            if body.remove_source >= len(refs):
                raise HTTPException(409, "KG_REVISION_CONFLICT")
            refs.pop(body.remove_source)
        if source and source not in refs:
            refs.append(source)
        if not refs:
            raise HTTPException(422, "KG_SOURCE_EXCERPT_MISMATCH")
        if found:
            body = body.model_copy(update=dict(target=body.source_node or found["source"],
                                               related=body.related or found["target"],
                                               kind=body.kind or found["type"]))
        else:
            id_ = "KG2E_"+fingerprint(dict(from_id=body.target,to_id=body.related,type=body.kind,
                                         condition=body.condition.strip() or None,sources=refs))[:24]
        after = edge_row(body, refs, id_)
        if found:
            retained = {k: v for k, v in found["props"].items() if k != "condition"}
            after["props"] = {**retained, **after["props"]}
            if not source and body.remove_source is None and "sources" in found["props"]:
                after["props"]["sources"] = found["props"]["sources"]
    else:
        if action == "create":
            if body.kind == "ClassificationCategory":
                raise HTTPException(422, "KG_CATEGORY_REQUIRES_CANONICAL_SCOPE")
            id_ = new_canonical_id(body.kind)
            name, kind, aliases, blocks = body.name, body.kind, body.aliases, []
        else:
            name, kind, aliases, blocks = current["name"], current["type"], current["aliases"], list(current["content"])
            if action == "edit":
                name, aliases = body.name, body.aliases
                kind = body.kind or kind
                if kind != current["type"]:
                    await graph.check_node_type(tx, id_, current["type"], kind)
            if action == "alias":
                await reference(db, body.unit, body.excerpt)
                if not body.name.strip():
                    raise HTTPException(422, "KG_ALIAS_INVALID")
                aliases = [*aliases, body.name.strip()]
        if action == "edit" and body.remove_block:
            if body.block_index is None or body.block_index >= len(blocks) or len(blocks) < 2:
                raise HTTPException(422, "KG_CONTENT_BLOCK_REQUIRED")
            blocks.pop(body.block_index)
        elif action in {"create", "append"} or (action == "edit" and (body.unit or body.excerpt or body.content_text or body.remove_source is not None)):
            source = await reference(db, body.unit, body.excerpt) if body.unit or body.excerpt else None
            if action == "edit" and body.block_index is not None:
                if body.block_index >= len(blocks):
                    raise HTTPException(409, "KG_REVISION_CONFLICT")
                old = blocks[body.block_index]
                refs = list(old["sources"])
                if body.remove_source is not None:
                    if body.remove_source >= len(refs):
                        raise HTTPException(409, "KG_REVISION_CONFLICT")
                    refs.pop(body.remove_source)
                if source and source not in refs:
                    same = next((i for i, ref in enumerate(refs) if (
                        ref["locator_id"], ref["source_id"]) == (source["locator_id"], source["source_id"])), None)
                    if same is None:
                        refs.append(source)
                    else:
                        refs[same] = source
                if not refs:
                    raise HTTPException(422, "KG_SOURCE_EXCERPT_MISMATCH")
                edited_text = body.content_text.strip() or (body.excerpt if source and len(refs) == 1 else old["text"])
                blocks[body.block_index] = dict(text=edited_text, sources=refs)
            else:
                if not source:
                    raise HTTPException(422, "KG_SOURCE_EXCERPT_MISMATCH")
                block = dict(text=body.content_text.strip() or body.excerpt, sources=[source])
                if block not in blocks:
                    blocks.append(block)
        aliases = list(dict.fromkeys(a.strip() for a in aliases if a.strip() and len(a)<=255))
        after = graph.node_row(id_, kind, name, aliases, blocks, found, body.skill_kind)
    return dict(id=id_, is_edge=is_edge, before=found, after=after, incident=adjacent)


@router.post("/apply")
async def apply(body: Batch, admin: AdminUser, db: DB):
    if not 1 <= len(body.changes)+len(body.proposals) <=20 or len(set(body.proposals)) != len(body.proposals):
        raise HTTPException(422, "KG_CHANGESET_INVALID")
    signature = graph.revision(body.model_dump(mode="json"))
    async with write_lock():
        record = await db.get(KGRecord, body.change_set_id, populate_existing=True)
        proposals = []
        for id_ in body.proposals:
            p = await db.get(KGRecord, id_)
            if not p or p.kind != "proposal":
                raise HTTPException(404, "KG_PROPOSAL_NOT_FOUND")
            proposals.append(p)
        if record:
            stored_request = record.data.get("request")
            same_request = record.data.get("signature") == signature or (
                stored_request is not None and Batch.model_validate(stored_request) == body
            )
            if record.actor!=str(admin.id) or not same_request:
                raise HTTPException(409, "KG_CHANGESET_ID_CONFLICT")
            if record.state == "applied":
                return public(record)
        else:
            pending = await db.scalar(select(KGRecord.id).where(KGRecord.kind=="change", KGRecord.state=="applying").limit(1))
            if pending:
                raise HTTPException(409, "KG_APPLY_RECONCILIATION_REQUIRED")
            if any(p.state!="accepted" for p in proposals):
                raise HTTPException(409, "KG_PROPOSAL_NOT_ACCEPTED")
            changes = body.changes + [Change.model_validate(p.data["change"]) for p in proposals]
            async with graph.transaction() as tx:
                plans = [await plan_change(db, tx, change) for change in changes]
                if len({p["id"] for p in plans}) != len(plans):
                    raise HTTPException(422, "KG_CHANGESET_DUPLICATE_TARGET")
            record = KGRecord(id=body.change_set_id, kind="change", state="applying", actor=str(admin.id),
                              data=dict(signature=signature, request=body.model_dump(mode="json"),
                                        plans=plans, proposals=[str(p.id) for p in proposals]))
            db.add(record)
            for p in proposals:
                p.state = "applying"
            await db.commit()
        try:
            async with graph.transaction() as tx:
                for item in record.data["plans"]:
                    await graph.write_plan(tx, item)
        except HTTPException as exc:
            if exc.status_code < 500:
                record.state = "failed"
                record.data = dict(record.data, error=exc.detail)
                for p in proposals:
                    p.state = "accepted"
                await db.commit()
            raise
        get_graph_store().expires = 0
        record.state = "applied"
        for p in proposals:
            p.state = "applied"
        await db.commit()
        await db.refresh(record)
        return public(record)


@router.post("/changes/{id_}/resume")
async def resume_apply(id_: uuid.UUID, admin: AdminUser, db: DB):
    record = await db.get(KGRecord, id_)
    if not record or record.kind != "change" or "request" not in record.data:
        raise HTTPException(404, "KG_CHANGESET_NOT_FOUND")
    return await apply(Batch.model_validate(record.data["request"]), admin, db)


@router.get("/history")
async def history(admin: AdminUser, db: DB, element: str = "", offset: int = Query(0, ge=0)):
    stmt = select(KGRecord).where(KGRecord.kind=="change")
    if element:
        from sqlalchemy import String, cast
        stmt = stmt.where(cast(KGRecord.data, String).contains(json.dumps(element)))
    rows = (await db.scalars(stmt.order_by(KGRecord.updated_at.desc()).offset(offset).limit(20))).all()
    return [public(r) for r in rows]


@router.post("/documents")
async def upload(admin: AdminUser, service: DocumentAPI, file: Annotated[UploadFile, File()],
                 title: Annotated[str, Form(min_length=1, max_length=255)],
                 author: Annotated[str, Form(max_length=255)] = "",
                 year: Annotated[str, Form(pattern=r"^([0-9]{4})?$")] = "",
                 version: Annotated[str, Form(max_length=50)] = ""):
    if not (file.filename or "").lower().endswith((".pdf", ".txt", ".docx")):
        raise HTTPException(415, "KG_UNSUPPORTED_FILE")
    async with write_lock():
        doc = await service.upload(file, admin.id, title, None, None,
                                   kg_metadata=dict(author=author, year=year, edition=version))
    return dict(id=str(doc.id), source_id=doc.external_id, title=doc.name, hash=doc.source_sha256)


@router.get("/documents")
async def documents(admin: AdminUser, db: DB, offset: int = Query(0, ge=0)):
    rows = (await db.scalars(select(Document).where(Document.external_id.startswith("SRC_KG_"))
            .order_by(Document.created_at.desc()).offset(offset).limit(21))).all()
    return dict(more=len(rows)>20, documents=[dict(
        id=str(d.id), source_id=d.external_id, title=d.name, hash=d.source_sha256,
        metadata=d.import_metadata or {}, mime_type=d.mime_type,
    ) for d in rows[:20]])


class Scope(BaseModel):
    start: int = Field(1, ge=1, le=5000)
    end: int = Field(1, ge=1, le=5000)
    preview: bool = False


@router.post("/documents/{id_}/analysis")
async def analysis(id_: uuid.UUID, body: Scope, admin: AdminUser, db: DB):
    async with write_lock():
        doc = await db.get(Document, id_)
        if not doc or not doc.external_id or not doc.external_id.startswith("SRC_KG_"):
            raise HTTPException(404, "KG_DOCUMENT_NOT_FOUND")
        result = await jobs.enqueue(db, doc, admin.id, body.start, body.end, body.preview)
    return result if body.preview else public(result)


@router.get("/jobs")
async def job_list(admin: AdminUser, db: DB, offset: int = Query(0, ge=0)):
    rows = (await db.scalars(select(KGRecord).where(KGRecord.kind=="job")
            .order_by(KGRecord.created_at.desc()).offset(offset).limit(20))).all()
    return [public(r) for r in rows]


@router.get("/jobs/{id_}")
async def job_detail(id_: uuid.UUID, admin: AdminUser, db: DB):
    job = await db.get(KGRecord, id_)
    if not job or job.kind!="job":
        raise HTTPException(404, "KG_JOB_NOT_FOUND")
    rows = (await db.scalars(select(KGRecord).where(KGRecord.kind=="proposal",
             KGRecord.key.startswith(str(id_)+":")).order_by(KGRecord.key))).all()
    units = {u.external_id: u for u in (await db.scalars(select(SourceUnit).where(
        SourceUnit.external_id.in_([r.data["unit"] for r in rows])))).all()}
    result = []
    for row in rows:
        u = units[row.data["unit"]]
        result.append(dict(public(row), excerpt_context=u.content, page=u.pdf_page_start,
                           source_id=job.data["source_id"], locator=u.external_id))
    labels = {t["classification"] for t in job.data["tasks"] if t.get("classification")}
    classification = ("mixed" if "mixed" in labels or {"medical","irrelevant"} <= labels
                      else "medical" if "medical" in labels
                      else "irrelevant" if labels == {"irrelevant"} else "unknown")
    return dict(job=public(job), proposals=result, classification=classification)


@router.post("/jobs/{id_}/{command}")
async def job_control(id_: uuid.UUID, command: str, admin: AdminUser, db: DB):
    job = await db.get(KGRecord, id_, with_for_update=True)
    if not job or job.kind!="job":
        raise HTTPException(404, "KG_JOB_NOT_FOUND")
    data = deepcopy(job.data)
    if command=="cancel" and job.state in {"running","queued"}:
        job.state = "cancelled"
    elif command=="resume" and job.state in {"failed","cancelled"}:
        for t in data["tasks"]:
            if t["state"] in {"failed","running"} and t["tries"]<jobs.MAX_ATTEMPTS:
                t.update(state="pending", error=None)
        if not any(t["state"]=="pending" for t in data["tasks"]):
            raise HTTPException(409, "KG_JOB_RETRY_LIMIT")
        job.state = "queued"
    else:
        raise HTTPException(409, "KG_JOB_STATE_INVALID")
    job.data = dict(data)
    await db.commit()
    await db.refresh(job)
    return public(job)


class Decision(BaseModel):
    status: str = Field(pattern=r"^(accepted|rejected|pending)$")
    change: Change | None = None


@router.post("/proposals/{id_}")
async def review(id_: uuid.UUID, body: Decision, admin: AdminUser, db: DB):
    async with write_lock():
        p = await db.get(KGRecord,id_,with_for_update=True)
        if not p or p.kind!="proposal":
            raise HTTPException(404, "KG_PROPOSAL_NOT_FOUND")
        if p.state in {"applied","applying"}:
            raise HTTPException(409, "KG_PROPOSAL_LOCKED")
        if body.status=="accepted":
            if not body.change or body.change.action not in {"create","append","alias","edge"}:
                raise HTTPException(422, "KG_PROPOSAL_CHANGE_REQUIRED")
            if body.change.unit!=p.data["unit"]:
                raise HTTPException(422, "KG_PROPOSAL_SOURCE_CHANGED")
            async with graph.transaction() as tx:
                plan = await plan_change(db,tx,body.change)
                if plan["is_edge"]:
                    await graph.check_edge(tx, plan["after"])
        past = p.data.get("decisions", [])
        from datetime import datetime, UTC
        entry = dict(actor=str(admin.id), at=datetime.now(UTC).isoformat(), status=body.status,
                     change=body.change.model_dump() if body.change else None)
        p.data = dict(p.data, change=entry["change"], decisions=[*past, entry])
        p.state = body.status
        await db.commit()
        await db.refresh(p)
        return public(p)
