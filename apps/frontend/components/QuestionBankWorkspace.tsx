"use client";
import CourseAssignmentPanel from "@/components/CourseAssignmentPanel";
import {FormEvent,useEffect,useRef,useState} from "react";
import {ApiError,apiRequest,errorMessage} from "@/lib/api";
import {questionTitle} from "@/lib/practice-display";
import {Alert,Badge,EmptyState,Loading,PageHeading,Pagination} from "@/components/ui";
import {Icon} from "@/components/Icon";
import {AuthoringPanel,AuthoringBundle} from "@/components/AuthoringPanel";
import {CourseAutocomplete} from "@/components/CourseAutocomplete";

type Source={source_unit_id:string;title:string;content:string;source_id:string;source_title:string;pdf_page_start:number;pdf_page_end:number;printed_page_start:number|null;printed_page_end:number|null;review:{status:string};metadata_errors:string[]};
type Criterion={criterion_id?:string;description:string;max_score:number;source_unit_ids:string[];evidence?:Source[]};
type StudySource={source_unit_id:string;archive_source_id:string;pdf_page:number;locator_id:string;excerpt:string};
type StudyDraft={origin:string;topic:string;answer_revision:string;editorial_note?:string;key_points:{requirement:string;text:string;sources:StudySource[]}[];local_alternate?:{reference_answer:string;question:string}};
type RulePart={kind:string;options:{id:string;label:string}[];correct_option_id:string|null;accepted_orders:string[][];explanation:string};
type Edit={structured_definition?:{grading_engine?:string;parts:RulePart[]};parent_question_id?:string;self_study_draft?:StudyDraft;self_study_published?:boolean;self_study_release_revision?:string;question_id?:string;version?:number;content:string;rubric_name:string;max_score:number;is_available?:boolean;criteria:Criterion[];reference_answer?:string;course?:string;topic?:string;proposal_token?:string;interaction_type?:string;previous_revision?:string;approved_package_hash?:string};
type Row={question_id:string;content:string;is_available:boolean;version:number;topic:string;review_status:string;review_actor?:string;expert_verified:boolean};
type Catalog={items:Row[];total:number;counts:{all:number;published:number;draft:number;review:number}};
const blank=():Edit=>({content:"",rubric_name:"Tiêu chí tự luận ngắn",max_score:1,criteria:[{description:"",max_score:1,source_unit_ids:[]}]});
const signature=(q:Edit)=>JSON.stringify({study_points:q.self_study_draft?.key_points.map(p=>p.text),content:q.content,reference_answer:q.reference_answer??"",course:q.course??"",topic:q.topic??"",rubric_name:q.rubric_name,max_score:q.max_score,criteria:q.criteria.map(c=>({criterion_id:c.criterion_id,description:c.description,max_score:c.max_score,source_unit_ids:c.source_unit_ids}))});
const scopeSignature=(q:Edit)=>JSON.stringify([q.content,q.course??"",q.topic??"",q.max_score]);

