"""Bounded KG v2 reads and transactional writes using the offline taxonomy."""
import hashlib
import json
from contextlib import asynccontextmanager

from fastapi import HTTPException
from neo4j import AsyncGraphDatabase
from neo4j.exceptions import Neo4jError, DriverError

from app.core.config import get_settings
from knowledge_pipeline.kg_v2.contracts import MEDICAL, RELATIONS, TYPES
from knowledge_pipeline.kg_v2.loader import encode_properties
from app.modules.knowledge.service import unpack

NODE = "(n) WHERE (n:MedicalConcept OR n:Skill OR n:SampleQuestion) AND n.id IS NOT NULL"
NODE_FIELDS = "RETURN n.id AS id, labels(n) AS labels, properties(n) AS props"
EDGE_FIELDS = "RETURN a.id AS source, b.id AS target, type(r) AS type, properties(r) AS props"
OVERVIEW_NODE_LIMIT = 10000
OVERVIEW_EDGE_LIMIT = 30000


COURSE_MEMBERS = (
    "MATCH (c:Course)-[:HAS_STUDY_PLAN]->(:CourseStudyPlan)"
    "-[:HAS_READING]->(:StudyChapter)-[:HAS_EXTRACTED_NODE]->(n) "
    "WHERE n.id IS NOT NULL AND (n:MedicalConcept OR n:Skill OR n:SampleQuestion)"
)


async def overview_courses(tx):
    return await records(tx, COURSE_MEMBERS+
                         " RETURN c.course_code AS code, c.name AS name, count(DISTINCT n.id) AS count"
                         " ORDER BY toInteger(substring(code, 5)), code")


async def overview(tx, course=""):
    match = COURSE_MEMBERS+" AND c.course_code=$course WITH DISTINCT n" if course else "MATCH "+NODE
    rows = await records(tx, match+" RETURN n.id AS id, labels(n) AS labels,"
                         " coalesce(n.name,n.text,n.id) AS name ORDER BY id LIMIT $limit",
                         course=course, limit=OVERVIEW_NODE_LIMIT+1)
    visible = [dict(id=row["id"], name=row["name"],
                    type=next((kind for kind in TYPES if kind in row["labels"]), None))
               for row in rows[:OVERVIEW_NODE_LIMIT]]
    ids = [row["id"] for row in visible]
    links = await records(tx, "MATCH (a)-[r]->(b) WHERE a.id IN $ids AND b.id IN $ids "
                          "AND (a:MedicalConcept OR a:Skill OR a:SampleQuestion) "
                          "AND (b:MedicalConcept OR b:Skill OR b:SampleQuestion) "
                          "RETURN r.id AS id,a.id AS source,b.id AS target,type(r) AS type, "
                          "r.condition AS condition,elementId(r) AS view_key ORDER BY id,view_key LIMIT $limit",
                          ids=ids, limit=OVERVIEW_EDGE_LIMIT+1)
    return dict(nodes=visible, edges=[dict(id=r["id"], source=r["source"], target=r["target"],
                type=r["type"], condition=r["condition"], sources=[], revision=r["view_key"])
                for r in links[:OVERVIEW_EDGE_LIMIT]],
                limited=len(rows)>OVERVIEW_NODE_LIMIT or len(links)>OVERVIEW_EDGE_LIMIT)


