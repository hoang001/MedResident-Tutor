"""Import the 2026-11-29 delivery as draft revisions and version-bound confirmation."""
import argparse
import asyncio
import hashlib
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import select, text
import app.models
from app.ai.retrieval.evidence import content_hash
from app.common.enums import QuestionType, UserRole
from app.core.config import get_settings
from app.core.database import SessionFactory
from app.modules.documents.models import Document
from app.modules.documents.source_units import SourceUnit
from app.modules.knowledge.service import get_graph_store
from app.modules.practice.structured import Exercise, grade
from app.modules.questions.service import readiness
from app.modules.questions.models import Question, Rubric, RubricCriterion, RubricCriterionSourceUnit
from app.modules.study.questions import approved_questions, question_bank
from app.modules.users.models import User


def hash_bytes(value):
    return hashlib.sha256(value).hexdigest()


def content_sha(question, reference_answer):
    return hash_bytes(json.dumps(dict(question=question,reference_answer=reference_answer),
        ensure_ascii=False,sort_keys=True,separators=(",",":")).encode())


def lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf8").splitlines() if line.strip()]


def rubric_meta(course=None):
    return {"dataset_fields":{"schema_version":"1.0.0","course_id":course,"topic_id":None,
          "scoring_rule":"sum_criterion_scores","validation_status":"unreviewed","expert_review_required":True,
          "expert_review_reason":"Pending review of this revision"}}


CRITERION_META={"dataset_fields":{"acceptable_variants":[],"common_incorrect_claims":[]}}


def exercise(row, evidence_ids):
    kind = row["question_type"].lower()
    options=[{"id":o["id"],"label":o["text"]} for o in (row["items"] if kind=="ordering" else row["options"])]
    key=row["answer_key"].get("correct_option_id")
    return Exercise.model_validate(dict(schema_version="structured-v1",grading_engine="deterministic_v1",
        revision_id=row["id"],legacy_question_id=row["parent_question_id"],review_status="source_checked_expert_review_pending",
        scoring_policy="independent_exact_id_fixed_denominator",parts=[dict(id="answer",kind=kind,label=row["question"],
            max_score=1,options=options,correct_option_id=key,accepted_orders=row["answer_key"].get("accepted_orders",[]),
            criterion_id=row["id"]+":criterion", explanation=row["explanation"],correct_feedback="Khớp đáp án.",
            incorrect_feedback={o["id"]:"Xem đáp án và giải thích." for o in options if o["id"]!=key},
            unanswered_feedback="Chưa trả lời.",evidence_ids=evidence_ids)]))


