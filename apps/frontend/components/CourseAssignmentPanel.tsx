"use client";

import {FormEvent, useEffect, useState} from "react";
import {apiRequest, errorMessage} from "@/lib/api";
import {Alert, Pagination} from "@/components/ui";

type Course = {code: string; name: string; enabled: boolean; practice_available: number; study_available: number; drafts: number};
type Decision = {id: string; title: string; primary: string | null; related: string[]; proposed: string[]; topic: string | null;
  reason: string; status: string; review_level: string; source_chapters: {source_id: string; chapter: number; title: string}[]};
type Results = {total: number; courses: Course[]; items: Decision[]};
const labels: Record<string, string> = {pending:"Cần rà", assigned:"Đã phân môn", multiple:"Nhiều học phần", outside:"Ngoài phạm vi"};

export default function CourseAssignmentPanel() {
  const [open, setOpen] = useState(false);
  const [course, setCourse] = useState("");
  const [status, setStatus] = useState("pending");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Results>();
  const [editing, setEditing] = useState<Decision>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const filters = new URLSearchParams({course, status, q: query, offset: String(offset)});
    void apiRequest<Results>(`/admin/course-assignments?${filters}`).then(result => {
      if (active) setData(result);
    }).catch(e => {if (active) setError(errorMessage(e));});
    return () => {active = false;};
  }, [open, course, status, query, offset, reload]);
  async function save(action: "confirm" | "reject") {
    if (!editing) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/admin/course-assignments/${encodeURIComponent(editing.id)}`, {
        method:"PUT",body:JSON.stringify({action,primary:editing.primary,related:editing.related,topic:editing.topic,reason:editing.reason}),
      });
      setNotice(action === "confirm" ? "Đã lưu phân loại học phần." : "Đã bác đề xuất phân loại.");
      setEditing(undefined);
      setReload(n => n + 1);
    } catch (e) {setError(errorMessage(e));}
    finally {setSaving(false);}
  }
  function search(event: FormEvent) {event.preventDefault();setQuery(text);setOffset(0);}
  return <details className="card wide" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Phân loại theo học phần</summary>
    {error && <Alert kind="error">{error}</Alert>}
    {notice && <p role="status">{notice}</p>}
    {open && !data && !error && <p role="status">Đang tải phân loại…</p>}
    {open && data && <>
      <details><summary>Phạm vi và số bài theo học phần</summary>
        <ul className="data-list">{data.courses.map(c => <li key={c.code}>{c.code} · {c.name} · {c.enabled ? "Đang mở" : "Đang ẩn"} · {c.practice_available} bài luyện · {c.study_available} câu tự ôn · {c.drafts} nháp</li>)}</ul>
      </details>
      <form className="filters" onSubmit={search}>
        <label>Học phần<select value={course} onChange={e=>{setCourse(e.target.value);setOffset(0);}}>
          <option value="">Tất cả</option>{data.courses.map(c=><option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
        </select></label>
        <label>Trạng thái<select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}>
          <option value="">Tất cả</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Tìm câu hoặc ID<input type="search" value={text} onChange={e=>setText(e.target.value)}/></label>
        <button>Tìm</button>
      </form>
      <p role="status">{data.total} câu</p>
      {editing && <section className="card wide" aria-label="Sửa phân môn">
        <h3>{editing.title}</h3>
        <p>{editing.proposed.length ? `Đề xuất ${editing.proposed.join(", ")}.` : ""} {editing.reason}</p>
        {editing.source_chapters.map(r=><p key={`${r.source_id}:${r.chapter}`} className="helper">{r.source_id} · Bài {r.chapter} · {r.title}</p>)}
        <label>Học phần chính<select value={editing.primary ?? ""} onChange={e=>setEditing({...editing,primary:e.target.value||null})}>
          <option value="">Chọn học phần</option>{data.courses.map(c=><option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
        </select></label>
        <fieldset><legend>Học phần liên quan</legend>{data.courses.filter(c=>c.enabled||c.code==="B21CN9").filter(c=>c.code!==editing.primary).map(c=><label key={c.code}>
          <input type="checkbox" checked={editing.related.includes(c.code)} onChange={e=>setEditing({...editing,related:e.target.checked?[...editing.related,c.code]:editing.related.filter(x=>x!==c.code)})}/> {c.code} · {c.name}
        </label>)}</fieldset>
        <label>Chủ đề<input maxLength={255} value={editing.topic ?? ""} onChange={e=>setEditing({...editing,topic:e.target.value})}/></label>
        <label>Lý do<textarea maxLength={1000} value={editing.reason} onChange={e=>setEditing({...editing,reason:e.target.value})}/></label>
        <div className="actions"><button disabled={saving || !editing.primary || !editing.reason.trim()} onClick={()=>void save("confirm")}>Xác nhận phân môn</button>
          <button className="secondary" disabled={saving || !editing.reason.trim()} onClick={()=>void save("reject")}>Bác đề xuất</button>
          <button className="text-button" disabled={saving} onClick={()=>setEditing(undefined)}>Hủy</button></div>
      </section>}
      <ul className="data-list">{data.items.map(r=><li key={r.id}>
        <div><strong>{r.title}</strong><p>{labels[r.status]} · {[r.primary,...r.related].filter(Boolean).join(", ") || "Chưa gán"} · {r.review_level==="admin_confirmed"?"Quản trị đã xác nhận":r.review_level==="admin_rejected"?"Quản trị đã bác":"Đề xuất biên tập"}</p></div>
        <button className="secondary" onClick={()=>{setNotice("");setEditing(r);}}>Sửa phân môn</button>
      </li>)}</ul>
      {data.total>25 && <Pagination total={data.total} offset={offset} limit={25} onPage={setOffset}/>}
    </>}
  </details>;
}
