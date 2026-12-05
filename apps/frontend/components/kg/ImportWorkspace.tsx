"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {newRequestKey} from "@/lib/idempotency";
import {Audit, Change, Node, Schema, Sources, emptyChange, kg, kgError} from "./shared";
import styles from "./workspace.module.css";

type Doc={id:string;source_id:string;title:string;hash:string};
type Comparison={excerpt:string;raw:string;candidates:{id:string;name:string;type:string;content:string[]}[];source_refs:Record<string,Node["sources"][]>};
type Task={index:number;state:string;tries:number;classification?:string;error?:string;comparison?:Comparison};
type Job={id:string;state:string;data:{document_id:string;title:string;source_id:string;tasks:Task[];unreadable:number[];provider:string;review_only?:boolean}};
type Proposal={id:string;state:string;page:number;source_id:string;locator:string;excerpt_context:string;data:Change&{reason:string;change?:Change}};
type Estimate={chunks:number;requests_max:number;unreadable:number[];state:string};
type Review={job:Job;proposals:Proposal[];classification:string};
const active=(state:string)=>["queued","running"].includes(state);
const states:Record<string,string>={queued:"Chờ xử lý",running:"Đang phân tích",completed:"Đã phân tích",failed:"Có phần phân tích lỗi",cancelled:"Đã hủy",needs_ocr:"Cần OCR",empty:"Không có nội dung đọc được",pending:"Chờ xem",accepted:"Chấp nhận",rejected:"Từ chối",applied:"Đã áp dụng",applying:"Đang áp dụng"};
const actions:Record<string,string>={create:"Tạo node",append:"Bổ sung nội dung",alias:"Thêm bí danh",edge:"Tạo cạnh",duplicate:"Có thể trùng",conflict:"Khác biệt / mâu thuẫn",exclude:"Giữ ngoài"};
const classifications:Record<string,string>={medical:"Nội dung y học",mixed:"Nội dung pha trộn",irrelevant:"Ngoài lĩnh vực y học",unknown:"Chưa đủ dữ liệu"};

