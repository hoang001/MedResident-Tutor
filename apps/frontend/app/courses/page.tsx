"use client";

import Link from "next/link";
import Image from "next/image";
import {Suspense, useEffect, useState} from "react";
import {useSearchParams} from "next/navigation";
import {ExerciseCatalog} from "@/components/ExerciseCatalog";
import {Alert, EmptyState, Loading, PageHeading} from "@/components/ui";
import {apiRequest, errorMessage} from "@/lib/api";
import {useWorkspace} from "@/lib/knowledge";
import type {CourseDetail, CourseSummary} from "@/lib/practice-types";
import {readPractice} from "@/lib/practice-storage";

type CourseCatalog = {courses: CourseSummary[]};

const coursePhotos: Readonly<Record<string, string>> = {
  B21CN1: "emergency",
  B21CN7: "upper-limb",
  B21CN8: "lower-limb",
  B21CN10: "spine",
};

function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function CourseList({data, userId}: {data: CourseCatalog; userId: string}) {
  const [query, setQuery] = useState("");
  const [resume] = useState(() => readPractice(userId));
  const draft = resume.pending?.attemptId
    ? `/history?attempt=${resume.pending.attemptId}`
    : resume.draft?.question_id ? `/learn?question=${encodeURIComponent(resume.draft.question_id)}` : null;
  const needle = normalize(query.trim());
  const matches = data.courses.filter(c => normalize(`${c.code} ${c.name}`).includes(needle));
  const ordered = [...matches].sort((a, b) => Number(b.available > 0) - Number(a.available > 0));
  return <main className="container library">
    <PageHeading title="Học phần" description="Học phần có nội dung ôn tập khả dụng trong phạm vi MedResident Tutor."
      action={draft && <Link href={draft} className="button secondary">{resume.pending?.attemptId ? "Xem bài đã lưu" : "Tiếp tục bài đang làm"}</Link>}/>
    <label htmlFor="course-search">Tìm theo mã hoặc tên học phần
      <input id="course-search" type="search" value={query} onChange={event => setQuery(event.target.value)}/>
    </label>
    <div className="section-heading">
      <p className="muted" role="status">{matches.length} học phần</p>
    </div>
    {ordered.length ? <div className="source-grid">
      {ordered.map(course => <section className="card wide course-card" key={course.code}>
        <div className="course-photo-heading">
          <Image src={`/study-photos/${coursePhotos[course.code] ?? "books"}.webp`} alt="" fill unoptimized />
          <p className="helper">{course.code}</p>
          <h2>{course.name}</h2>
        </div>
        <div className="course-photo-details">
          <p>{course.scope}</p>
          {course.training_year && <p className="helper">Năm {course.training_year} theo khung chương trình</p>}
          <p className="muted">{course.available} bài khả dụng · {course.practice_available} bài luyện · {course.study_available} câu tự đối chiếu</p>
          <Link className="button secondary" aria-label={`Vào học phần ${course.code}`} href={`/courses?code=${encodeURIComponent(course.code)}`}>Vào học phần</Link>
        </div>
      </section>)}
    </div> : <EmptyState title="Không tìm thấy học phần" description="Thử tìm theo mã học phần hoặc tên ngắn hơn."/>}
  </main>;
}

function CourseScreen({code, userId}: {code: string | null; userId: string}) {
  const [catalog, setCatalog] = useState<CourseCatalog>();
  const [detail, setDetail] = useState<CourseDetail>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    const request = code
      ? apiRequest<CourseDetail>(`/practice/courses/${encodeURIComponent(code)}`).then(data => {if (active) setDetail(data);})
      : apiRequest<CourseCatalog>("/practice/courses").then(data => {if (active) setCatalog(data);});
    void request.catch(reason => {if (active) setError(errorMessage(reason));});
    return () => {active = false;};
  }, [code, reload]);
  if (error) return <main className="container library">
    <PageHeading title="Học phần"/>
    <Alert kind="error">{error} <button className="text-button" onClick={() => {setError(""); setReload(x => x + 1);}}>Tải lại</button></Alert>
    {code && <Link href="/courses">Về danh sách học phần</Link>}
  </main>;
  if (detail) return <ExerciseCatalog course={detail.code} courseInfo={detail}/>;
  if (catalog) return <CourseList data={catalog} userId={userId}/>;
  return <main className="container library"><Loading label="Đang tải học phần…"/></main>;
}

function Courses() {
  const {user, error} = useWorkspace();
  const code = useSearchParams().get("code");
  if (!user) return <main className="container library">{error ? <Alert kind="error">{error}</Alert> : <Loading/>}</main>;
  return <CourseScreen key={`${user.id}:${code ?? ""}`} code={code} userId={user.id}/>;
}

export default function CoursesPage() {
  return <Suspense fallback={<main className="container"><Loading/></main>}><Courses/></Suspense>;
}
