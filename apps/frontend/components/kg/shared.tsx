"use client";
import {useState} from "react";
import {apiRequest, ApiError, errorMessage, getToken} from "@/lib/api";
import styles from "./workspace.module.css";

export type Ref = {source_id:string; locator_id:string; pdf_pages:number[]; printed_pages?:string[]; title?:string; year?:number|string; edition?:string; excerpt:string};
export type Node = {id:string; type:string; name:string; kind?:string|null; aliases:string[]; revision:string; content:{text:string; sources:Ref[]}[]; sources:Ref[]};
export type Edge = {id:string|null; source:string; target:string; type:string; condition:string|null; revision:string; sources:Ref[]};
export type Schema = {types:string[]; relations:Record<string,string[][]>; extraction:string; max_pages:number; max_chunks:number};
export type Change = {action:string;target:string;related:string;source_node?:string;kind:string;name:string;aliases:string[];unit:string;excerpt:string;condition:string;revision:string;impact:string;block_index?:number;remove_block?:boolean;remove_source?:number;content_text?:string;skill_kind?:""|"practical"|"cognitive"};
export type Audit = {id:string;state:string;updated_at:string;data:{plans:{id:string;before:unknown;after:unknown}[]}};
export const emptyChange:Change={action:"create",target:"",related:"",kind:"",name:"",aliases:[],unit:"",excerpt:"",condition:"",revision:"",impact:""};
export function kg<T>(path:string, data?:unknown) {
  return apiRequest<T>("/admin/kg"+path, data===undefined ? {} : {
    method:"POST",body:data instanceof FormData ? data : JSON.stringify(data),
  });
}
export function kgError(error:unknown) {
  const messages:Record<string,string>={
    KG_SKILL_KIND_REQUIRED:"Chọn loại nhận thức hoặc thực hành cho kỹ năng.",
    KG_NODE_TYPE_RELATION_CONFLICT:"Đổi loại sẽ làm ít nhất một quan hệ sai taxonomy. Kiểm tra các cạnh đi vào và đi ra.",
    KG_NODE_TYPE_CHANGE_RESTRICTED:"Không thể đổi loại này qua form chỉnh sửa.",
    KG_NODE_TYPE_IMPACT_TOO_LARGE:"Node có quá nhiều cạnh để kiểm tra đổi loại trong một lần.",
    KG_CONTENT_BLOCK_REQUIRED:"Node cần giữ ít nhất một khối nội dung có nguồn.",
    KG_ELEMENT_IN_USE:"Có câu hỏi đang phát hành tham chiếu phần tử này. Hãy xử lý liên kết trước khi xóa.",
    KG_NODE_HAS_RELATIONS:"Hãy xử lý các quan hệ đang tham chiếu node trước khi xóa.",
    KG_UNAVAILABLE:"Không kết nối được Neo4j.",
    KG_REVISION_CONFLICT:"Dữ liệu đã đổi. Tải lại node hoặc cạnh trước khi lưu.",
    KG_SOURCE_EXCERPT_MISMATCH:"Đoạn trích phải có nguyên văn trong đơn vị nguồn đã chọn.",
    KG_BLOCK_SOURCE_CHANGED:"Chỉ sửa trực tiếp block có một nguồn và cùng đơn vị nguồn. Dùng thêm đoạn để lưu nguồn khác.",
    KG_APPLY_RECONCILIATION_REQUIRED:"Có thay đổi đang chờ đối soát. Mở Audit và khôi phục để tiếp tục áp dụng.",
    KG_EXTRACTOR_NOT_CONFIGURED:"Chưa cấu hình bộ phân tích tài liệu.",
    KG_RELATION_DIRECTION_INVALID:"Loại hoặc hướng giữa hai node không hợp lệ.",
    KG_RELATION_CYCLE:"Quan hệ này sẽ tạo chu trình.",
    KG_RELATION_DUPLICATE:"Đã có cạnh cùng điều kiện và nguồn.",
    KG_DELETE_IMPACT_CHANGED:"Phạm vi ảnh hưởng đã thay đổi. Hãy xem trước lại.",
    KG_CHANGESET_DUPLICATE_TARGET:"Bộ thay đổi có nhiều thao tác trên cùng một phần tử. Áp dụng từng lượt.",
    KG_SCOPE_INVALID:"Phạm vi trang không hợp lệ.",
    KG_CHUNK_LIMIT:"Phạm vi có quá nhiều đoạn. Hãy chọn ít trang hơn.",
    KG_FILE_UNREADABLE:"Không đọc được file hoặc phạm vi trang.",
  };
  return error instanceof ApiError ? messages[error.code] || error.message : errorMessage(error);
}
export async function openSource(ref:Ref) {
  const tab=window.open("about:blank","_blank");
  if(tab) tab.opener=null;
  try {
    const response=await fetch(process.env.NEXT_PUBLIC_API_BASE_URL+"/admin/kg/source/"+encodeURIComponent(ref.source_id),{
      headers:{Authorization:"Bearer "+getToken()},
    });
    if(!response.ok) throw new ApiError("Không mở được file nguồn.",response.status);
    const url=URL.createObjectURL(await response.blob());
    if(tab) tab.location.href=url+(ref.pdf_pages.length?"#page="+ref.pdf_pages[0]:"");
    else { const link=document.createElement("a"); link.href=url; link.download=ref.source_id; link.click(); }
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch(error) {tab?.close(); throw error;}
}
export function Sources({items}:{items:Ref[]}) {
  const [error,setError]=useState("");
  return <ul className={styles.sources}>{items.map((ref,i)=><li key={ref.locator_id+i}>
    <button type="button" className={styles.link} onClick={()=>{setError("");void openSource(ref).catch(e=>setError(kgError(e)));}}>
      {[ref.title||ref.source_id,ref.year,ref.edition].filter(Boolean).join(" · ")} {ref.pdf_pages.length ? " · "+(ref.source_id.startsWith("SRC_KG_")?"Vị trí ":"PDF ")+ref.pdf_pages.join(", ") : ""}
    </button>
    {!!ref.printed_pages?.length&&<span> · Trang in {ref.printed_pages.join(", ")}</span>}
    <details><summary>Đoạn trích · {ref.locator_id}</summary><blockquote>{ref.excerpt}</blockquote></details>
  </li>)}{error&&<li role="alert">{error}</li>}</ul>;
}
export function SourceField({value,onChange}:{value:Change;onChange:(next:Change)=>void}) {
  const [q,setQ]=useState("");
  const [found,setFound]=useState<{id:string;title:string;content:string;page:number}[]>([]);
  const [error,setError]=useState("");
  return <fieldset className={styles.fieldset}><legend>Căn cứ nguồn</legend>
    <div className={styles.controls}>
      <label>Tìm đơn vị nguồn<input value={q} onChange={e=>setQ(e.target.value)}/></label>
      <button type="button" onClick={()=>{setError("");void kg<{units:typeof found}>("/source-units?q="+encodeURIComponent(q)).then(r=>setFound(r.units)).catch(e=>setError(kgError(e)));}}>Tìm nguồn</button>
    </div>
    {found.length>0&&<select aria-label="Chọn đơn vị nguồn" value={found.some(u=>u.id===value.unit)?value.unit:""} onChange={e=>{const u=found.find(x=>x.id===e.target.value);if(u)onChange({...value,unit:u.id,excerpt:u.content.slice(0,5000)});}}>
      <option value="">Chọn một đoạn</option>{found.map(u=><option value={u.id} key={u.id}>{u.title} · {u.page} · {u.id}</option>)}
    </select>}
    <label>ID đơn vị nguồn<input value={value.unit} onChange={e=>onChange({...value,unit:e.target.value})}/></label>
    <label>Đoạn trích nguyên văn<textarea rows={4} maxLength={5000} value={value.excerpt} onChange={e=>onChange({...value,excerpt:e.target.value})}/></label>
    {error&&<p role="alert">{error}</p>}
  </fieldset>;
}