function ProposalEditor({proposal,schema,selected,toggle,onDecision}:{proposal:Proposal;schema?:Schema;selected:boolean;toggle:()=>void;onDecision:(id:string,status:string,change?:Change)=>Promise<void>}) {
  const p=proposal.data;
  const [edit,setEdit]=useState<Change>(p.change||{...emptyChange,action:["create","append","alias","edge"].includes(p.action)?p.action:"append",target:p.target||"",related:p.related||"",name:p.name||"",kind:p.kind||"",unit:p.unit,excerpt:p.excerpt,condition:p.condition||""});
  const [target,setTarget]=useState<Node>();
  const [error,setError]=useState("");
  const locked=["applied","applying"].includes(proposal.state);
  async function lookup(id:string) {
    if(!id)return undefined;
    const result=await kg<{node:Node}>("/nodes/"+encodeURIComponent(id));
    setTarget(result.node);
    return result.node;
  }
  useEffect(()=>{
    if(!p.target)return;
    let current=true;
    void kg<{node:Node}>("/nodes/"+encodeURIComponent(p.target))
      .then(result=>{if(current)setTarget(result.node);})
      .catch(e=>{if(current)setError(kgError(e));});
    return ()=>{current=false;};
  },[p.target]);
  async function accept() {
    setError("");
    try {
      const current=edit.action==="append"||edit.action==="alias"? target?.id===edit.target?target:await lookup(edit.target):undefined;
      await onDecision(proposal.id,"accepted",{...edit,revision:current?.revision||""});
    } catch(e){setError(kgError(e));}
  }
  return <article className={styles.row}>
    <h3>{actions[p.action]||p.action} · {p.name||p.target||proposal.locator}</h3>
    <p>{states[proposal.state]||proposal.state} · Vị trí {proposal.page} · {proposal.locator}</p>
    <div className={styles.reviewColumns}>
      <section>
        <h4>Nguồn mới và đề xuất</h4>
        <p>{p.reason}</p><blockquote>{p.excerpt}</blockquote>
        {p.action==="edge"&&<p>{p.target} → {p.kind} → {p.related}{p.condition?" · "+p.condition:""}</p>}
        <details><summary>Đoạn nguồn đầy đủ</summary><blockquote>{proposal.excerpt_context}</blockquote></details>
        <Sources items={[{source_id:proposal.source_id,locator_id:proposal.locator,pdf_pages:[proposal.page],excerpt:p.excerpt}]}/>
      </section>
      <section>
        <h4>Node và nguồn hiện có</h4>
        {target?<><strong>{target.name}</strong><p className={styles.notice}>{target.type} · {target.id}</p>
          {target.content.map((block,i)=><div key={i}><blockquote>{block.text}</blockquote><Sources items={block.sources}/></div>)}
          {!!target.sources.length&&<Sources items={target.sources}/>}</>:
          <p className={styles.notice}>{p.target?"Đang đối chiếu node "+p.target:"Đề xuất không chỉ định node hiện có."}</p>}
      </section>
    </div>
    {!locked&&<details><summary>Duyệt hoặc chỉnh sửa</summary><div className={styles.form}>
      <label>Hành động<select value={edit.action} onChange={e=>setEdit({...edit,action:e.target.value,kind:""})}>
        {["create","append","alias","edge"].map(a=><option key={a} value={a}>{actions[a]}</option>)}</select></label>
      {edit.action!=="create"&&<div className={styles.controls}>
        <label>ID node hiện có<input value={edit.target} onChange={e=>{setTarget(undefined);setEdit({...edit,target:e.target.value});}}/></label>
        <button onClick={()=>void lookup(edit.target).catch(e=>setError(kgError(e)))}>Xem nội dung hiện có</button>
      </div>}

      {(edit.action==="create"||edit.action==="alias")&&<label>{edit.action==="alias"?"Bí danh":"Tên node mới"}<input value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>}
      {(edit.action==="create"||edit.action==="edge")&&<label>Loại<select value={edit.kind} onChange={e=>setEdit({...edit,kind:e.target.value})}>
        <option value="">Chọn loại</option>{(edit.action==="edge"?Object.keys(schema?.relations||{}):(schema?.types||[]).filter(t=>t!=="ClassificationCategory")).map(t=><option key={t}>{t}</option>)}
      </select></label>}
      {edit.action==="edge"&&<><label>ID node đích đã tồn tại<input value={edit.related} onChange={e=>setEdit({...edit,related:e.target.value})}/></label>
        <label>Điều kiện của cạnh<input value={edit.condition} onChange={e=>setEdit({...edit,condition:e.target.value})}/></label></>}
      <label>Sau thay đổi · đoạn trích dùng làm căn cứ<textarea rows={4} value={edit.excerpt} onChange={e=>setEdit({...edit,excerpt:e.target.value})}/></label>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.controls}>
        <button onClick={()=>void accept()}>Chấp nhận</button>
        <button onClick={()=>void onDecision(proposal.id,"rejected").catch(e=>setError(kgError(e)))}>Từ chối</button>
        <button onClick={()=>void onDecision(proposal.id,"pending").catch(e=>setError(kgError(e)))}>Để lại chờ xem</button>
      </div>
    </div></details>}
    {proposal.state==="accepted"&&<label><span><input type="checkbox" checked={selected} onChange={toggle}/> Chọn để áp dụng</span></label>}
  </article>;
}

