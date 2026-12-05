import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import styles from "./home.module.css";

const resources = [
  { href: "/sources", title: "Sách và mục lục", image: "books" },
  { href: "/curriculum", title: "Khung chương trình tham khảo", image: "curriculum" },
  { href: "/exams", title: "Tự ôn theo tài liệu", image: "practice" },
];

export default function Home() {
  return (
    <main className="container library">
      <section className="home-intro">
        <div>
          <h1>Một không gian để học và đối chiếu kiến thức.</h1>
          <p>Đọc tài liệu ngoại khoa, luyện tập theo chủ đề và xem lại bài làm cùng nguồn tham khảo.</p>
          <div className="actions">
            <Link className="button" href="/dashboard">Vào không gian học<Icon name="arrow" /></Link>
            <Link className="button secondary" href="/knowledge">Khám phá thư viện</Link>
          </div>
          <p className="helper">MedResident Tutor là đồ án hỗ trợ học tập bác sĩ nội trú, không phải website chính thức của một trường đại học.</p>
        </div>
        <aside className="home-guide">
          <h2>Học theo một vòng thực hành</h2>
          <ol>
            <li><strong>Tìm nội dung cần học</strong><p>Tra cứu chủ đề và đọc tài liệu tại trang được dẫn.</p></li>
            <li><strong>Tự kiểm tra bằng bài tập</strong><p>Trả lời câu hỏi tự luận hoặc bài tập có lựa chọn.</p></li>
            <li><strong>Đối chiếu và xem lại</strong><p>Xem đáp án, tiêu chí và nguồn của đúng lượt làm đã lưu.</p></li>
          </ol>
        </aside>
      </section>

      <section className={styles.banner} aria-labelledby="home-study-title">
        <Image src="/study-photos/residency.webp" alt="" fill unoptimized className={styles.photo} />
        <div className={styles.bannerContent}>
          <h2 id="home-study-title">Bắt đầu từ học phần của bạn</h2>
          <p>Chọn học phần để xem tài liệu và bài luyện tập theo phạm vi đang mở.</p>
          <Link className="button secondary" href="/courses">Xem học phần<Icon name="arrow" /></Link>
        </div>
      </section>

      <section className={styles.resources} aria-labelledby="home-resources-title">
        <h2 id="home-resources-title">Kiến thức gắn với tài liệu</h2>
        <p className="muted">Thư viện, mục lục sách và ghi chú hỗ trợ việc tự học. Bài tập có chấm và câu hỏi tự ôn tham khảo được phân biệt rõ.</p>
        <ul className={styles.resourceGrid}>
          {resources.map(({ href, title, image }) => (
            <li key={href}>
              <Link className={styles.resourceLink} href={href}>
                <Image src={`/study-photos/${image}.webp`} alt="" fill unoptimized className={styles.photo} />
                <span>{title}<Icon name="arrow" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