export default function QuestionBankWorkspace(){
  const [aiBusy,setAiBusy]=useState(false),[aiReviewed,setAiReviewed]=useState(false);
  const [pendingSources,setPendingSources]=useState<{bundle:AuthoringBundle;basis:string;proposalToken:string}|null>(null);
  const [view,setView]=useState<"list"|"editor">("list");const [tab,setTab]=useState<"editor"|"sources">("editor");
  const [catalog,setCatalog]=useState<Catalog|null>(null);const [search,setSearch]=useState("");const [query,setQuery]=useState("");const [status,setStatus]=useState("all");const [offset,setOffset]=useState(0);
  const [format,setFormat]=useState("all"),[courseFilter,setCourseFilter]=useState("");
  const [rule,setRule]=useState<RulePart>();
  const [editing,setEditing]=useState<Edit>(blank);const [saved,setSaved]=useState(signature(blank()));const [reviewed,setReviewed]=useState(false);
  const [sourceQuery,setSourceQuery]=useState("");const [sourceSearch,setSourceSearch]=useState("");const [sourceOffset,setSourceOffset]=useState(0);const [sourceData,setSourceData]=useState<{items:Source[];total:number}|null>(null);
  const [known,setKnown]=useState<Record<string,Source>>({});const [preview,setPreview]=useState<Source|null>(null);const [activeCriterion,setActiveCriterion]=useState(0);
  const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(true);const [sourceLoading,setSourceLoading]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [fields,setFields]=useState<Record<string,string>>({});const [revision,setRevision]=useState(0);
  const editorRef=useRef<HTMLDivElement>(null);const previewRef=useRef<HTMLElement>(null);const dirty=signature(editing)!==saved;const locked=editing.interaction_type==="structured";
  const proposalToken=editing.proposal_token??pendingSources?.proposalToken;
  useEffect(()=>{if(preview){previewRef.current?.scrollIntoView({block:"center"});previewRef.current?.focus({preventScroll:true});}},[preview]);
  const active=Math.min(activeCriterion,Math.max(0,editing.criteria.length-1));
  const total=editing.criteria.reduce((sum,c)=>sum+(Number.isFinite(c.max_score)?c.max_score:0),0);
  useEffect(()=>{
    let current=true;queueMicrotask(()=>setLoading(true));
    void apiRequest<Catalog>(`/admin/question-catalog?${new URLSearchParams({q:query,status,format,course:courseFilter,limit:"15",offset:String(offset)})}`).then(d=>{if(current)setCatalog(d);}).catch(e=>{if(current)setError(errorMessage(e));}).finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[query,status,offset,revision,format,courseFilter]);
  useEffect(()=>{
    if(view!=="editor")return;let current=true;queueMicrotask(()=>setSourceLoading(true));
    void apiRequest<{items:Source[];total:number}>(`/admin/source-catalog?${new URLSearchParams({q:sourceQuery,limit:"10",offset:String(sourceOffset)})}`).then(d=>{if(current){setSourceData(d);setKnown(old=>({...old,...Object.fromEntries(d.items.map(s=>[s.source_unit_id,s]))}));}}).catch(e=>{if(current)setError(errorMessage(e));}).finally(()=>{if(current)setSourceLoading(false);});return()=>{current=false;};
  },[view,sourceQuery,sourceOffset]);
  useEffect(()=>{
    if(!dirty)return;const unload=(e:BeforeUnloadEvent)=>e.preventDefault();
    const navigate=(e:MouseEvent)=>{if((e.target as Element).closest("a")&&!window.confirm("Nội dung chưa lưu. Bạn muốn rời trang?")){e.preventDefault();e.stopPropagation();}};
    window.addEventListener("beforeunload",unload);document.addEventListener("click",navigate,true);return()=>{window.removeEventListener("beforeunload",unload);document.removeEventListener("click",navigate,true);};
  },[dirty]);
  function canDiscard(){return !dirty||window.confirm("Có thay đổi chưa lưu. Bỏ thay đổi để tiếp tục?");}
  function patch(value:Partial<Edit>){setEditing(q=>({...q,...value}));setReviewed(false);setAiReviewed(false);}
  function criterion(index:number,value:Partial<Criterion>){patch({criteria:editing.criteria.map((c,i)=>i===index?{...c,...value}:c)});}
  async function action(work:()=>Promise<void>){if(busy)return;setBusy(true);setError("");setFields({});setNotice("");try{await work();}catch(e){setError(errorMessage(e));setFields(e instanceof ApiError?e.fields:{});}finally{setBusy(false);}}
  function open(id:string){if(!canDiscard()||aiBusy)return;setPendingSources(null);setAiReviewed(false);void action(async()=>{const q=await apiRequest<Edit>(`/admin/questions/${encodeURIComponent(id)}`);setEditing(q);setRule(q.structured_definition?.grading_engine?q.structured_definition.parts[0]:undefined);setSaved(signature(q));setReviewed(false);setView("editor");setTab("editor");setPreview(null);setKnown(old=>({...old,...Object.fromEntries(q.criteria.flatMap(c=>c.evidence??[]).map(s=>[s.source_unit_id,s]))}));window.scrollTo({top:0});});}
  function create(){if(!canDiscard()||aiBusy)return;setPendingSources(null);setAiReviewed(false);setEditing(blank());setSaved(signature(blank()));setReviewed(false);setError("");setNotice("");setView("editor");setTab("editor");window.scrollTo({top:0});}
  function save(e:FormEvent){
    if(aiBusy){e.preventDefault();return;}
    if(proposalToken&&!aiReviewed){e.preventDefault();setError("Hãy đối chiếu đáp án và tiêu chí AI đề xuất với nguồn, rồi xác nhận trước khi lưu.");return;}
    if(pendingSources&&pendingSources.basis!==scopeSignature(editing)){e.preventDefault();setError("Câu hỏi hoặc phạm vi đã thay đổi. Hãy tạo lại đề xuất trước khi lưu.");return;}
    e.preventDefault();const errors:Record<string,string>={};
    if(!editing.content.trim())errors.content="Nhập nội dung câu hỏi.";
    if(!editing.rubric_name.trim())errors.rubric_name="Nhập tên bộ tiêu chí.";
    if(!Number.isFinite(editing.max_score)||editing.max_score<=0)errors.max_score="Điểm tối đa phải lớn hơn 0.";
    editing.criteria.forEach((c,i)=>{if(!c.description.trim()&&c.source_unit_ids.length)errors[`criteria.${i}.description`]="Nhập mô tả cho tiêu chí đã chọn nguồn.";if(c.description.trim()&&(!Number.isFinite(c.max_score)||c.max_score<=0))errors[`criteria.${i}.max_score`]="Điểm tiêu chí phải lớn hơn 0.";});
    const criteria=editing.criteria.filter(c=>c.description.trim());
    if(criteria.length&&Math.abs(criteria.reduce((n,c)=>n+c.max_score,0)-editing.max_score)>1e-9)errors.max_score="Tổng điểm tiêu chí cần bằng điểm tối đa.";
    if(Object.keys(errors).length){setFields(errors);setError("Kiểm tra các trường được đánh dấu trước khi lưu.");editorRef.current?.querySelector<HTMLElement>("input,textarea")?.focus();return;}
    void action(async()=>{
      let mapped=criteria;
      if(pendingSources){
        const retrieved=new Set(pendingSources.bundle.evidence.map(e=>e.source_unit_id));
        const selected=[...new Set(criteria.flatMap(c=>c.source_unit_ids).filter(id=>retrieved.has(id)))];
        if(selected.length){
          const rows=await apiRequest<(Source&{retrieval_id:string;page_start:number;page_end:number})[]>("/admin/authoring/materialize",{method:"POST",body:JSON.stringify({bundle_token:pendingSources.bundle.bundle_token,selected_ids:selected})});
          const ids=new Map(rows.map(row=>[row.retrieval_id,row.source_unit_id]));
          mapped=criteria.map(c=>({...c,source_unit_ids:c.source_unit_ids.map(id=>ids.get(id)??id)}));
        }
      }
      const body={version:editing.version,content:editing.content,reference_answer:editing.reference_answer??"",course:editing.course??"",topic:editing.topic??"",proposal_token:proposalToken,proposal_reviewed:!!proposalToken&&aiReviewed,rubric_name:editing.rubric_name,max_score:editing.max_score,criteria:mapped.map(c=>({criterion_id:c.criterion_id,description:c.description,max_score:c.max_score,source_unit_ids:c.source_unit_ids}))};
      const q=await apiRequest<Edit>(editing.question_id?`/admin/questions/${editing.question_id}`:"/admin/questions",{method:editing.question_id?"PUT":"POST",body:JSON.stringify(body)});
      setPendingSources(null);setAiReviewed(false);
      setKnown(old=>({...old,...Object.fromEntries(q.criteria.flatMap(c=>c.evidence??[]).map(s=>[s.source_unit_id,s]))}));
      setEditing(q);setSaved(signature(q));setReviewed(false);setRevision(n=>n+1);setNotice(q.previous_revision?"Đã lưu thành bản nháp phiên bản mới. Bản phát hành và lịch sử cũ được giữ nguyên.":"Đã lưu bản nháp. Lưu và phát hành là hai thao tác riêng.");
    });
  }
  function saveStudy(e:FormEvent){
    e.preventDefault();
    const draft=editing.self_study_draft;
    if(!draft)return;
    void action(async()=>{
      const q=await apiRequest<Edit>(`/admin/questions/${encodeURIComponent(editing.question_id!)}/self-study`,{
        method:"PUT",body:JSON.stringify({version:editing.version,content:editing.content,
          reference_answer:editing.reference_answer,point_texts:draft.key_points.map(p=>p.text)})
      });
      setEditing(q);setSaved(signature(q));setRevision(n=>n+1);setNotice("Đã lưu bản nháp tự học.");
    });
  }
  function publish(available=!(editing.self_study_published??editing.is_available)){
    const id=editing.question_id;if(!id)return;
    void action(async()=>{
      const q=await apiRequest<Edit>(`/admin/questions/${encodeURIComponent(id)}/availability`,{
        method:"PATCH",body:JSON.stringify({version:editing.version,is_available:available})
      });
      setEditing(q);setSaved(signature(q));setReviewed(false);setRevision(n=>n+1);
      setNotice((q.self_study_published??q.is_available)?"Đã phát hành trong ứng dụng.":"Đã ngừng phát hành cho lượt mới. Lịch sử bài làm vẫn được giữ nguyên.");
    });
  }
  async function sourcePreview(id:string){if(pendingSources?.bundle.evidence.some(e=>e.source_unit_id===id)&&known[id]){setPreview(known[id]);setTab("sources");return;}await action(async()=>{setPreview(await apiRequest<Source>(`/admin/source-units/${encodeURIComponent(id)}`));setTab("sources");});}
  function toggleSource(s:Source){const c=editing.criteria[active];if(!c)return;criterion(active,{source_unit_ids:c.source_unit_ids.includes(s.source_unit_id)?c.source_unit_ids.filter(id=>id!==s.source_unit_id):[...c.source_unit_ids,s.source_unit_id]});}
  return <main className="container admin-bank"><PageHeading title={view==="list"?"Ngân hàng câu hỏi":editing.question_id?"Biên soạn phiên bản câu hỏi":"Tạo câu hỏi mới"} description={view==="list"?"Quản lý bản nháp, nội dung cần kiểm tra và câu đã phát hành.":"Đối chiếu đáp án và từng tiêu chí với tài liệu nguồn trước khi phát hành."} action={view==="list"?<button onClick={create}><Icon name="edit"/>Tạo câu hỏi mới</button>:<button className="secondary" onClick={()=>{if(canDiscard()){setView("list");setError("");setNotice("");}}}>Về danh sách</button>}/>
    {view==="list" && <CourseAssignmentPanel/>}
    {error&&<Alert kind="error">{error}</Alert>}{notice&&<Alert kind="success">{notice}</Alert>}
    {view==="list"?<section className="admin-list"><div className="admin-counts">{catalog&&<><span><strong>{catalog.counts.all}</strong> câu trong ngân hàng</span><span><strong>{catalog.counts.published}</strong> đã phát hành</span><span><strong>{catalog.counts.draft}</strong> bản nháp</span><span><strong>{catalog.counts.review}</strong> cần kiểm tra</span></>}</div><form className="filters" onSubmit={e=>{e.preventDefault();setQuery(search);setOffset(0);}}><label htmlFor="bank-search">Tìm câu hỏi<input id="bank-search" type="search" maxLength={200} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nội dung, chủ đề hoặc mã câu"/></label><label htmlFor="bank-status">Trạng thái<select id="bank-status" value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}><option value="all">Tất cả</option><option value="published">Đã phát hành</option><option value="draft">Bản nháp</option><option value="review">Cần kiểm tra</option><option value="unassigned">Chưa phân học phần</option></select></label><label>Dạng bài<select value={format} onChange={e=>{setFormat(e.target.value);setOffset(0);}}>
      <option value="all">Tất cả dạng</option><option value="cloze_choice">Điền khuyết</option><option value="single_choice">Trắc nghiệm</option><option value="ordering">Sắp xếp</option>
    </select></label><label>Học phần bài mới<select value={courseFilter} onChange={e=>{setCourseFilter(e.target.value);setOffset(0);}}>
      <option value="">Tất cả môn</option><option value="B21CN1">Cấp cứu</option><option value="B21CN7">Chi trên</option><option value="B21CN8">Chi dưới</option><option value="B21CN10">Cột sống</option>
    </select></label><button>Tìm câu hỏi</button></form>{loading?<Loading/>:catalog?.items.length?<div className="table-wrap"><table className="responsive-table"><thead><tr><th>Nội dung</th><th>Trạng thái</th><th>Phiên bản</th><th>Thao tác</th></tr></thead><tbody>{catalog.items.map(q=><tr key={q.question_id}><td><div className="table-title">{questionTitle(q.content)}</div><p>{q.topic||"Chưa gắn chủ đề"}</p><p>{q.expert_verified?"Có thông tin xác nhận chuyên gia":q.review_actor?`Đối chiếu nguồn: ${q.review_actor}`:q.review_status==="faculty_confirmed"?"Đã ghi nhận xác nhận nội dung":"Chờ duyệt"}</p></td><td><Badge tone={q.is_available?"success":"warning"}>{q.is_available?"Đã phát hành":"Bản nháp"}</Badge></td><td data-label="Phiên bản">{q.version}</td><td><div className="row-actions"><button className="secondary" disabled={busy} onClick={()=>open(q.question_id)}>Mở biên soạn</button></div></td></tr>)}</tbody></table></div>:<EmptyState icon="search" title="Không có câu phù hợp" description="Thử đổi từ khóa hoặc chọn tất cả trạng thái."/>}{catalog&&<Pagination total={catalog.total} offset={offset} limit={15} onPage={setOffset} busy={loading}/>}</section>:editing.self_study_draft?<section className="editor-panel">
      <h2>Đáp án tự học</h2>
      <p>{editing.self_study_draft.origin==="book"?"Câu lượng giá từ sách":"Câu phái sinh KG"} · {editing.self_study_draft.topic}</p>
      {editing.self_study_draft.editorial_note&&<Alert>{editing.self_study_draft.editorial_note}</Alert>}
      {editing.self_study_draft.local_alternate&&<details>
        <summary>So sánh với bản local trước khi nhập</summary>
        <p>{editing.self_study_draft.local_alternate.question}</p>
        <p className="prose">{editing.self_study_draft.local_alternate.reference_answer}</p>
      </details>}
      <form onSubmit={saveStudy} aria-busy={busy}>
        <fieldset disabled={busy}>
          <legend>Nội dung bản nháp</legend>
          <label>Đề bài<textarea required maxLength={4000} value={editing.content}
            onChange={e=>patch({content:e.target.value})}/></label>
          <label>Đáp án tham khảo<textarea required maxLength={12000} rows={7}
            value={editing.reference_answer??""} onChange={e=>patch({reference_answer:e.target.value})}/></label>
          {editing.self_study_draft.key_points.map((point,index)=><div className="reader-section" key={index}>
            <label>{point.requirement}<textarea required rows={3} value={point.text} onChange={e=>{
              const draft=editing.self_study_draft!;
              patch({self_study_draft:{...draft,key_points:draft.key_points.map((p,i)=>i===index?{...p,text:e.target.value}:p)}});
            }}/></label>
            {point.sources.map(source=><details key={source.locator_id}>
              <summary>{source.archive_source_id==="SRC_ORTHO_TEXTBOOK_001"?"Bệnh học ngoại khoa – Chấn thương chỉnh hình (2021)":"Cấp cứu ngoại khoa – Chấn thương (2006)"} · PDF {source.pdf_page}</summary>
              <blockquote>{source.excerpt}</blockquote>
            </details>)}
          </div>)}
        </fieldset>
        <div className="actions"><button disabled={busy||!dirty}>Lưu bản nháp</button></div>
      </form>
      <div className="actions">
        {(!editing.self_study_published || editing.self_study_release_revision!==editing.self_study_draft.answer_revision)&&
          <button className="secondary" disabled={busy||dirty} onClick={()=>publish(true)}>Duyệt và phát hành tự học</button>}
        {editing.self_study_published&&<button className="secondary" disabled={busy||dirty}
          onClick={()=>publish(false)}>Ngừng phát hành tự học</button>}
      </div>
      <p className="muted">Tự học không tính điểm · Chưa xác nhận chuyên gia y khoa duyệt</p>
    </section>:<>
      <div className="metadata-row"><Badge tone={editing.is_available?"success":"warning"}>{editing.is_available?"Đã phát hành":"Bản nháp"}</Badge>{editing.question_id&&<span>Phiên bản {editing.version}</span>}<span>Chưa xác nhận chuyên gia y khoa duyệt</span>{dirty&&<Badge tone="warning">Có thay đổi chưa lưu</Badge>}</div>
      {editing.is_available&&!locked&&<Alert>Lưu thay đổi sẽ tạo bản nháp phiên bản mới. Bản đã phát hành và kết quả cũ được giữ nguyên.</Alert>}{locked&&!rule&&<Alert>Bài có lựa chọn là phiên bản cố định, chỉ xem tại đây.</Alert>}
      {locked&&rule&&<section className="editor-panel">
        <h2>Đáp án và lựa chọn</h2>
        {editing.parent_question_id&&<p>Câu gốc {editing.parent_question_id}</p>}
        <fieldset disabled={busy||editing.is_available||!!editing.approved_package_hash}>
          <legend>{rule.kind==="ordering"?"Thẻ sắp xếp":"Lựa chọn"}</legend>
          {rule.options.map((o,i)=><label key={o.id}>Mục {i+1}<input value={o.label} onChange={e=>setRule({...rule,options:rule.options.map(x=>x.id===o.id?{...x,label:e.target.value}:x)})}/></label>)}
          {rule.kind==="ordering"?(rule.accepted_orders[0]||[]).map((id,i)=><label key={i}>Vị trí đúng {i+1}
            <select value={id} onChange={e=>{const order=rule.accepted_orders[0].slice();const other=order.indexOf(e.target.value);order[other]=id;order[i]=e.target.value;setRule({...rule,accepted_orders:[order]});}}>
              {rule.options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
            </select></label>):<label>Đáp án đúng<select value={rule.correct_option_id||""} onChange={e=>setRule({...rule,correct_option_id:e.target.value})}>{rule.options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>}
          <label>Giải thích<textarea value={rule.explanation} onChange={e=>setRule({...rule,explanation:e.target.value})}/></label>
          <button type="button" onClick={()=>void action(async()=>{
            const {options,correct_option_id,accepted_orders,explanation}=rule;
            const q=await apiRequest<Edit>(`/admin/questions/${encodeURIComponent(editing.question_id!)}/structured`,{method:"PUT",body:JSON.stringify({version:editing.version,options,correct_option_id,accepted_orders,explanation})});
            setEditing(q);setSaved(signature(q));setRule(q.structured_definition?.parts[0]);setNotice("Đã lưu đáp án bản nháp.");setReviewed(false);
          })}>Lưu lựa chọn và đáp án</button>
        </fieldset>
      </section>}
      <div className="content-tabs editor-tabs" role="tablist" onKeyDown={e=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();const next=e.key==="Home"?"editor":e.key==="End"?"sources":tab==="editor"?"sources":"editor";setTab(next);document.getElementById("tab-"+next)?.focus();}} aria-label="Không gian biên soạn"><button role="tab" aria-selected={tab==="editor"} id="tab-editor" tabIndex={tab==="editor"?0:-1} aria-controls="question-editor" onClick={()=>setTab("editor")}>Đề & tiêu chí</button><button role="tab" aria-selected={tab==="sources"} id="tab-sources" tabIndex={tab==="sources"?0:-1} aria-controls="question-sources" onClick={()=>setTab("sources")}>Tài liệu nguồn</button></div>
      <div className="editor-layout"><div ref={editorRef} className="editor-panel" id="question-editor" role="tabpanel" aria-labelledby="tab-editor" data-mobile-hidden={tab!=="editor"}><h2>Đề, đáp án và tiêu chí</h2><form onSubmit={save} noValidate aria-busy={busy}><fieldset disabled={locked||busy||aiBusy}><legend>Phạm vi câu hỏi</legend><CourseAutocomplete id="bank-course" value={editing.course??""} disabled={locked||busy||aiBusy} onChange={course=>patch({course,proposal_token:undefined})}/><label htmlFor="bank-topic">Chủ đề<input id="bank-topic" maxLength={255} value={editing.topic??""} onChange={e=>patch({topic:e.target.value,proposal_token:undefined})}/></label><p className="helper">Nhãn tổ chức nội dung, không tự giới hạn nguồn theo học phần chưa có đề cương xác nhận.</p><label htmlFor="bank-content">Nội dung câu hỏi</label><textarea id="bank-content" maxLength={4000} value={editing.content} onChange={e=>patch({content:e.target.value,proposal_token:undefined})} aria-invalid={!!fields.content} aria-describedby="bank-content-error"/><span className="error" id="bank-content-error">{fields.content}</span>{!locked&&<AuthoringPanel question={editing.content} course={editing.course??""} topic={editing.topic??""} maxScore={editing.max_score} hasDraft={!!editing.reference_answer?.trim()||editing.criteria.some(c=>!!c.description.trim())} onBusy={setAiBusy} onApply={(proposal,bundle)=>{setPendingSources({bundle,basis:scopeSignature(editing),proposalToken:proposal.proposal_token});setKnown(old=>({...old,...Object.fromEntries(bundle.evidence.map(e=>[e.source_unit_id,{source_unit_id:e.source_unit_id,source_id:e.source_id,title:e.title,content:e.content,source_title:bundle.provenance.find(p=>p.source_unit_id===e.source_unit_id)?.book_title??e.title,pdf_page_start:e.page_start,pdf_page_end:e.page_end,printed_page_start:null,printed_page_end:null,review:{status:"unverified"},metadata_errors:[]}]))}));patch({reference_answer:proposal.reference_answer,criteria:proposal.criteria,proposal_token:proposal.proposal_token});}}/>}<label htmlFor="bank-reference">Đáp án tham khảo</label><textarea id="bank-reference" maxLength={12000} value={editing.reference_answer??""} onChange={e=>patch({reference_answer:e.target.value})}/><div className="filter-row"><label htmlFor="bank-rubric">Tên bộ tiêu chí<input id="bank-rubric" value={editing.rubric_name} onChange={e=>patch({rubric_name:e.target.value})} aria-invalid={!!fields.rubric_name}/></label><label htmlFor="bank-max">Điểm tối đa<input id="bank-max" type="number" min="0.01" step="any" value={Number.isFinite(editing.max_score)?editing.max_score:""} onChange={e=>patch({max_score:e.target.valueAsNumber,proposal_token:undefined})} aria-invalid={!!fields.max_score} aria-describedby="bank-max-error"/></label></div><span id="bank-max-error" className="error">{fields.max_score}</span></fieldset>
        <h3>Tiêu chí chấm · Tổng {total} / {Number.isFinite(editing.max_score)?editing.max_score:0} điểm</h3>{editing.criteria.map((c,i)=><fieldset className="criterion-editor" key={c.criterion_id??i} disabled={locked||busy||aiBusy}><legend>Tiêu chí {i+1}</legend><label htmlFor={`criterion-${i}`}>Nội dung cần đạt</label><textarea id={`criterion-${i}`} value={c.description} maxLength={4000} onFocus={()=>setActiveCriterion(i)} onChange={e=>criterion(i,{description:e.target.value})} aria-invalid={!!fields[`criteria.${i}.description`]} aria-describedby={`criterion-error-${i}`}/><span className="error" id={`criterion-error-${i}`}>{fields[`criteria.${i}.description`]}</span><label htmlFor={`criterion-score-${i}`}>Điểm tiêu chí {i+1}<input id={`criterion-score-${i}`} type="number" min="0.01" step="any" value={Number.isFinite(c.max_score)?c.max_score:""} onFocus={()=>setActiveCriterion(i)} onChange={e=>criterion(i,{max_score:e.target.valueAsNumber})} aria-invalid={!!fields[`criteria.${i}.max_score`]}/></label><span className="error">{fields[`criteria.${i}.max_score`]}</span><p className="source-count">{c.source_unit_ids.length} đoạn nguồn hỗ trợ</p>{c.source_unit_ids.map(id=><div className="evidence-option" key={id}><strong>{known[id]?.source_title??"Đoạn nguồn đã gắn"}</strong><p>PDF {known[id]?.pdf_page_start??"—"}–{known[id]?.pdf_page_end??"—"}</p><div className="source-option-actions"><button type="button" className="text-button" onClick={()=>void sourcePreview(id)}>Đọc toàn bộ đoạn nguồn</button><button type="button" className="text-button" onClick={()=>criterion(i,{source_unit_ids:c.source_unit_ids.filter(x=>x!==id)})}>Bỏ nguồn</button></div></div>)}<div className="source-option-actions"><button type="button" className="secondary" onClick={()=>{setActiveCriterion(i);setTab("sources");}}>Chọn nguồn cho tiêu chí {i+1}</button><button type="button" className="text-button" disabled={editing.criteria.length<=1} onClick={()=>patch({criteria:editing.criteria.filter((_,n)=>n!==i)})}>Xóa tiêu chí {i+1}</button></div></fieldset>)}
        {!locked&&<button type="button" className="secondary" disabled={editing.criteria.length>=100||busy} onClick={()=>patch({criteria:[...editing.criteria,{description:"",max_score:1,source_unit_ids:[]}]})}>Thêm tiêu chí</button>}
        {!!proposalToken&&<label className="source-choice ai-review-confirm"><input type="checkbox" checked={aiReviewed} disabled={busy||aiBusy} onChange={e=>setAiReviewed(e.target.checked)}/>Tôi đã đối chiếu đáp án, tiêu chí AI đề xuất với nguồn và chấp nhận nội dung sau chỉnh sửa.</label>}
        {!locked&&<div className="editor-toolbar"><button disabled={busy||aiBusy||!!proposalToken&&!aiReviewed}><Icon name="save"/>{proposalToken?"Duyệt và lưu nháp":"Lưu bản nháp"}</button><span className="muted">{dirty?"Thay đổi chưa lưu":"Không có thay đổi chưa lưu"}</span></div>}
      </form>{editing.question_id&&<div className="editor-toolbar">{!editing.is_available&&<label className="source-choice"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={dirty||busy}/>Đã kiểm tra đề, đáp án, tiêu chí và nguồn cho bản phát hành này.</label>}<button className="secondary" disabled={busy||dirty||(!editing.is_available&&!reviewed)} onClick={()=>publish()}>{editing.is_available?"Ngừng phát hành":"Phát hành câu hỏi"}</button><p className="helper">Phát hành trong ứng dụng không phải xác nhận chuyên gia y khoa duyệt.</p></div>}
      {editing.question_id&&<details><summary>Định danh và phiên bản trong hệ thống</summary><p>Mã câu: {editing.question_id}</p>{editing.previous_revision&&<p>Phiên bản trước: {editing.previous_revision}</p>}{editing.approved_package_hash&&<p className="hash">Hash gói chấm: {editing.approved_package_hash}</p>}</details>}</div>
      <aside className="editor-panel source-panel" id="question-sources" role="tabpanel" aria-labelledby="tab-sources" data-mobile-hidden={tab!=="sources"}><h2>Tài liệu đối chiếu</h2><p className="helper">Đọc đoạn trích rồi gắn vào đúng tiêu chí. Nội dung nguồn không được sửa tại đây.</p><label htmlFor="source-target">Gắn nguồn cho<select id="source-target" value={active} onChange={e=>setActiveCriterion(Number(e.target.value))}>{editing.criteria.map((_,i)=><option value={i} key={i}>Tiêu chí {i+1}</option>)}</select></label><form onSubmit={e=>{e.preventDefault();setSourceQuery(sourceSearch);setSourceOffset(0);}} className="actions"><label htmlFor="bank-source-search">Tìm đoạn nguồn<input id="bank-source-search" maxLength={200} value={sourceSearch} onChange={e=>setSourceSearch(e.target.value)} placeholder="Tên sách hoặc nội dung"/></label><button className="secondary">Tìm nguồn</button></form>{sourceLoading?<Loading label="Đang tìm đoạn nguồn…"/>:sourceData?.items.length?sourceData.items.map(s=><div className="evidence-option" key={s.source_unit_id}><label className="source-choice"><input type="checkbox" checked={!!editing.criteria[active]?.source_unit_ids.includes(s.source_unit_id)} disabled={locked||busy||!!s.metadata_errors.length} onChange={()=>toggleSource(s)}/><span><strong>{s.source_title}</strong><span className="source-count"> · PDF {s.pdf_page_start}–{s.pdf_page_end}</span></span></label><p>{s.content}</p><button type="button" className="text-button" onClick={()=>void sourcePreview(s.source_unit_id)}>Đọc toàn bộ đoạn trích</button>{!!s.metadata_errors.length&&<p className="error">Nguồn chưa đủ thông tin để phát hành.</p>}</div>):<EmptyState icon="source" title="Chưa có nguồn phù hợp" description="Thử từ khóa khác. Bạn có thể lưu nháp và bổ sung nguồn sau."/>}{sourceData&&<Pagination total={sourceData.total} offset={sourceOffset} limit={10} onPage={setSourceOffset} busy={sourceLoading} label="Phân trang đoạn nguồn"/>}
      {preview&&<section ref={previewRef} tabIndex={-1} aria-label="Toàn bộ đoạn nguồn"><h3>{preview.source_title}</h3><p>PDF {preview.pdf_page_start}–{preview.pdf_page_end}</p><blockquote>{preview.content}</blockquote></section>}

      </aside></div>
    </>}
  </main>;
}
