# Luồng đánh giá tự luận trong MVP

MVP dùng một lần đánh giá Medical và phản hồi đối chiếu từ dữ liệu của đúng
phiên bản bài tập. Teaching là chế độ tùy chọn cho nghiên cứu. Triển khai hai
model, pilot, benchmark, expected, raw output và ledger vẫn được lưu để đối
chiếu. Chỉ số alignment của Teaching đo độ khớp với đầu vào theo quy tắc pilot.

```mermaid
flowchart LR
    A["Bài nộp"] --> S["Lưu câu hỏi, rubric và nguồn vào snapshot PostgreSQL"]
    S --> M["Medical theo provider hiện có"]
    M --> V["Validate và lưu MedicalEvaluation"]
    M --> E["Lưu lỗi Medical nếu đánh giá thất bại"]
    V -->|reference| R["Hoàn tất bài nộp"]
    R --> D["Backend dựng phản hồi từ snapshot khi đọc kết quả"]
    V -->|teaching_model| T["Teaching với guard hiện có"]
    T --> H["Kết quả và lịch sử"]
    D --> H
```

## Cấu hình và vận hành

| Biến | Giá trị mặc định | Khi bật Teaching |
|---|---|---|
| `PRACTICE_FEEDBACK_MODE` | `reference` | `teaching_model` |
| `PRACTICE_PROVIDER` | Theo cấu hình backend hiện có | Giữ provider đã chọn |
| Thông tin kết nối | Dùng cấu hình Medical hiện có | HTTP riêng cần URL, key và tên model nếu dùng OpenAI-compatible. RunPod dùng service chung và key chung |

Backend không probe Teaching trong luồng mặc định. Với model service cần triển
khai mới, `bash scripts/runpod/start_model_service.sh --check-only` kiểm tra
artifact Medical bằng CPU. Bỏ `--check-only` để khởi động service khi được phép
thay tiến trình trên Pod. `/health` kiểm tra tiến trình và `/ready` kiểm tra
các model đã cấu hình. Để dùng service hai model, đặt cùng giá trị
`teaching_model` ở backend và trong env của launcher. Entrypoint
`medical_service.unified:app` vẫn phục vụ cấu hình nghiên cứu. Assisted authoring
trên service chung cần base Teaching và đi cùng cấu hình hai model.

Trên máy local, từ root repo chạy `docker compose up -d --build --no-deps backend frontend`
với PostgreSQL hiện tại đã chạy. Thao tác này áp dụng code và env cho web.
Nếu đang dùng override authoring, giữ nguyên cả hai file Compose bằng
`docker compose -f docker-compose.yml -f docker-compose.authoring.yml up -d --build --no-deps backend frontend`.
Thay đổi không cần migration. Mở [Bài tập](http://localhost:3000/learn) để
chọn bài tự luận và [Lịch sử](http://localhost:3000/history) để xem bài đã lưu.

## Màn hình và contract

- Tổng điểm và điểm tiêu chí đến từ Medical đã qua validation. Mức đạt
  phản ánh điểm: tối đa là đạt, trên 0 dưới tối đa là đạt một phần, 0 là chưa đạt.
  Nhóm ý đúng, ý sai và ý thiếu là danh sách nguyên văn của đánh giá, kể cả
  khi các danh sách trùng nhau.
- Đáp án và giải thích xuất hiện khi có trong dữ liệu phiên bản đã lưu. Nguồn
  hiển thị trích đoạn, tên tài liệu, trang PDF và trang in nếu có. Liên kết
  ôn tập theo tiêu chí dẫn đến đoạn nguồn đã gắn trong rubric. Nếu riêng
  tiêu chí chưa có lời giải, giao diện dùng mô tả tiêu chí và nguồn hiện có.
- DTO `reference_feedback` phiên bản 1 hỗ trợ phần trình bày. `feedback_source`
  ghi nguồn approved package, prelinked hoặc retrieval theo cấu hình. Payload
  Medical, output đã parse, snapshot và metadata thực thi giữ vai trò riêng.
  Service hiện tại chỉ gửi output Medical đã validate cho backend.
- Với approved package, Medical và DTO dùng cùng evidence của PostgreSQL.
  Nhánh retrieval thực nghiệm tiếp tục dùng chiến lược đã cấu hình khi áp dụng.
  Khi đọc hoặc tạo DTO, backend chỉ dùng snapshot đã lưu.
- Lỗi Medical giữ `medical_failed`. Nếu trình bày gặp lỗi, API trả phần Medical
  đã lưu cùng lỗi `REFERENCE_UNAVAILABLE` và có thể dựng lại DTO ở lần đọc sau.
  Bài cũ giữ status và TeachingFeedback tương ứng. Bài thuộc luồng Teaching
  chỉ có thể retry khi Teaching đã bật. Việc đọc lịch sử không gọi model.
- Mock và replay giữ nhãn thực thi. Bài chấm xác định theo đáp án biên soạn
  dùng màn hình riêng. Luyện tập tự luận không ghi kết quả mastery.

## Ví dụ từ môi trường kiểm thử

Bài tổng hợp được phát hành trong PostgreSQL test trả `status=completed`,
`execution_mode=mock`, `feedback_source=approved_reference`,
`teaching_feedback=null`, điểm 0/1 và tiêu chí “Chưa đạt”. Đoạn nguồn đã gắn
hiển thị PDF trang 1, trang in 10.
[Desktop](practice-reference/reference-result-1440.png) ·
[Điện thoại](practice-reference/reference-result-390.png).

## Kiểm chứng ngày 18/11/2026

- 196 test CPU và PostgreSQL với fixture tổng hợp, runner giả và HTTP mock
  transport. Các test kiểm tra validation, lỗi Medical, lỗi trình bày,
  idempotency, ownership, snapshot qua thay đổi revision, chặn retry Teaching
  khi tắt và giữ guard khi bật.
- Hai lượt Playwright Chromium dùng stack `compose.practice-e2e.yml` và DB
  tmpfs riêng. Suite `E2E_SUITE=reference` kiểm tra nộp, xem đáp án sau khi
  chấm, mở đoạn nguồn và xem lại trong lịch sử. Lượt với
  `E2E_FEEDBACK_MODE=teaching_model` và `E2E_MOCK_SCENARIO=teaching_error`
  kiểm tra lỗi Teaching rồi retry mà giữ metadata lần chấm Medical ban đầu.
- TypeScript và Next.js production build đạt. Không phát sinh inference,
  training, benchmark hoặc ghi dữ liệu bài nộp vào DB chính.