async def main(apply):
    settings=get_settings()
    root=settings.knowledge_data_root
    delivery=root/"authoring/question-diversity-20261129"
    manifest=json.loads((delivery/"manifest.json").read_text(encoding="utf8"))
    for item in manifest["files"]:
        data=(delivery/item["path"]).read_bytes()
        assert len(data)==item["bytes"] and hash_bytes(data)==item["sha256"],item["path"]
    faculty=json.loads((delivery/"faculty-confirmation.json").read_text(encoding="utf8"))
    baseline={r["id"]:r for r in lines(delivery/"faculty-baseline-ids.jsonl")}
    edits={r["id"]:r for r in lines(delivery/"legacy-question-updates.jsonl")}
    new={r["id"]:r for r in lines(delivery/"structured-questions.jsonl")}
    assert len(baseline)==len(edits)==5886 and baseline.keys()==edits.keys() and len(new)==200 and not new.keys()&baseline.keys()
    source_rows={r["citation_id"]:r for r in lines(delivery/"structured-sources.jsonl")}
    legacy_sources={r["citation_id"]:r for r in lines(delivery/"base-update/answer-sources.jsonl")}
    hidden={id_ for r in lines(delivery/"base-update/display-dedup.jsonl") for id_ in r["hide_only_from_new_self_study_selection"]}
    store=get_graph_store()
    snapshot=await store.snapshot()
    confirmed_path=settings.study_approved_questions_path
    assert confirmed_path and confirmed_path.is_file()
    approved=dict(approved_questions(confirmed_path,confirmed_path.stat().st_mtime_ns))
    bank=question_bank(snapshot,approved)
    catalog={b["id"]:b for b in snapshot.books.values()}
    ocr={}
    for file in (root/"knowledge-extraction/pages").glob("*.jsonl"):
        for p in lines(file):
            ocr.setdefault((p["source_id"],p["pdf_page"]),[]).append(p["text"])
    documents={}
    for sid in {r["source_id"] for r in source_rows.values()}:
        b=catalog[sid]
        file=root/"raw-source"/b["filename"]
        assert file.is_file() and hash_bytes(file.read_bytes())==b["sha256"],sid
        documents[sid]=file
    for key,r in source_rows.items():
        b=catalog[r["source_id"]]
        quote=r["quote"]
        assert (r["source_pdf_sha256"]==b["sha256"] and 1<=r["pdf_page"]<=b["pages"]
            and r["char_start"]==0 and r["char_end"]==len(quote)
            and hash_bytes(quote.encode())==r["quote_sha256"]==r["ocr_page_sha256"]),key
        ocr.setdefault((r["source_id"],r["pdf_page"]),[]).append(quote)
    legacy_mapping={}
    for key,r in legacy_sources.items():
        sid=r.get("source_id")
        pages=r.get("pdf_pages",[])
        quote=r.get("excerpt") or ""
        if (sid in documents and len(pages)==1 and quote
            and catalog[sid]["sha256"]==r.get("source_pdf_sha256")
            and any(quote in t for t in ocr.get((sid,pages[0]),[]))):
            legacy_mapping[key]={**r,"quote":quote,"pdf_page":pages[0],"printed_page":None}
    mapped={}
    report=Counter()
    conflicts=[]
    async with SessionFactory() as db:
        await db.execute(text("SELECT pg_advisory_xact_lock(29112926)"))
        actor=await db.scalar(select(User).where(User.role==UserRole.ADMIN).order_by(User.id).limit(1))
        assert actor
        existing={q.external_id:q for q in await db.scalars(select(Question))}
        for q in existing.values():
            release=(q.import_metadata or {}).get("self_study_release") or {}
            if release.get("id"): approved[release["id"]]=release
        bank=question_bank(snapshot,approved)
        for sid,file in documents.items():
            b=catalog[sid]
            doc=await db.scalar(select(Document).where(Document.external_id==sid))
            if not doc:
                doc=Document(external_id=sid,name=b["title"],original_filename=file.name,storage_path="diversity-reference/"+file.name,
                    mime_type="application/pdf",file_size=file.stat().st_size,source_sha256=b["sha256"],created_by=actor.id,
                    import_metadata={"catalog":{"title":b["title"],"year":b["year"],"book_id":sid}})
                db.add(doc);await db.flush()
            assert doc.source_sha256==b["sha256"],sid
            for key,r in (source_rows|legacy_mapping).items():
                if r["source_id"]!=sid: continue
                page=r["pdf_page"]
                quote=r["quote"]
                uid="SU_DIVERSITY_"+hash_bytes((sid+":"+str(page)+":"+quote).encode())[:32]
                unit=await db.scalar(select(SourceUnit).where(SourceUnit.external_id==uid))
                if not unit:
                    unit=SourceUnit(external_id=uid,document_id=doc.id,title=f"{b['title']} · PDF {page}",content=quote,
                        pdf_page_start=page,pdf_page_end=page,printed_page_start=r.get("printed_page"),printed_page_end=r.get("printed_page"),
                        import_metadata={"expert_review":{"status":"source_trace_checked"},"content_sha256":content_hash(quote),
                            "delivery_citation_id":key,"trace_scope":"quoted OCR page/offset and local PDF identity"})
                    db.add(unit);await db.flush()
                assert unit.document_id==doc.id and unit.content==quote
                mapped[key]=unit
        report["structured_sources_mapped"]=len(source_rows)
        report["legacy_sources_mapped"]=len(legacy_mapping)
        report["legacy_sources_queued"]=len(legacy_sources)-len(legacy_mapping)
        confirmed=set()
        for key,row in edits.items():
            old=existing.get(key)
            study=bank.get(key)
            expected=baseline[key]["confirmed_content_sha256"]
            confirm=dict(source=faculty["confirmation_source"],received_date_vietnam=faculty["received_date_vietnam"],
                  reviewer_name=None,actual_review_date=None,content_sha256=expected,scope=["question","reference_answer"])
            old_match=bool(old and content_sha(old.content,old.reference_answer)==expected)
            study_match=bool(study and content_sha(study["title"],study.get("reference_answer"))==expected)
            if not old_match and not study_match:
                conflicts.append({"id":key,"reason":"baseline_content_mismatch"});continue
            confirmed.add(key)
            linked=[{"source_unit_id":mapped[id_].external_id,"source_id":legacy_sources[id_]["source_id"],
                     "citation_id":id_} for id_ in row["answer_citation_ids"] if id_ in mapped]
            if old_match:
                meta=old.import_metadata or {}
                old.import_metadata={**meta,"faculty_confirmation":confirm,
                   "bank_review":{**meta.get("bank_review",{}),"status":"faculty_confirmed"},
                   "delivery_source_links":linked}
            if study_match and key in approved:
                approved[key]={**approved[key],"faculty_confirmation":confirm,"review_status":"faculty_confirmed",
                    "hide_from_new_study":key in hidden,
                    "delivery_sources":[dict(source_id=legacy_mapping[id_]["source_id"],locator_id=mapped[id_].external_id,
                       title=mapped[id_].title,pdf_pages=[mapped[id_].pdf_page_start],printed_pages=[],
                       excerpt=mapped[id_].content) for id_ in row["answer_citation_ids"] if id_ in legacy_mapping]}
                if old and (old.import_metadata or {}).get("self_study_release"):
                    old.import_metadata={**old.import_metadata,"self_study_release":approved[key]}
            if row["effective_action"]!="stage_changed_revision":continue
            revision="DELIVERY_REV_"+hash_bytes(key.encode())[:32]
            if revision in existing:
                report["revision_noop"]+=1
                continue
            after=row["after"]
            modified=Question(external_id=revision,question_type=QuestionType.SHORT_ANSWER,is_available=False,
                    content=after["question"],reference_answer=after["reference_answer"],created_by=actor.id,
                    import_metadata={"origin":"admin_ui","bank_review":{"status":"needs_review"},
                        "previous_revision":key if old else None,"parent_question_id":key,
                        "delivery_review":row,"delivery_study_revision":bool(study and not old),"authoring":{"course":row.get("course","")}})
            db.add(modified);await db.flush()
            rs=row["rubric_after"] or []
            if rs:
                rb=Rubric(external_id=revision+":rubric",question_id=modified.id,name="Tiêu chí bản chỉnh lý",
                    max_score=sum(r["max_score"] for r in rs),import_metadata=rubric_meta())
                db.add(rb);await db.flush()
                for i,c in enumerate(rs,1):
                    criterion=RubricCriterion(external_id=revision+f":criterion:{i}",rubric_id=rb.id,
                            description=c["description"],score=c["max_score"],criterion_order=i,import_metadata=CRITERION_META)
                    db.add(criterion);await db.flush()
                    units=list(dict.fromkeys(mapped[x].id for x in c.get("source_citation_ids",[]) if x in mapped))
                    db.add_all(RubricCriterionSourceUnit(criterion_id=criterion.id,source_unit_id=uid,evidence_order=j)
                               for j,uid in enumerate(units,1))
            report["revision_staged"]+=1
        report["faculty_confirmed"]=len(confirmed)
        report["old_ids_present"]=len((set(existing)|set(bank)) & baseline.keys())
        definitions={}
        for key,row in new.items():
            parent=row["parent_question_id"]
            assert parent in baseline and row["parent_content_sha256"]==baseline[parent]["confirmed_content_sha256"],key
            units=list(dict.fromkeys(mapped[id_].id for id_ in row["evidence_refs"]))
            by_id={u.id:u for u in mapped.values()}
            ex=exercise(row,[by_id[uid].external_id for uid in units])
            definitions[key]=ex
            old=existing.get(key)
            if old:
                if (old.import_metadata or {}).get("delivery_sha256")==hash_bytes(json.dumps(row,sort_keys=True).encode()):
                    report["structured_noop"]+=1
                else:conflicts.append({"id":key,"reason":"structured_id_exists"})
                continue
            q=Question(external_id=key,question_type=QuestionType.MULTIPLE_CHOICE,is_available=False,created_by=actor.id,
                content=row["question"],reference_answer=row["reference_answer"],explanation=row["explanation"],
                import_metadata={"origin":"admin_ui","parent_question_id":parent,"bank_review":{"status":"needs_review"},
                  "delivery_sha256":hash_bytes(json.dumps(row,sort_keys=True).encode()),
                  "authoring":{"topic":row["topic"],"course":row["course_ids"][0]},
                  "dataset_fields":{"course_id":row["course_ids"][0],"course_ids":row["course_ids"],
                     "question_format":row["question_type"].lower(),"structured_exercise":ex.model_dump()}})
            db.add(q);await db.flush()
            rb=Rubric(external_id=key+":rubric",question_id=q.id,name="Chấm theo đáp án",max_score=1,import_metadata=rubric_meta(row["course_ids"][0]))
            db.add(rb);await db.flush()
            c=RubricCriterion(external_id=key+":criterion",rubric_id=rb.id,
                description="Chấm theo đáp án đã lưu của phiên bản bài tập.",score=1,criterion_order=1,import_metadata=CRITERION_META)
            db.add(c);await db.flush()
            db.add_all(RubricCriterionSourceUnit(criterion_id=c.id,source_unit_id=uid,evidence_order=i)
                       for i,uid in enumerate(units,1))
            await db.flush()
            await readiness(db,q)
            report[row["question_type"]]+=1
        for f in lines(delivery/"grading-fixtures.jsonl"):
            ans=f["answer"]
            value=ans.get("selected_option_id",ans.get("ordered_item_ids"))
            assert grade(definitions[f["question_id"]],{"answer":value})["total_score"]==f["expected_score"],f["question_id"]
            report["grading_fixtures_pass"]+=1
        source_mapping={k:v.external_id for k,v in mapped.items()}
        from fastapi import HTTPException
        for ex in definitions.values():
            p=ex.parts[0]
            ids=[o.id for o in p.options]
            bad=(None,"not-in-choice",ids,4) if p.kind!="ordering" else (None,ids[:-1],[ids[0]]*len(ids),ids[:-1]+["bad"]," / ".join(ids))
            for value in bad:
                try:grade(ex,{"answer":value})
                except HTTPException as exc: assert exc.status_code==422
                else:raise AssertionError("Invalid answer accepted")
                report["invalid_payloads_rejected"]+=1
        if apply:
            from shutil import copy2
            backup=root/"backups/question-diversity-20261129/approved-self-study-before.jsonl"
            backup.parent.mkdir(exist_ok=True,parents=True)
            if not backup.exists():copy2(confirmed_path,backup)
            draft=confirmed_path.with_suffix(".diversity.tmp")
            draft.write_text("".join(json.dumps(v,ensure_ascii=False)+"\n" for _,v in sorted(approved.items())
                                     if v.get("publication_status")=="approved_for_self_study"),encoding="utf8")
            await db.commit()
            draft.replace(confirmed_path)
        else:
            await db.rollback()
    await store.close()
    output=dict(mode="apply" if apply else "dry-run",counts=dict(report),conflicts=conflicts,
                source_mapping=source_mapping,source_queue=sorted(set(legacy_sources)-legacy_mapping.keys()))
    (delivery/(output["mode"]+"-result.json")).write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding="utf8")
    print(json.dumps({"counts":report,"conflicts":len(conflicts)}))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--apply",action="store_true")
    asyncio.run(main(parser.parse_args().apply))
