"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {newRequestKey} from "@/lib/idempotency";
import {Audit, Change, Edge, Node, Schema, SourceField, Sources, emptyChange, kg, kgError} from "./shared";
import {GraphCanvas,edgeKey} from "./GraphCanvas";
import styles from "./workspace.module.css";

type Summary=Pick<Node,"id"|"type"|"name"|"aliases"|"revision">;
type Result={nodes:Summary[];count:number;total:number};
type Detail={node:Node;edges:Edge[];neighbours:Summary[];more:boolean;any_relation:boolean;has_viewable_relation:boolean;offset_limited:boolean};
type Direction="both"|"in"|"out";
type Region={nodes:Summary[];edges:Edge[]};
type Course={code:string;name:string;count:number};
type Overview={nodes:Pick<Node,"id"|"type"|"name">[];edges:Edge[];limited:boolean};
const merge=<T,>(before:T[],after:T[],key:(item:T)=>string)=>[...new Map([...before,...after].map(item=>[key(item),item])).values()];
const nodeKey=(node:Summary)=>node.id;
type Impact={target:Node|Edge;edges:Edge[];impact:string;references:string[]};

export function GraphWorkspace() {
  const [schema,setSchema]=useState<Schema>();
  const [result,setResult]=useState<Result>();
  const [detail,setDetail]=useState<Detail>();
  const [history,setHistory]=useState<Audit[]>();
  const [edge,setEdge]=useState<Edge>();
  const [form,setForm]=useState<Change>();
  const [impact,setImpact]=useState<Impact>();
  const [mode,setMode]=useState("graph");
  const [overview,setOverview]=useState<{course:string;data?:Overview}>();
  const [courses,setCourses]=useState<Course[]>([]);
  const courseTitle=courses.find(c=>c.code===overview?.course)?.name;
  const [showAll,setShowAll]=useState(false);
  const [region,setRegion]=useState<Region>({nodes:[],edges:[]});
  const [root,setRoot]=useState("");
  const [hidden,setHidden]=useState<string[]>([]);
  const [direction,setDirection]=useState<Direction>("both");
  const [relation,setRelation]=useState("");
  const [expandedPages,setExpandedPages]=useState<Record<string,number>>({});
  const [panel,setPanel]=useState(false);
  const [left,setLeft]=useState(true);
  const [full,setFull]=useState(false);
  const [fitKey,setFitKey]=useState(0);
  const [internal,setInternal]=useState<{edges:Edge[];more:boolean}>({edges:[],more:false});
  const [linksVersion,setLinksVersion]=useState(0);
  const selectionVersion=useRef(0);
  const [preview,setPreview]=useState(false);
  const [loading,setLoading]=useState(false);

  const pending=useRef(0);
  function canLeave() {return !form||window.confirm("Bỏ thay đổi chưa lưu?");}
  function selectEdge(value:Edge,inspect=true) {
    if(!canLeave())return;
    setForm(undefined);setImpact(undefined);setEdge(value);if(inspect)setPanel(true);
  }
  useEffect(()=>{
    if(!form)return;
    const warning=(event:BeforeUnloadEvent)=>event.preventDefault();
    window.addEventListener("beforeunload",warning);
    return ()=>window.removeEventListener("beforeunload",warning);
  },[form]);
  useEffect(()=>setPreview(false),[form]);
  function read(id:string, at=0) {
    const params=new URLSearchParams({offset:String(at),direction,relation});
    return kg<Detail>("/nodes/"+encodeURIComponent(id)+"?"+params);
  }
  function integrate(data:Detail,replace=false) {
    setRegion(old=>{
      const nodes=merge(replace?[]:old.nodes,[data.node,...data.neighbours],nodeKey).slice(0,180);
      const ids=new Set(nodes.map(n=>n.id));
      const edges=merge(replace?[]:old.edges,data.edges,edgeKey).filter(e=>ids.has(e.source)&&ids.has(e.target)).slice(0,320);
      return {nodes,edges};
    });
  }
  async function expand(id:string) {
    const at=Math.max(0,expandedPages[id]||0);
    const serial=selectionVersion.current;
    setLoading(true);setError("");
    try {
      const data=await read(id,at);
      if(serial!==selectionVersion.current)return;
      integrate(data);
      setExpandedPages(old=>({...old,[id]:data.more?at+40:-1}));
    } catch(e){if(serial===selectionVersion.current)fail(e);}
    finally {if(serial===selectionVersion.current)setLoading(false);}
  }
  const [offset,setOffset]=useState(0);
  const [relationOffset,setRelationOffset]=useState(0);
  const [q,setQ]=useState("");
  const [kind,setKind]=useState("");
  const [source,setSource]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [saving,setSaving]=useState(false);
  const [request,setRequest]=useState<{id:string;change:Change}>();
  const fail=(e:unknown)=>setError(kgError(e));
  function load(at=0) {
    setError("");
    const query=new URLSearchParams({q,kind,source,offset:String(at)});
    return kg<Result>("/nodes?"+query).then(r=>{setResult(r);setOffset(at);}).catch(fail);
  }
  async function openOverview(course=overview?.course||"") {
    if(!canLeave())return;
    const serial=++pending.current;
    selectionVersion.current++;
    setLoading(true);setError("");
    try {
      const graph=overview?.course===course&&overview.data?overview.data:await kg<Overview>("/overview?"+new URLSearchParams({course}));
      if(serial!==pending.current)return;
      setOverview({course,data:graph});setShowAll(true);setMode("graph");setFitKey(n=>n+1);
      setDetail(undefined);setEdge(undefined);setForm(undefined);setImpact(undefined);setPanel(false);
      setHistory(undefined);
    } catch(e){if(serial===pending.current)fail(e);}
    finally {if(serial===pending.current)setLoading(false);}
  }
  async function choose(id:string,at=0,refresh=false,fit=!refresh,inspect=true,replace=false) {
    if(!refresh&&!canLeave())return;
    const serial=++pending.current;
    selectionVersion.current++;
    setError("");setLoading(true);setHistory(undefined);setForm(undefined);setImpact(undefined);if(inspect)setPanel(true);
    if(!refresh)setEdge(undefined);
    try {
      const r=await read(id,at);
      if(serial!==pending.current)return;
      if(replace) {
        setInternal({edges:[],more:false});
        setLinksVersion(n=>n+1);
      }
      setShowAll(false);
      if(showAll)setMode("graph");
      setDetail(r);setRelationOffset(at);setRoot(old=>replace?id:old||id);
      setHidden(old=>replace?[]:old.filter(key=>key!==id));
      if(at===0&&(fit||refresh)) {
        integrate(r,replace);
        setExpandedPages(old=>({...replace?{}:old,[id]:r.more?40:-1}));
      }
      if(fit)setFitKey(n=>n+1);
    } catch(e){if(serial===pending.current)fail(e);}
    finally{if(serial===pending.current)setLoading(false);}
  }
  useEffect(()=>{
    selectionVersion.current++;
    setExpandedPages({});
    setRegion(old=>({...old,edges:[]}));
    setInternal({edges:[],more:false});
    if(detail)void choose(detail.node.id,0,true,false,false);
    // Filters change the current query without changing the exploration root.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[direction,relation]);
  useEffect(()=>{
    void kg<Schema>("/schema").then(setSchema).catch(fail);
    void kg<Course[]>("/overview-courses").then(setCourses).catch(fail);
    void kg<Result>("/nodes").then(setResult).catch(fail);
  },[]);
  async function save(change:Change) {
    setError("");setNotice("");setSaving(true);
    const key=request&&JSON.stringify(request.change)===JSON.stringify(change)?request.id:newRequestKey();
    setRequest({id:key,change});
    try {
      const audit=await kg<Audit>("/apply",{change_set_id:key,changes:[change]});
      setOverview(old=>old&&{...old,data:undefined});setShowAll(false);
      setRequest(undefined);setNotice("Đã áp dụng thay đổi "+audit.id+".");
      setForm(undefined);setImpact(undefined);setHistory(undefined);
      const plan=audit.data.plans[0];
      if(change.action==="delete_edge") {
        setRegion(old=>({...old,edges:old.edges.filter(e=>e.id!==change.target)}));setEdge(undefined);
        if(detail)await choose(detail.node.id,0,true);
      } else if(!plan.after) {
        setRegion(old=>({nodes:old.nodes.filter(n=>n.id!==plan.id),edges:old.edges.filter(e=>e.source!==plan.id&&e.target!==plan.id)}));
        if(root===plan.id)setRoot("");
        setDetail(undefined);setEdge(undefined);
      } else if(["create","edit","append"].includes(change.action))await choose(plan.id,0,true);
      else if(detail) {
        const fresh=await read(detail.node.id);
        setDetail(fresh);
        const updated=fresh.edges.find(e=>e.id===plan.id);
        if(updated) {
          setEdge(updated);
          setRegion(old=>({...old,nodes:merge(old.nodes,fresh.neighbours,nodeKey).slice(-180),edges:old.edges.map(e=>e.id===updated.id?updated:e)}));
        }
      }
      setExpandedPages({});
      setLinksVersion(n=>n+1);
      await load(offset);
    } catch(e){fail(e);} finally {setSaving(false);}
  }
  const focused=detail?.node;
  const editable=!!focused&&(schema?.types.includes(focused.type)||focused.type==="Skill");
  function beginNodeEdit(block?:number,remove=false) {
    if(!focused||!canLeave())return;
    setImpact(undefined);
    const item=block===undefined?undefined:focused.content[block];
    setForm({...emptyChange,action:"edit",target:focused.id,kind:focused.type,name:focused.name,
      aliases:focused.aliases,revision:focused.revision,block_index:block,remove_block:remove,
      content_text:remove?undefined:item?.text,skill_kind:focused.kind==="practical"?"practical":focused.kind==="cognitive"?"cognitive":""});
  }
  const views=region.nodes.filter(n=>!hidden.includes(n.id));
  const viewIds=new Set(views.map(n=>n.id));
  const regionSignature=JSON.stringify(views.map(n=>n.id));
  useEffect(()=>{
    let current=true;
    const ids=JSON.parse(regionSignature) as string[];
    if(ids.length)void kg<{edges:Edge[];more:boolean}>("/region-links",{ids,relation})
      .then(value=>{if(current)setInternal(value);}).catch(e=>{if(current)fail(e);});
    return ()=>{current=false;};
    // Only membership and filters affect the induced subgraph.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[regionSignature,relation,linksVersion]);
  const eligible=merge(internal.edges,region.edges,edgeKey).filter(e=>
    viewIds.has(e.source)&&viewIds.has(e.target)&&(!relation||e.type===relation)&&(
      direction==="both"||!focused||(direction==="in"?e.target===focused.id:e.source===focused.id)||
      (e.source!==focused.id&&e.target!==focused.id)
    ));
  const shownEdges=eligible.slice(0,320);
  useEffect(()=>{
    if(!full)return;
    const exit=(event:KeyboardEvent)=>{if(event.key==="Escape")setFull(false);};
    window.addEventListener("keydown",exit);
    return ()=>window.removeEventListener("keydown",exit);
  },[full]);

  const options=detail ? [detail.node,...detail.neighbours,...region.nodes,...(result?.nodes||[])].filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i) : result?.nodes||[];
  const isEdge=form?.action==="edge"||form?.action==="edit_edge";
  const editableRefs=form?.action==="edit_edge"?edge?.sources:
    form?.block_index===undefined?undefined:focused?.content[form.block_index]?.sources;
  const [endpointResults,setEndpointResults]=useState<Summary[]>([]);
  function searchEndpoints(query:string) {
    if(!query.trim()){setEndpointResults([]);return;}
    void kg<Result>("/nodes?limit=12&q="+encodeURIComponent(query)).then(r=>setEndpointResults(r.nodes)).catch(fail);
  }
  const hints=form?.action==="create"&&form.name ? (result?.nodes||[]).filter(n=>n.name.toLowerCase().includes(form.name.toLowerCase())||n.aliases.some(a=>a.toLowerCase()===form.name.toLowerCase())):[];

  function deletion(id:string, relation=false) {
    if(!canLeave())return;
    setError("");
    void kg<Impact>("/impact/"+encodeURIComponent(id)+"?relation="+relation).then(x=>{setImpact(x);setForm(undefined);}).catch(fail);
  }
  return <main className={styles.page+" "+styles.workbench+(full?" "+styles.full:"")}>
    <header className={styles.header}><div><h1>Đồ thị tri thức</h1><p className={styles.notice}>Tìm, đối chiếu nguồn và quản lý các phần tử trong KG.</p></div>
      <Link href="/admin/kg/import">Nhập tài liệu vào KG</Link></header>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    <form className={styles.searchbar} onSubmit={e=>{e.preventDefault();void load();}}>
          <label>Tên, bí danh hoặc ID<input value={q} onChange={e=>setQ(e.target.value)}/></label>
          <label>Loại node<select value={kind} onChange={e=>setKind(e.target.value)}>
            <option value="">Tất cả</option>{[...new Set([...(schema?.types||[]),"Skill","SampleQuestion"])].map(t=><option key={t}>{t}</option>)}
          </select></label>
          <label>ID tài liệu nguồn<input value={source} onChange={e=>setSource(e.target.value)}/></label>
          <button type="submit">Tìm node</button>
          <button type="button" aria-expanded={left} onClick={()=>setLeft(!left)}>{left?"Ẩn danh sách":"Hiện danh sách"}</button>
          <button type="button" aria-pressed={full} onClick={()=>setFull(!full)}>{full?"Thoát toàn màn hình":"Toàn màn hình"}</button>
        </form>
        <div className={styles.split}>
      <aside className={styles.panel+" "+styles.results} hidden={!left}>
        <h2>Kết quả tìm kiếm</h2>
        {result&&<p className={styles.notice}>{result.nodes.length} kết quả trong trang · {result.count} khớp trong KG</p>}
        {!result&&<p>Đang tải danh sách…</p>}
        {result?.count===0&&<p>Không có node khớp.</p>}
        <ul className={styles.list}>{result?.nodes.map(n=><li key={n.id}>
          <button className={focused?.id===n.id?styles.selected:styles.link} onClick={()=>void choose(n.id,0,false,true,true,true)}>{n.name}</button>
          <div className={styles.notice}>{n.type} · {n.id}</div>
        </li>)}</ul>
        <div className={styles.controls}><button disabled={offset===0} onClick={()=>void load(Math.max(0,offset-24))}>Trang trước</button>
          <button disabled={!result||offset+24>=result.count} onClick={()=>void load(offset+24)}>Trang sau</button></div>
      </aside>
      <section className={styles.exploration}>
        <div className={styles.panel+" "+styles.visual}>
          <div className={styles.header}><h2>{showAll?(courseTitle||"Toàn bộ KG"):focused?.name||"Vùng đang xem"}</h2>
            <div className={styles.controls}>
              <button aria-pressed={showAll} disabled={loading||showAll} onClick={()=>void openOverview()}>
                {showAll?"Đang xem tổng quan":focused?(courseTitle?"Trở về đồ thị môn":"Trở về toàn bộ KG"):"Xem toàn bộ KG"}
              </button>
              {!showAll&&[["graph","Đồ thị"],["tree","Cây"],["list","Danh sách"]].map(([id,label])=><button key={id} aria-pressed={mode===id} onClick={()=>setMode(id)}>{label}</button>)}
              <button onClick={()=>{if(canLeave()){setForm({...emptyChange,kind:schema?.types[0]||""});setImpact(undefined);setPanel(true);}}}>Thêm node</button>
              {(focused||edge)&&<button aria-expanded={panel} onClick={()=>setPanel(!panel)}>{panel?"Đóng chi tiết":"Mở chi tiết"}</button>}
            </div>
          </div>
          <div className={styles.controls}>
            <label>Phạm vi đồ thị<select disabled={loading} value={overview?.course||""}
              onChange={e=>void openOverview(e.target.value)}>
              <option value="">Toàn bộ KG</option>
              {courses.map(c=><option key={c.code} value={c.code}>{c.name} · {c.count} node</option>)}
            </select></label>
            {!!overview?.course&&<button disabled={loading} onClick={()=>void openOverview("")}>Xem toàn bộ KG</button>}
          </div>
          {!showAll&&<div className={styles.controls}>
            <label>Chiều kết nối<select value={direction} disabled={!!form} onChange={e=>setDirection(e.target.value as Direction)}>
              <option value="both">Cả hai</option><option value="in">Đi vào</option><option value="out">Đi ra</option>
            </select></label>
            <label>Lọc quan hệ<select value={relation} disabled={!!form} onChange={e=>setRelation(e.target.value)}>
              <option value="">Tất cả</option>{Object.keys(schema?.relations||{}).map(t=><option key={t}>{t}</option>)}
            </select></label>
            {focused&&<><button disabled={loading} onClick={()=>void expand(focused.id)}>{expandedPages[focused.id]>0?"Tải thêm kết nối":"Mở rộng kết nối"}</button>
            <button onClick={()=>void choose(focused.id,0,false,true,true,true)}>Đặt làm tâm</button>
            <button onClick={()=>setHidden(old=>[...old,focused.id])}>Ẩn khỏi màn hình</button></>}
            {!!hidden.length&&<button onClick={()=>setHidden([])}>Hiện lại phần tử đã ẩn</button>}
          </div>}
          {loading&&<p role="status">Đang tải từ Neo4j…</p>}
          {(!showAll&&(region.nodes.length>=180||eligible.length>=320||internal.more||detail?.offset_limited))&&<p role="status">Đã đạt giới hạn 180 node hoặc 320 cạnh. Chọn một node làm tâm để khám phá tiếp.</p>}
          <div hidden={mode!=="graph"}><p className={styles.notice}>{showAll?overview?.data?.nodes.length:views.length} node · {showAll?overview?.data?.edges.length:shownEdges.length} cạnh trong hình</p>
            {showAll&&<p className={styles.notice}>{overview?.data?.limited?"Đã đạt giới hạn hiển thị. ":""}Chọn một node để xem vùng kết nối và nội dung chi tiết.</p>}
            {focused&&!loading&&!detail?.edges.length&&<p className={styles.notice} role="status">
              {!detail?.any_relation?"Node này không có quan hệ trong Neo4j.":!detail?.has_viewable_relation
                ?"Node có quan hệ ngoài phạm vi loại node hiển thị.":"Không có quan hệ khớp bộ lọc hoặc trang kết nối này."}
            </p>}
            <GraphCanvas overview={showAll} items={showAll?overview?.data?.nodes||[]:views} edges={showAll?overview?.data?.edges||[]:shownEdges} selected={focused?.id||""} selectedEdge={edge&&edgeKey(edge)} fitKey={fitKey} onSelect={id=>void choose(id,0,false,showAll,showAll,showAll)} onEdge={e=>showAll?void choose(e.source,0,false,true,true,true):selectEdge(e,false)} onInspect={()=>setPanel(true)}/></div>
          {mode==="tree"&&(root?<TreeBranch key={JSON.stringify([root,direction,relation])} id={root} name={options.find(n=>n.id===root)?.name||root} ancestors={[]} read={read} choose={id=>void choose(id)} onEdge={selectEdge}/>:<p>Chọn node làm gốc từ danh sách kết quả.</p>)}
          {mode==="tree"&&focused&&<button onClick={()=>setMode("graph")}>Xem node đã chọn trên đồ thị</button>}
          {mode==="list"&&<ul className={styles.list}>{views.map(n=><li key={n.id}><button className={styles.link} onClick={()=>void choose(n.id)}>{n.name}</button> · {n.type}</li>)}
            {shownEdges.map(e=><li key={edgeKey(e)}><button className={styles.link} onClick={()=>selectEdge(e)}>{views.find(n=>n.id===e.source)?.name} → {e.type} → {views.find(n=>n.id===e.target)?.name}</button></li>)}</ul>}
        </div>
        <div className={styles.inspector}>
        {focused&&panel&&<section className={styles.panel}>
          {edge&&<div className={styles.row}><h3>{edge.type}</h3><p><button className={styles.link} onClick={()=>void choose(edge.source)}>{options.find(n=>n.id===edge.source)?.name||edge.source}</button> → <button className={styles.link} onClick={()=>void choose(edge.target)}>{options.find(n=>n.id===edge.target)?.name||edge.target}</button></p><p>{edge.condition||"Không có điều kiện riêng"}</p>
            <Sources items={edge.sources}/>
            {edge.id&&schema?.relations[edge.type]&&<div className={styles.controls}><button onClick={()=>setForm({...emptyChange,action:"edit_edge",target:edge.id||"",source_node:edge.source,related:edge.target,kind:edge.type,condition:edge.condition||"",revision:edge.revision})}>Sửa cạnh</button>
              <button onClick={()=>deletion(edge.id||"",true)}>Xem trước khi xóa cạnh</button></div>}</div>}
          <h2>Chi tiết node</h2><h3>{focused.name}</h3><p>{focused.type} · {focused.id}{focused.kind?" · "+focused.kind:""}</p>
          <p>Bí danh: {focused.aliases.join(", ")||"Chưa có"}</p>
          <div className={styles.controls}>
            {editable&&<button onClick={()=>beginNodeEdit()}>Sửa node</button>}
            {schema?.types.includes(focused.type)&&<button onClick={()=>deletion(focused.id)}>Xem trước khi xóa</button>}
            <button onClick={()=>{if(canLeave()){setForm({...emptyChange,action:"edge",target:focused.id});setImpact(undefined);}}}>Thêm quan hệ</button>
            <button onClick={()=>void kg<Audit[]>("/history?element="+encodeURIComponent(focused.id)).then(setHistory).catch(fail)}>Lịch sử chỉnh sửa</button>
          </div>
          {history&&<div><h3>Lịch sử chỉnh sửa</h3>{!history.length&&<p>Chưa có chỉnh sửa qua web.</p>}
            {history.map(h=><details key={h.id}><summary>{h.updated_at} · {h.state} · {h.id}</summary><pre>{JSON.stringify(h.data.plans,null,2)}</pre></details>)}</div>}
          {focused.content.map((b,i)=><article className={styles.row} key={i}><p className={styles.notice}>{b.sources.some(ref=>ref.excerpt===b.text)?"Trích nguyên văn":"Nội dung tổng hợp · xem nguồn kèm theo"}</p><blockquote>{b.text}</blockquote><Sources items={b.sources}/>
            {editable&&<div className={styles.controls}>
              <button onClick={()=>beginNodeEdit(i)}>Sửa đoạn này</button>
              {focused.content.length>1&&<button onClick={()=>beginNodeEdit(i,true)}>Bỏ đoạn này</button>}
            </div>}
          </article>)}
          {!!focused.sources.length&&<Sources items={focused.sources}/>}
          <h3>Quan hệ đi vào và đi ra</h3>
          {!detail?.edges.length&&<p>Node này chưa có quan hệ hiển thị.</p>}
          <ul className={styles.list}>{detail?.edges.map((r,i)=><li key={edgeKey(r)||i}>
            <button className={styles.link} onClick={()=>selectEdge(r)}>{r.source===focused.id?"Đi ra":"Đi vào"} · {r.type} {r.condition?" · "+r.condition:""}</button>
            {" · "}<button className={styles.link} onClick={()=>void choose(r.source===focused.id?r.target:r.source)}>
              {options.find(n=>n.id===(r.source===focused.id?r.target:r.source))?.name||(r.source===focused.id?r.target:r.source)}
            </button>
          </li>)}</ul>
          <div className={styles.controls}>{relationOffset>0&&<button onClick={()=>void choose(focused.id,relationOffset-40)}>Cạnh trang trước</button>}
            {detail?.more&&<button onClick={()=>void choose(focused.id,relationOffset+40)}>Cạnh trang sau</button>}</div>

        </section>}
        {form&&<form className={styles.panel+" "+styles.form} onSubmit={e=>{e.preventDefault();if(preview)void save(form);else setPreview(true);}}>
          <h2>{isEdge?(form.action==="edge"?"Thêm quan hệ":"Sửa quan hệ"):form.action==="create"?"Thêm node":"Sửa node"}</h2>
          {isEdge?<><>
              <label>Node nguồn<input required list="kg-node-options" value={form.action==="edge"?form.target:form.source_node||""} onChange={e=>setForm(form.action==="edge"?{...form,target:e.target.value}:{...form,source_node:e.target.value})}/></label>
              <label>Loại quan hệ<select required value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>
                <option value="">Chọn quan hệ</option>{Object.keys(schema?.relations||{}).map(t=><option key={t}>{t}</option>)}</select></label>
              <label>Node đích<input required list="kg-node-options" value={form.related} onChange={e=>setForm({...form,related:e.target.value})}/></label>
              <label>Tìm đầu mút theo tên, bí danh hoặc ID<input type="search" onChange={e=>searchEndpoints(e.target.value)}/></label>
              {endpointResults.length>0&&<ul className={styles.list}>{endpointResults.map(n=><li key={n.id}>{n.name} · {n.type}
                <div className={styles.controls}><button type="button" onClick={()=>setForm(form.action==="edge"?{...form,target:n.id}:{...form,source_node:n.id})}>Dùng làm nguồn</button>
                <button type="button" onClick={()=>setForm({...form,related:n.id})}>Dùng làm đích</button></div></li>)}</ul>}
              <datalist id="kg-node-options">{merge(options,endpointResults,nodeKey).map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</datalist>
            </><label>Điều kiện<input value={form.condition} onChange={e=>setForm({...form,condition:e.target.value})}/></label></>:
            <>{(form.action==="create"||(schema?.types.includes(form.kind)&&!["ClassificationCategory","Skill"].includes(form.kind)))&&<label>Loại node<select required value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>
              <option value="">Chọn loại</option>{schema?.types.filter(t=>t!=="ClassificationCategory"&&(form.action==="create"||t!=="Skill")).map(t=><option key={t}>{t}</option>)}</select></label>}
            {form.kind==="Skill"&&<label>Loại kỹ năng<select required value={form.skill_kind||""} onChange={e=>setForm({...form,skill_kind:e.target.value as Change["skill_kind"]})}>
              <option value="">{form.action==="create"?"Chọn loại kỹ năng":"Giữ nguyên"}</option><option value="cognitive">Nhận thức</option><option value="practical">Thực hành</option>
            </select></label>}
            <label>Tên node<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
            {form.action==="create"&&form.name&&<button type="button" onClick={()=>{setQ(form.name);void kg<Result>("/nodes?q="+encodeURIComponent(form.name)).then(setResult).catch(fail);}}>Tìm node có thể trùng</button>}
            {!!hints.length&&<p role="status">Có thể trùng với {hints.map(n=>n.name).join(", ")}.</p>}
            <label>Bí danh, phân cách bằng dấu phẩy<input value={form.aliases.join(",")} onChange={e=>setForm({...form,aliases:e.target.value.split(",")})}/></label>
            {form.action==="edit"&&focused&&<p className={styles.notice}>Tên hiện tại: {focused.name}. {form.block_index===undefined?"Đoạn thêm vào được lưu cùng nguồn riêng.":"Sửa trong cùng đơn vị nguồn."}</p>}
            {form.remove_block&&focused&&form.block_index!==undefined
              ?<blockquote>{focused.content[form.block_index]?.text}</blockquote>
              :<label>Nội dung giảng viên biên soạn<textarea rows={4} maxLength={10000} value={form.content_text||""} onChange={e=>setForm({...form,content_text:e.target.value})}/></label>}</>}
          {!form.remove_block&&!!editableRefs?.length&&<fieldset className={styles.fieldset}><legend>Nguồn đang gắn</legend>
            <Sources items={editableRefs}/>
            <label>Bỏ nguồn khi lưu<select value={form.remove_source??""} onChange={e=>setForm({...form,remove_source:e.target.value===""?undefined:Number(e.target.value)})}>
              <option value="">Giữ các nguồn hiện có</option>{editableRefs.map((r,i)=><option key={i} value={i}>{r.title||r.source_id} · {r.locator_id}</option>)}
            </select></label></fieldset>}
          {!form.remove_block&&<SourceField value={form} onChange={setForm}/>}
          {preview&&<div className={styles.row} role="status"><strong>Xem trước thay đổi</strong><p>{isEdge?[form.action==="edge"?form.target:form.source_node,form.kind,form.related].join(" → "):form.name}</p><p>{form.remove_block?"Xóa khối nội dung và nguồn gắn với khối này.":form.condition||form.content_text||form.excerpt}</p></div>}
          <div className={styles.controls}><button type="submit" disabled={saving}>{preview?"Lưu vào KG":"Xem trước thay đổi"}</button>
            <button type="button" onClick={()=>{if(canLeave())setForm(undefined);}}>Hủy</button></div>
        </form>}
        {impact&&<section className={styles.panel}>
          <h2>Ảnh hưởng khi xóa</h2><p>{impact.target.id} · {impact.edges.length} cạnh đi kèm.</p>
          <ul>{impact.edges.map((r,i)=><li key={edgeKey(r)||i}>{r.source} → {r.type} → {r.target}</li>)}</ul>
          {impact.edges.length>0&&<p>Hãy xử lý các quan hệ đang tham chiếu node trước khi xóa.</p>}{!!impact.references?.length&&<p>Câu hỏi đang phát hành tham chiếu: {impact.references.join(", ")}.</p>}<p>Audit lưu bản trước khi xóa. Tài liệu và lượt chấm đã lưu vẫn đọc được.</p>
          <div className={styles.controls}><button disabled={saving||impact.edges.length>0||!!impact.references?.length} onClick={()=>void save({...emptyChange,action:"source" in impact.target?"delete_edge":"delete",target:impact.target.id||"",impact:impact.impact,revision:impact.target.revision})}>Xác nhận xóa</button>
            <button onClick={()=>setImpact(undefined)}>Hủy</button></div>
        </section>}
        <details className={styles.panel}><summary>Audit và khôi phục</summary>
          <button onClick={()=>void kg<Audit[]>("/history").then(setHistory).catch(fail)}>Tải audit gần đây</button>
          {history?.map(h=><div className={styles.row} key={h.id}><details><summary>{h.id} · {h.state}</summary><pre>{JSON.stringify(h.data.plans,null,2)}</pre></details>
            {h.state==="applying"&&<button onClick={()=>void kg("/changes/"+h.id+"/resume",{}).then(()=>{setNotice("Đã đối soát bộ thay đổi.");return kg<Audit[]>("/history").then(setHistory);}).catch(fail)}>Tiếp tục áp dụng</button>}
            {h.state==="applied"&&h.data.plans.some(p=>p.before&&!p.after)&&<button disabled={saving} onClick={()=>void save({...emptyChange,action:"restore",target:h.id})}>Khôi phục phần tử</button>}</div>)}
        </details>
        </div>
      </section>
    </div>
  </main>;
}


function TreeBranch({id,name,ancestors,read,choose,onEdge}:{id:string;name:string;ancestors:string[];
  read:(id:string,at?:number)=>Promise<Detail>;choose:(id:string)=>void;onEdge:(edge:Edge)=>void}) {
  const [open,setOpen]=useState(false);
  const [edges,setEdges]=useState<Edge[]>([]);
  const [nodes,setNodes]=useState<Summary[]>([]);
  const [offset,setOffset]=useState(0);
  const [more,setMore]=useState(true);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const cycle=ancestors.includes(id);
  async function append() {
    setLoading(true);setError("");
    try {
      const result=await read(id,offset);
      setEdges(old=>merge(old,result.edges,edgeKey));
      setNodes(old=>merge(old,result.neighbours,nodeKey));
      setMore(result.more);setOffset(offset+40);
    } catch(e){setError(kgError(e));} finally{setLoading(false);}
  }
  return <div className={styles.branch}>
    {!cycle&&ancestors.length<4&&<button aria-expanded={open} disabled={loading} onClick={()=>{setOpen(!open);if(!open&&!offset)void append();}}>{open?"Gập nhánh":"Mở nhánh"}</button>}
    <button className={styles.link} onClick={()=>choose(id)}>{name}</button>
    {cycle&&<span> · Đã gặp trên nhánh này</span>}
    {ancestors.length>=4&&!cycle&&<span> · Giới hạn 4 bước</span>}
    {open&&<div className={styles.children}>
      {loading&&<p role="status">Đang tải nhánh…</p>}
      {error&&<p role="alert">{error}</p>}
      {!loading&&!error&&!edges.length&&<p>Không có quan hệ phù hợp.</p>}
      {edges.map(e=>{
        const next=e.source===id?e.target:e.source;
        return <div key={edgeKey(e)}>
          <button className={styles.link} onClick={()=>onEdge(e)}>{e.source===id?"→":"←"} {e.type}{e.condition?" · "+e.condition:""}</button>
          <TreeBranch id={next} name={nodes.find(n=>n.id===next)?.name||next} ancestors={[...ancestors,id]} read={read} choose={choose} onEdge={onEdge}/>
        </div>;
      })}
      {more&&!loading&&<button onClick={()=>void append()}>Tải thêm trong nhánh</button>}
    </div>}
  </div>;
}
