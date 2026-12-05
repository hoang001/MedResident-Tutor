import {Attempt} from "@/lib/practice-types";
import {PracticeImages} from "@/components/PracticeImages";
import {StructuredResult} from "@/components/StructuredResult";
import {Badge} from "@/components/ui";
import {evidenceTitle,executionLabel,formatDate,statusLabel,statusTone} from "@/lib/practice-display";
function Points({title, points}: {title: string; points: string[]}) {
  return <section><h4>{title}</h4>{points.length ? <ul>{points.map((x,i) => <li key={i}>{x}</li>)}</ul> : <p>Không có mục được ghi nhận.</p>}</section>;
}
export function PracticeResult({attempt: a, busy, retry}: {attempt: Attempt; busy: boolean; retry: () => void}) {
  if (a.execution_mode === "structured" && a.structured_result) return <StructuredResult attempt={a}/>;
  const med = a.medical_evaluation;
  const teaching = a.teaching_feedback;
  const reference = a.reference_feedback;
  const referenceMode = a.feedback_mode === "reference";
  const evidence = referenceMode ? a.evidence : a.evidence.filter(e => med?.evidence_refs.includes(e.source_unit_id));
  const attainment = {met: "Đạt", partial: "Đạt một phần", not_met: "Chưa đạt"};
  const reviewActor = a.provenance.find(p => p.source_unit_metadata?.source_review?.actor)?.source_unit_metadata?.source_review?.actor;
  const running = ["pending", "medical_running", "teaching_running"].includes(a.status);
  const medicalState = med ? "Đã lưu" : a.status === "medical_failed" ? "Lỗi" : a.status === "medical_running" ? "Đang xử lý" : "Chờ xử lý";
  const teachingState = teaching ? "Đã lưu" : a.status === "teaching_failed" ? "Lỗi" : a.status === "teaching_running" ? "Đang xử lý" : "Chờ Medical";
  return <article className="result-view" aria-live="polite" data-testid="practice-result">
    <div className="result-summary"><div><h2>Kết quả bài làm</h2><div className="metadata-row"><Badge tone={statusTone(a.status)}>{statusLabel(a.status)}</Badge><span>{executionLabel(a)}</span>{a.created_at&&<time>{formatDate(a.created_at)}</time>}{a.question_version&&<span>Phiên bản {a.question_version}</span>}</div></div>{med&&<div className="result-score">{med.total_score}<small> / {med.max_score} điểm{a.execution_mode==="mock"?" mô phỏng":""}</small></div>}</div>
    {a.execution_mode === "mock" && <p className="notice"><strong>Điểm và nhận xét đánh giá được mô phỏng cho kiểm thử.</strong></p>}
    <details className="source-details"><summary>Đề và câu trả lời đã nộp</summary><p className="prose">{a.question}</p><p className="prose"><strong>Câu trả lời đã nộp:</strong><br/>{a.student_answer}</p></details>
    <p className="helper" data-testid="stage-status">Đánh giá nội dung: {medicalState}{!referenceMode && <> · Phản hồi hướng dẫn: {teachingState.replace("Medical","đánh giá")}</>}</p>
    {med && <section className="result-section"><h3>Điểm theo tiêu chí</h3>
      <ul className="criterion-list">{med.rubric_scores.map(c => {
        const criterion = reference?.criteria.find(item => item.criterion_id === c.criterion_id);
        return <li key={c.criterion_id}>
          <div><strong>{criterion?.description ?? c.criterion}</strong>
            {criterion && <p><Badge tone={criterion.attainment === "met" ? "success" : criterion.attainment === "partial" ? "warning" : "neutral"}>{attainment[criterion.attainment]}</Badge></p>}
            {c.reason && <p>{a.execution_mode === "mock" ? "Nhận xét mô phỏng" : "Nhận xét AI"} · {c.reason}</p>}
            {criterion?.source_unit_ids.map(id => {
              const index = evidence.findIndex(item => item.source_unit_id === id);
              const target = `source-${index}`;
              return index < 0 ? null : <p key={id}><a className="text-link" href={`#${target}`} onClick={() => {
                const details = document.getElementById(target);
                if (details instanceof HTMLDetailsElement) details.open = true;
              }}>Đoạn nguồn {index + 1}</a></p>;
            })}
          </div>
          <span className="criterion-score">{c.score}/{c.max_score}</span>
        </li>;
      })}</ul>
      <details className="source-details">
        <summary>{a.execution_mode === "mock" ? "Nhận xét mô phỏng" : "Nhận xét từ Medical (AI, tham khảo)"}</summary>
        <Points title="Ý đúng" points={med.correct_points}/><Points title="Ý sai" points={med.incorrect_points}/><Points title="Ý thiếu" points={med.missing_points}/>
      </details>
      <p className="helper">{med.sufficient_evidence ? "Bản đánh giá ghi nhận đủ căn cứ theo dữ liệu được cung cấp." : "Bản đánh giá ghi nhận chưa đủ căn cứ để kết luận đầy đủ."} Tổng điểm hợp lệ không bảo đảm mọi nhận xét đều đúng.</p>
    </section>}
    {teaching && <section className="result-section"><h3>{a.execution_mode === "mock" ? "Phản hồi Teaching mô phỏng" : a.feedback_source === "teaching_replay" ? "Phản hồi Teaching phát lại" : "Phản hồi từ Teaching"}</h3><p className="prose">{teaching.feedback_text}</p><Points title="Điểm mạnh" points={teaching.strengths}/>
      <ul>{teaching.corrections.map((x,i) => <li key={i}>{x.incorrect_point}: {x.feedback}</li>)}{teaching.missing_focus.map((x,i) => <li key={i}>{x.missing_point}: {x.feedback}</li>)}{teaching.learning_priority.map((x,i) => <li key={i}>{x.focus} ({x.priority}): {x.reason}</li>)}</ul>
      {teaching.follow_up_question && <p>Câu hỏi tiếp theo: {teaching.follow_up_question}</p>}
    </section>}
    {a.clinical_solution && a.clinical_exercise && <section data-testid="clinical-solution"><h3>Đáp án biên soạn và ảnh đối chiếu</h3><p className="notice">{a.clinical_solution.notice}</p><ul>{a.clinical_solution.criteria.map(c => <li key={c.criterion_id}>{c.reference_answer_vi} · tối đa {c.max_score} điểm</li>)}</ul><PracticeImages exercise={a.clinical_exercise} solution={a.clinical_solution}/><p>{a.clinical_solution.source.attribution_text}</p><a href={a.clinical_solution.source.original_url} target="_blank" rel="noopener noreferrer">Xem nguồn gốc</a>{" · "}<a href={a.clinical_solution.source.license_url} target="_blank" rel="noopener noreferrer">{a.clinical_solution.source.license}</a></section>}
    {med && (reference?.reference_answer ?? a.reference_answer) && <section className="result-section"><h3>Đáp án tham khảo của phiên bản đã làm</h3><p className="prose">{reference?.reference_answer ?? a.reference_answer}</p>{reviewActor && <p>Đối chiếu nguồn: {reviewActor}.</p>}</section>}
    {reference?.explanation && <section className="result-section"><h3>Giải thích đã lưu</h3><p className="prose">{reference.explanation}</p></section>}
    {a.stage_error && <p className="notice" role="alert">
      {a.stage_error.stage === "reference" ? "Chưa hiển thị được phần đối chiếu theo tiêu chí. Điểm Medical đã lưu và các đoạn nguồn vẫn xem được."
        : a.stage_error.stage === "teaching" ? "Điểm và nhận xét Medical đã lưu. Phản hồi Teaching chưa sẵn sàng."
        : "Chưa đánh giá được. Câu trả lời đã được lưu."}
    </p>}
    {a.can_retry && !running && <div className="actions"><button disabled={busy} onClick={retry}>{med ? "Thử lại phản hồi" : "Thử lại đánh giá"}</button></div>}
    {running && <p className="muted" role="status">Bài làm đã được lưu. Kết quả sẽ cập nhật tại đây.</p>}
    {med && <section className="result-section"><h3>{referenceMode ? "Ôn tập theo nguồn đã lưu" : "Tài liệu đối chiếu"}</h3>
      <p className="notice">Chấm theo rubric.{a.faculty_confirmation?" Nội dung đề và đáp án đã được ghi nhận xác nhận.":""}</p>
      {!evidence.length && <p>Chưa có đoạn nguồn để hiển thị.</p>}
      {evidence.map((e,index) => {
        const p = a.provenance.find(x => x.source_unit_id === e.source_unit_id);
        return <details className="source-details" key={e.source_unit_id} id={`source-${index}`}><summary>{evidenceTitle(e.title,index)}</summary><p>Nguồn tài liệu: {p?.document_metadata?.catalog?.title ?? p?.document_metadata?.source?.title ?? "Chưa xác minh tên tài liệu"}</p>{a.clinical_solution ? <p>Trang {e.page_start}–{e.page_end} trong gói evidence do dự án tổng hợp; không phải số trang bài gốc. Locator XML/annotation được giữ trong chi tiết nguồn.</p> : <p>Trang PDF {e.page_start}–{e.page_end}; trang in {p?.printed_page_start ?? "chưa xác minh"}{p?.printed_page_end && p.printed_page_end !== p.printed_page_start ? `–${p.printed_page_end}` : ""}.</p>}<blockquote>{e.content}</blockquote></details>;
      })}

    </section>}
  </article>;
}
