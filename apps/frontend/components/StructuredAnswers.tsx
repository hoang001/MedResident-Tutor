import {useRef} from "react";
import {StructuredExercise} from "@/lib/practice-types";

export function StructuredAnswers({exercise, answers, disabled, change}: {
  exercise: StructuredExercise; answers: Record<string, string | string[] | null>; disabled: boolean;
  change: (answers: Record<string, string | string[] | null>) => void;
}) {
  const drag=useRef<number|null>(null);
  function move(id:string,order:string[],from:number,to:number){
    if(disabled||from===to||from<0||to<0||from>=order.length||to>=order.length)return;
    const next=order.slice();
    const [card]=next.splice(from,1);next.splice(to,0,card);
    change({...answers,[id]:next});
  }
  return <section aria-label="Trả lời bài có cấu trúc">
    {exercise.answer_required?<p className="notice">Đúng toàn bộ được 1 điểm. Sai 0 điểm. Không trừ điểm.</p>:
      <p className="notice">Tối đa {exercise.max_score} điểm. Mỗi phần được chấm độc lập. Bỏ trống được 0 điểm.</p>}
    {exercise.parts.map(p => {
    if(p.kind==="ordering"){
      const order=Array.isArray(answers[p.id])?answers[p.id] as string[]:p.options.map(o=>o.id);
      return <fieldset key={p.id} disabled={disabled} className="structured-part">
        <legend>Sắp xếp các thẻ</legend><p>Kéo thả hoặc dùng nút Lên, Xuống.</p>
        <ol>{order.map((id,i)=><li key={id} draggable={!disabled}
          onDragStart={e=>{drag.current=i;e.dataTransfer.setData("text/plain",id);}} onDragOver={e=>e.preventDefault()}
          onDrop={e=>{e.preventDefault();if(drag.current!==null)move(p.id,order,drag.current,i);drag.current=null;}}>
          <span>{p.options.find(o=>o.id===id)?.label}</span>
          <div className="actions">
            <button type="button" className="secondary" disabled={i===0} onClick={()=>move(p.id,order,i,i-1)} aria-label={`Lên thẻ ${i+1}`}>Lên</button>
            <button type="button" className="secondary" disabled={i===order.length-1} onClick={()=>move(p.id,order,i,i+1)} aria-label={`Xuống thẻ ${i+1}`}>Xuống</button>
          </div></li>)}</ol></fieldset>;
    }
    return p.kind === "short_explanation" ? <div key={p.id}>
      <label htmlFor={`structured-${p.id}`}>{p.label}</label>
      <textarea id={`structured-${p.id}`} maxLength={p.max_length} value={typeof answers[p.id]==="string"?answers[p.id] as string:""} disabled={disabled} onChange={e => change({...answers, [p.id]: e.target.value})}/>
      <p className="muted">{(answers[p.id] ?? "").length}/{p.max_length} ký tự · chỉ lưu để xem lại.</p>
    </div> : <fieldset key={p.id} disabled={disabled} className="structured-part">
      <legend>{p.label} · {p.max_score} điểm</legend>
      {p.kind === "grid_location" && <p>Chỉ dùng ảnh số 1. Hàng từ trên xuống, cột từ trái sang; bắt đầu từ 1. Phần vị trí vẫn được chấm độc lập với phần nhận diện gãy.</p>}
      <div className={p.kind === "grid_location" ? "structured-grid" : "structured-choices"}>
        {p.options.map(option => <label className="structured-option" key={option.id}>
          <input type="radio" name={p.id} value={option.id} checked={answers[p.id] === option.id} onChange={() => change({...answers, [p.id]: option.id})}/>
          <span>{option.label}</span>
        </label>)}
      </div>
      {!exercise.answer_required&&<button type="button" className="secondary" disabled={disabled || !answers[p.id]} onClick={() => change({...answers, [p.id]: null})}>Bỏ lựa chọn phần này</button>}
    </fieldset>})}
  </section>;
}
