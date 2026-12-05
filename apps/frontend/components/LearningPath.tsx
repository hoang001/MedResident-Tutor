"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect, useRef, useState} from "react";
import {Alert, Loading} from "@/components/ui";
import {Icon} from "@/components/Icon";
import {apiRequest, errorMessage} from "@/lib/api";
import {newRequestKey} from "@/lib/idempotency";
import type {StudySession} from "@/lib/knowledge";

type NextQuestion = {id: string; kind: "study" | "practice"; title: string; draft_id?: string};
type Path = {
  mode: "study" | "review" | "complete";
  book_total: number;
  book_done: number;
  review_total?: number;
  review_done?: number;
  next: NextQuestion | null;
};

export function LearningPath({course, topic, after, compact = false}: {course?: string; topic?: string; after?: string; compact?: boolean}) {
  const router = useRouter();
  const [path, setPath] = useState<Path>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState({repeat: false});
  const opening = useRef(false);
  const key = useRef<{id: string; value: string} | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (course) params.set("course", course);
    if (topic) params.set("topic", topic);
    if (after) params.set("after", after);
    if (request.repeat) params.set("repeat", "true");
    void apiRequest<Path>(`/practice/learning-path?${params}`)
      .then(result => {if (active) setPath(result);})
      .catch(reason => {if (active) setError(errorMessage(reason));});
    return () => {active = false;};
  }, [course, topic, after, request]);

  async function openStudy(question: NextQuestion) {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    setError("");
    try {
      let id = question.draft_id;
      if (!id) {
        if (key.current?.id !== question.id) key.current = {id: question.id, value: newRequestKey()};
        const session = await apiRequest<StudySession>("/study/sessions", {
          method: "POST",
          body: JSON.stringify({idempotency_key: key.current.value, question_ids: [question.id]}),
        });
        id = session.id;
      }
      const params = new URLSearchParams({session: id, guided: "1"});
      if (course && course !== "unassigned") params.set("course", course);
      if (course === "unassigned") params.set("pathCourse", course);
      if (topic) params.set("topic", topic);
      router.push(`/exams?${params}`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  function reload(repeat = request.repeat) {
    setError("");
    setPath(undefined);
    setRequest({repeat});
  }

  const question = path?.next;
  const title = path?.mode === "study" ? "Chế độ học tập" : path?.mode === "review" ? "Chế độ ôn tập" : "Đã đến cuối lộ trình";
  const label = path?.mode === "study" && path.book_done === 0 && !after
    ? "Bắt đầu học"
    : request.repeat ? "Mở câu ôn lại" : path?.mode === "review" && path.review_done === 0 ? "Bắt đầu ôn tập" : "Làm câu tiếp theo";
  const practiceParams = question ? new URLSearchParams({
    question: question.id, course: course ?? "all", ...(topic ? {topic} : {}), ...(request.repeat ? {again: "1"} : {}),
  }) : null;

  return <section className={compact ? "learning-path" : "card wide learning-path"} aria-label="Lộ trình câu hỏi">
    {error && <Alert kind="error">{error} <button className="text-button" onClick={() => reload()}>Tải lại lộ trình</button></Alert>}
    {!path && !error && <Loading label="Đang tìm câu tiếp theo…"/>}
    {path && <>
      <h2>{title}</h2>
      {topic && path.mode !== "study" && <p>Chủ đề {topic} · <Link href={course ? `/learn?course=${encodeURIComponent(course)}` : "/learn"}>Ôn tất cả chủ đề</Link></p>}
      {path.mode === "study" ? <p>{path.book_done}/{path.book_total} câu lượng giá đã hoàn tất · Làm lần lượt theo sách.</p>
        : <p>{path.book_total ? `Đã hoàn tất ${path.book_done}/${path.book_total} câu lượng giá.` : "Phạm vi này chưa có câu lượng giá gốc."}
          {" "}{path.mode === "complete" && !path.review_total ? "Chưa có câu ôn tập khả dụng."
            : path.mode === "complete" ? `Đã làm hết ${path.review_total} câu ôn tập.`
            : `${path.review_done}/${path.review_total} câu ôn tập đã làm · Câu tiếp theo được chọn ngẫu nhiên.`}</p>}
      {question && !compact && <p><strong>{question.title}</strong>{question.kind === "study" && <span className="helper"> · Tự đối chiếu</span>}</p>}
      {question?.kind === "study" && <button disabled={busy} onClick={() => void openStudy(question)}>
        {busy ? "Đang mở câu hỏi…" : question.draft_id && !after ? "Tiếp tục câu đang làm" : label}<Icon name="arrow" size={18}/>
      </button>}
      {question?.kind === "practice" && <Link className="button" href={`/learn?${practiceParams}`}>{label}<Icon name="arrow" size={18}/></Link>}
      {path.mode === "complete" && !!path.review_total && <button onClick={() => reload(true)}>Ôn lại một câu ngẫu nhiên</button>}
    </>}
  </section>;
}
