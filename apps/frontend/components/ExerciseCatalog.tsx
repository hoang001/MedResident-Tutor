import Link from "next/link";
import type {CourseDetail} from "@/lib/practice-types";
import {formatDate, questionTitle, statusLabel} from "@/lib/practice-display";
import {PageHeading} from "@/components/ui";
import {LearningPath} from "@/components/LearningPath";

export function ExerciseCatalog({course, topic, courseInfo}: {course?: string; topic?: string; courseInfo?: CourseDetail}) {
  return <main className="container library">
    {course && <nav className="exercise-header" aria-label="Đường dẫn">
      <Link className="text-link" href="/courses">← Học phần</Link>
    </nav>}
    <PageHeading
      title={courseInfo?.name ?? (course === "unassigned" ? "Bài tập chưa phân học phần" : "Lộ trình bài tập")}
      description={courseInfo ? [courseInfo.code, courseInfo.training_year && `Năm ${courseInfo.training_year}`].filter(Boolean).join(" · ")
        : "Làm câu lượng giá theo sách, sau đó chuyển sang ôn tập."}
      action={<Link className="button secondary" href="/history">Lịch sử & kết quả</Link>}
    />
    {courseInfo?.scope && <p>{courseInfo.scope}</p>}
    <LearningPath course={course} topic={topic}/>
    {courseInfo && <section className="card wide">
      <h2>Lịch sử bài có chấm</h2>
      {courseInfo.history.length ? <ul className="data-list">{courseInfo.history.map(attempt => <li key={attempt.id}>
        <div>
          <Link href={`/history?attempt=${attempt.id}&course=${encodeURIComponent(courseInfo.code)}`}>{questionTitle(attempt.question)}</Link>
          <p>{formatDate(attempt.created_at)} · {statusLabel(attempt.status)}</p>
        </div>
      </li>)}</ul> : <p>Bạn chưa có bài có chấm đã lưu trong học phần này.</p>}
      <Link href="/progress">Xem các phiên tự đối chiếu đã lưu</Link>
    </section>}
  </main>;
}