export function ImportWorkspace() {
  const [schema,setSchema]=useState<Schema>();
  const [docs,setDocs]=useState<Doc[]>([]);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [documentId,setDocumentId]=useState("");
  const [review,setReview]=useState<Review>();
  const [estimate,setEstimate]=useState<Estimate>();
  const [start,setStart]=useState(1);
  const [end,setEnd]=useState(1);
  const [selected,setSelected]=useState<string[]>([]);
  const [filter,setFilter]=useState("");
  const [page,setPage]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [request,setRequest]=useState<{id:string;hash:string}>();
  const fail=(e:unknown)=>setError(kgError(e));
  const loadDocs=()=>kg<{documents:Doc[]}>("/documents").then(r=>setDocs(r.documents));
  const loadJobs=()=>kg<Job[]>("/jobs").then(setJobs);
  const loadJob=(id:string)=>kg<Review>("/jobs/"+id).then(setReview);
  useEffect(()=>{
    void kg<Schema>("/schema").then(setSchema).catch(fail);
    void loadDocs().catch(fail);
    void loadJobs().catch(fail);
  },[]);
  const jobId=review?.job.id;
  const polling=!!review&&active(review.job.state);
  useEffect(()=>{
    if(!jobId||!polling)return;
    const timer=setInterval(()=>{void loadJob(jobId).catch(fail);},2500);
    return ()=>clearInterval(timer);
  },[jobId,polling]);
  async function act(fn:()=>Promise<void>) {
    setBusy(true);setError("");setNotice("");
    try {await fn();} catch(e){fail(e);} finally {setBusy(false);}
  }
  async function analyze(preview:boolean) {
    await act(async()=>{
      const endpoint="/documents/"+documentId+"/analysis";
      if(preview)setEstimate(await kg<Estimate>(endpoint,{start,end,preview}));
      else {const job=await kg<Job>(endpoint,{start,end,preview});await loadJob(job.id);await loadJobs();}
    });
  }
  async function decide(id:string,status:string,change?:Change) {
    await kg("/proposals/"+id,{status,change});
    if(status!=="accepted")setSelected(values=>values.filter(x=>x!==id));
    if(jobId)await loadJob(jobId);
  }
  const currentSelection=selected.filter(id=>review?.proposals.some(p=>p.id===id&&["accepted","applying"].includes(p.state)));
  async function apply() {
    await act(async()=>{
      const hash=currentSelection.join(",");
      const id=request?.hash===hash?request.id:newRequestKey();
      setRequest({id,hash});
      const result=await kg<Audit>("/apply",{change_set_id:id,proposals:currentSelection});
      setNotice("Đã áp dụng bộ thay đổi "+result.id+".");
      setSelected([]);setConfirm(false);setRequest(undefined);
      if(jobId)await loadJob(jobId);
    });
  }
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>Nhập tài liệu vào KG</h1><p className={styles.notice}>Tải nguồn, phân tích theo phạm vi rồi duyệt từng thay đổi.</p></div>
      <Link href="/admin/kg">Về đồ thị tri thức</Link></header>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    <div className={styles.split}>
      <aside className={styles.page}>
        <form className={styles.panel+" "+styles.form} onSubmit={e=>{
          e.preventDefault();const fields=new FormData(e.currentTarget);
          void act(async()=>{const doc=await kg<Doc>("/documents",fields);setDocumentId(doc.id);setEstimate(undefined);await loadDocs();setNotice("Đã lưu nguồn "+doc.source_id+".");});
        }}>
          <h2>Tải tài liệu</h2>
          <label>File PDF có chữ, DOCX hoặc TXT<input name="file" type="file" required accept=".pdf,.docx,.txt"/></label>
          <label>Tên tài liệu<input name="title" required maxLength={255}/></label>
          <label>Tác giả hoặc cơ quan<input name="author" maxLength={255}/></label>
          <label>Năm<input name="year" inputMode="numeric" pattern="[0-9]{4}"/></label>
          <label>Phiên bản<input name="version" maxLength={50}/></label>
          <button disabled={busy} type="submit">Lưu tài liệu</button>
        </form>
        <section className={styles.panel+" "+styles.form}>
          <h2>Phạm vi phân tích</h2>
          <label>Tài liệu<select value={documentId} onChange={e=>{setDocumentId(e.target.value);setEstimate(undefined);}}>
            <option value="">Chọn tài liệu đã lưu</option>{docs.map(d=><option value={d.id} key={d.id}>{d.title}</option>)}
          </select></label>
          <div className={styles.controls}><label>Từ trang PDF<input type="number" min={1} value={start} onChange={e=>{setStart(+e.target.value);setEstimate(undefined);}}/></label>
            <label>Đến trang PDF<input type="number" min={1} value={end} onChange={e=>{setEnd(+e.target.value);setEstimate(undefined);}}/></label></div>
          <p className={styles.notice}>DOCX/TXT dùng vị trí logic 1. Tối đa {schema?.max_pages||15} trang và {schema?.max_chunks||24} đoạn mỗi job.</p>
          <div className={styles.controls}>
            <button disabled={busy||!documentId} onClick={()=>void analyze(true)}>Xem quy mô</button>
            <button disabled={busy||!estimate||(!["needs_ocr","empty"].includes(estimate.state)&&schema?.extraction==="off")} onClick={()=>void analyze(false)}>Phân tích</button>
          </div>
          {schema?.extraction==="off"&&<p>Chưa bật bộ phân tích. Vẫn có thể lưu file và xem quy mô.</p>}
          {estimate&&<p role="status">{estimate.chunks} đoạn · tối đa {estimate.requests_max} yêu cầu kể cả retry.
            {!!estimate.unreadable.length&&" Trang cần OCR: "+estimate.unreadable.join(", ")+". "}
            {estimate.state!=="queued"&&states[estimate.state]}</p>}
        </section>
        <section className={styles.panel}><h2>Job gần đây</h2>
          <button onClick={()=>void loadJobs().catch(fail)}>Tải lại</button>
          {!jobs.length&&<p>Chưa có job.</p>}
          <ul className={styles.list}>{jobs.map(j=><li key={j.id}><button className={styles.link} onClick={()=>{setSelected([]);setConfirm(false);void loadJob(j.id).catch(fail);}}>{j.data.title}</button>
            <p>{states[j.state]||j.state}</p></li>)}</ul>
        </section>
      </aside>
      <section className={styles.panel}>
        <h2>Đề xuất cần duyệt</h2>
        {!review?<p>Chọn một job để xem tiến độ và đề xuất.</p>:<>
          <h3>{review.job.data.title}</h3>
          <p role="status">{states[review.job.state]||review.job.state} · {review.job.data.tasks.filter(t=>["done","failed"].includes(t.state)).length}/{review.job.data.tasks.length} đoạn đã xử lý · {review.job.data.provider}</p>
          <p>Phân loại phạm vi đã đọc: {classifications[review.classification]||classifications.unknown}</p>
          {!!review.job.data.unreadable.length&&<p>Trang cần OCR: {review.job.data.unreadable.join(", ")}</p>}
          <details><summary>Tiến độ từng đoạn</summary><ul>{review.job.data.tasks.map(t=><li key={t.index}>Đoạn {t.index} · {t.state} {t.classification||""} {t.error||""} · {t.tries} lần</li>)}</ul></details>
          {review.job.data.review_only&&<p className={styles.notice}>Đối chiếu từ lượt thử đã khóa. Các bản ghi này dùng để rà kết quả.</p>}
          {review.job.data.tasks.map(t=>t.comparison&&<details key={t.index} open>
            <summary>Đối chiếu kết quả model · đoạn {t.index}</summary>
            <div className={styles.reviewColumns}><section>
              <h4>Tài liệu upload</h4><blockquote>{t.comparison.excerpt}</blockquote>
              <h4>Output nguyên trạng</h4><pre>{t.comparison.raw}</pre>
              {t.error&&<p className={styles.error}>Validator: {t.error}</p>}
            </section><section>
              <h4>Ứng viên gửi cho model</h4>
              {!t.comparison.candidates.length&&<p>Không tìm thấy ứng viên.</p>}
              {t.comparison.candidates.map(c=><details key={c.id}>
                <summary>{c.name} · {c.type}</summary>
                <p className={styles.notice}>{c.id}</p>
                {c.content.map((text,i)=><blockquote key={i}>{text}</blockquote>)}
                <Sources items={t.comparison?.source_refs[c.id]?.flat()||[]}/>
              </details>)}
            </section></div>
          </details>)}
          <div className={styles.controls}>
            {active(review.job.state)&&<button disabled={busy} onClick={()=>void act(async()=>{await kg("/jobs/"+jobId+"/cancel",{});await loadJob(jobId!);await loadJobs();})}>Hủy job</button>}
            {!review.job.data.review_only&&["failed","cancelled"].includes(review.job.state)&&<button disabled={busy} onClick={()=>void act(async()=>{await kg("/jobs/"+jobId+"/resume",{});await loadJob(jobId!);await loadJobs();})}>Tiếp tục phần chưa xong</button>}
            <label>Loại đề xuất<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Tất cả</option>{Object.entries(actions).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
            <label>Trang/vị trí<input type="number" min={1} value={page} onChange={e=>setPage(e.target.value)}/></label>
            <button disabled={review.job.data.review_only||!currentSelection.length||busy} onClick={()=>setConfirm(true)}>Xem bộ thay đổi ({currentSelection.length})</button>
          </div>
          {confirm&&<section className={styles.row}><h3>Xác nhận áp dụng</h3><ul>{review.proposals.filter(p=>currentSelection.includes(p.id)).map(p=><li key={p.id}>{actions[p.data.change?.action||p.data.action]} · {p.data.change?.name||p.data.change?.target||p.locator}</li>)}</ul>
            <div className={styles.controls}><button disabled={busy||!currentSelection.length} onClick={()=>void apply()}>Áp dụng đã chọn</button>
              <button onClick={()=>setConfirm(false)}>Hủy xác nhận</button></div></section>}
          {!review.proposals.length&&<p>Chưa có đề xuất để duyệt.</p>}
          {review.proposals.filter(p=>(!filter||p.data.action===filter)&&(!page||p.page===+page)).map(p=><ProposalEditor key={p.id} proposal={p} schema={schema} selected={selected.includes(p.id)}
            toggle={()=>setSelected(values=>values.includes(p.id)?values.filter(x=>x!==p.id):[...values,p.id])} onDecision={decide}/>)}
        </>}
      </section>
    </div>
  </main>;
}