def revision(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def node(row):
    if not row:
        return None
    p = row["props"]
    return {
        "id": row["id"], "type": next((t for t in TYPES if t in row["labels"]), None),
        "name": p.get("name") or p.get("text") or row["id"], "aliases": p.get("aliases", []),
        "content": unpack(p.get("content"), []), "sources": unpack(p.get("sources"), []),
        "revision": revision([sorted(row["labels"]), p]), "kind": p.get("kind"),
    }


def edge(row):
    return dict(id=row["props"].get("id"), source=row["source"], target=row["target"], type=row["type"],
                condition=row["props"].get("condition"), sources=unpack(row["props"].get("sources"), []),
                revision=revision(row))


@asynccontextmanager
async def transaction():
    s = get_settings()
    if not all((s.neo4j_uri, s.neo4j_username, s.neo4j_password)):
        raise HTTPException(503, "KG_UNAVAILABLE")
    try:
        async with AsyncGraphDatabase.driver(
            s.neo4j_uri, auth=(s.neo4j_username, s.neo4j_password), connection_timeout=5
        ) as driver, driver.session(database=s.neo4j_database) as session:
            async with await session.begin_transaction(timeout=25) as tx:
                yield tx
                await tx.commit()
    except (Neo4jError, DriverError, OSError) as exc:
        raise HTTPException(503, "KG_UNAVAILABLE") from exc


async def records(tx, query, **params):
    return await (await tx.run(query, **params)).data()


async def nodes(tx, q="", kind="", source="", offset=0, limit=24):
    where = (
        " AND ($kind='' OR $kind IN labels(n))"
        " AND ($source='' OR coalesce(n.content,'') CONTAINS $source OR coalesce(n.sources,'') CONTAINS $source)"
        " AND ($q='' OR toLower(n.id) CONTAINS $q OR toLower(coalesce(n.name,n.text,'')) CONTAINS $q"
        " OR any(a IN coalesce(n.aliases,[]) WHERE toLower(a) CONTAINS $q))"
    )
    args = dict(q=q.casefold(), kind=kind, source=source)
    count = (await records(tx, "MATCH "+NODE+where+" RETURN count(n) AS count", **args))[0]["count"]
    total = (await records(tx, "MATCH "+NODE+" RETURN count(n) AS count"))[0]["count"]
    result = await records(tx, "MATCH "+NODE+where+" "+NODE_FIELDS+
                           " ORDER BY toLower(coalesce(n.name,n.text,n.id)), id SKIP $offset LIMIT $limit",
                           offset=offset, limit=limit, **args)
    return dict(nodes=[node(row) for row in result], count=count, total=total)


async def locate(tx, id_, edge_id=False):
    if edge_id:
        rows = await records(tx, "MATCH (a)-[r {id:$id}]->(b) "+EDGE_FIELDS+" LIMIT 2", id=id_)
    else:
        rows = await records(tx, "MATCH "+NODE+" AND n.id=$id "+NODE_FIELDS+" LIMIT 2", id=id_)
    if len(rows) > 1:
        raise HTTPException(409, "KG_ID_AMBIGUOUS")
    return rows[0] if rows else None


async def incident(tx, id_, limit=81, offset=0, direction="both", relation="", view=False):
    return await records(tx, "MATCH (n {id:$id})-[r]-() "
                         "WITH DISTINCT r, startNode(r) AS a, endNode(r) AS b WHERE "
                         "((a.id=$id AND $direction<>'in') OR (b.id=$id AND $direction<>'out')) "
                         "AND ($relation='' OR type(r)=$relation) "
                         "AND (NOT $view OR (a.id IS NOT NULL AND b.id IS NOT NULL "
                         "AND (a:MedicalConcept OR a:Skill OR a:SampleQuestion) "
                         "AND (b:MedicalConcept OR b:Skill OR b:SampleQuestion))) "+EDGE_FIELDS+
                         " ORDER BY r.id,a.id,b.id,type(r), elementId(r) SKIP $offset LIMIT $limit",
                         id=id_, limit=limit, offset=offset, direction=direction, relation=relation, view=view)


async def detail(tx, id_, offset=0, direction="both", relation=""):
    row = await locate(tx, id_)
    if not row:
        raise HTTPException(404, "KG_NODE_NOT_FOUND")
    links = await incident(tx, id_, 41, offset, direction, relation, view=True)
    adjacent = links if not offset and direction == "both" and not relation else await incident(tx, id_, 1, view=True)
    any_relation = bool(adjacent) or bool(await incident(tx, id_, 1))
    others = sorted({rel[k] for rel in links[:40] for k in ("source", "target")} - {id_, None})
    neighbours = await records(tx, "MATCH "+NODE+" AND n.id IN $ids "+NODE_FIELDS, ids=others)
    return dict(node=node(row), edges=[edge(r) for r in links[:40]],
                neighbours=[node(n) for n in neighbours], more=len(links)>40 and offset<4000,
                any_relation=any_relation, has_viewable_relation=bool(adjacent),
                offset_limited=len(links)>40 and offset>=4000)


async def region_links(tx, ids, relation):
    rows = await records(tx, "UNWIND $ids AS id MATCH (a {id:id})-[r]->(b) "
                         "WHERE b.id IN $ids AND ($relation='' OR type(r)=$relation) "+EDGE_FIELDS+
                         " ORDER BY r.id,a.id,b.id,type(r),elementId(r) LIMIT 321", ids=ids, relation=relation)
    return dict(edges=[edge(row) for row in rows[:320]], more=len(rows)>320)


def node_row(id_, kind, name, aliases, blocks, prior=None, skill_kind=""):
    if kind == "Skill" and (not prior or "Skill" in prior["labels"]):
        data = encode_properties(dict(id=id_, type=kind, name=name.strip(), content=blocks))
        props = {**(prior["props"] if prior else {}), **data}
        if not skill_kind and not prior:
            raise HTTPException(422, "KG_SKILL_KIND_REQUIRED")
        if skill_kind:
            props["kind"] = skill_kind
        labels = sorted(prior["labels"]) if prior else ["Skill"]
    elif kind in MEDICAL:
        data = encode_properties(dict(id=id_, type=kind, name=name.strip(), aliases=aliases, content=blocks))
        props = {**(prior["props"] if prior else {}), **data}
        labels = sorted({"MedicalConcept",kind} | (set(prior["labels"])-set(MEDICAL) if prior else set()))
    else:
        raise HTTPException(422, "KG_NODE_INVALID")
    if not name.strip() or not blocks:
        raise HTTPException(422, "KG_NODE_INVALID")
    return dict(id=id_, labels=labels, props=props)


async def check_node_type(tx, id_, previous, kind):
    if previous not in MEDICAL or kind not in MEDICAL or "ClassificationCategory" in (previous, kind):
        raise HTTPException(422, "KG_NODE_TYPE_CHANGE_RESTRICTED")
    links = await incident(tx, id_, 81)
    if len(links)>80:
        raise HTTPException(409, "KG_NODE_TYPE_IMPACT_TOO_LARGE")
    for row in links:
        domain, range_ = RELATIONS.get(row["type"], ((), ()))
        left = {"type": kind} if row["source"] == id_ else node(await locate(tx, row["source"]))
        right = {"type": kind} if row["target"] == id_ else node(await locate(tx, row["target"]))
        if (not left or not right or left["type"] not in domain or right["type"] not in range_
                or (row["type"] == "IS_A" and left["type"] != right["type"])):
            raise HTTPException(409, "KG_NODE_TYPE_RELATION_CONFLICT")


async def check_edge(tx, row):
    kind, left, right = row["type"], row["source"], row["target"]
    if kind not in RELATIONS or left == right:
        raise HTTPException(422, "KG_RELATION_INVALID")
    start, end = node(await locate(tx, left)), node(await locate(tx, right))
    domain, range_ = RELATIONS[kind]
    if not start or not end or start["type"] not in domain or end["type"] not in range_ or (
        kind == "IS_A" and start["type"] != end["type"]
    ):
        raise HTTPException(422, "KG_RELATION_DIRECTION_INVALID")
    matches = await records(tx, "MATCH (a {id:$a})-[r:`"+kind+"`]->(b {id:$b}) "+
                            "WHERE coalesce(r.condition,'')=coalesce($condition,'') AND coalesce(r.sources,'[]')=$sources "+
                            "AND coalesce(r.id,'')<>$id RETURN r.id AS id LIMIT 1",
                            a=left, b=right, id=row["props"]["id"], condition=row["props"].get("condition"),
                            sources=row["props"]["sources"])
    if matches:
        raise HTTPException(409, "KG_RELATION_DUPLICATE")
    if kind in {"IS_A", "HAS_SUBSKILL"}:
        cycle = await records(tx, "MATCH (a {id:$b}),(b {id:$a}) "+
                              "WHERE EXISTS { MATCH p=(a)-[:`"+kind+"`*1..]->(b) WHERE all(r IN relationships(p) WHERE coalesce(r.id,'')<>$id) } RETURN a.id AS id LIMIT 1",
                              a=left, b=right, id=row["props"]["id"])
        if cycle:
            raise HTTPException(409, "KG_RELATION_CYCLE")


def comparable(row):
    if row and "labels" in row:
        return {**row, "labels": sorted(row["labels"])}
    return row


async def write_plan(tx, plan):
    id_, is_edge, before, after = (plan[k] for k in ("id", "is_edge", "before", "after"))
    current = comparable(await locate(tx, id_, is_edge))
    if current == after and current != before:
        return
    if current != before:
        raise HTTPException(409, "KG_REVISION_CONFLICT")
    if is_edge:
        if before and not after:
            await records(tx, "MATCH ()-[r {id:$id}]->() DELETE r", id=id_)
        elif after:
            await check_edge(tx, after)
            kind = after["type"]
            if before:
                await records(tx, "MATCH ()-[r {id:$id}]->() DELETE r", id=id_)
            await records(tx, "MATCH (a {id:$a}),(b {id:$b}) CREATE (a)-[r:`"+kind+"`]->(b) SET r=$props",
                          a=after["source"], b=after["target"], props=after["props"])
    elif after:
        if before:
            labels = ""
            if before["labels"] != after["labels"]:
                previous, kind = node(before)["type"], node(after)["type"]
                await check_node_type(tx, id_, previous, kind)
                labels = " REMOVE n:`"+previous+"` SET n:`"+kind+"`"
            await records(tx, "MATCH "+NODE+" AND n.id=$id SET n=$props"+labels, id=id_, props=after["props"])
        else:
            if set(after["labels"]) - (set(TYPES) | {"MedicalConcept"}):
                raise HTTPException(422, "KG_NODE_INVALID")
            labels = ":".join("`"+label+"`" for label in after["labels"])
            await records(tx, "CREATE (n:"+labels+") SET n=$props", props=after["props"])
            for link in plan.get("restore_edges", []):
                await write_plan(tx, link)
    else:
        if await incident(tx, id_, 81) != plan["incident"]:
            raise HTTPException(409, "KG_DELETE_IMPACT_CHANGED")
        if plan["incident"]:
            raise HTTPException(409, "KG_NODE_HAS_RELATIONS")
        await records(tx, "MATCH "+NODE+" AND n.id=$id DELETE n", id=id_)
