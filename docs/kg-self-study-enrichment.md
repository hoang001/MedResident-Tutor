# Rà soát và chỉnh lý kho tự học

Ngày chạy 23/11/2026, giờ Việt Nam. Phạm vi là snapshot sau nhập hai sách tại `data/knowledge-extraction/v2/source-review-20261102-2021-completion/imports/completion/after-all.json`, SHA-256 `83c583548a0a848c8948d611948b27c2c1c842fe155d1186e4eefe002a220260`. Bộ đếm dựng lại qua lớp Snapshot và bộ sinh cũ. Fingerprint job `5306b91078af5cb42c89ca23fc2bb32f67285de539baebd7933db53229b933ba` khóa mã, catalog, locator và các trang OCR đã đối chiếu. Đây là kết quả theo snapshot lưu, trước bộ lọc riêng của từng tài khoản.

| Chỉ số | Số lượng |
|---|---:|
| Đầu vào và ID có kết quả trong manifest | 5.784 |
| Câu trích nguyên văn từ sách, tất cả từ 2021 | 126 |
| Câu KG về nội dung | 3.797 |
| Câu KG về quan hệ | 1.861 |
| Bản ghi theo sách 2006 / 2021 | 2.229 / 3.555 |
| Đề KG được bổ sung phạm vi chương | 5.650 |
| Bản ghi giữ riêng sau bước kiểm tra tự động | 5.784 |
| Bản ghi xác nhận gộp | 0 |
| Bản nháp đáp án kiểu trích dẫn ngắn, khớp locator và trang đã đối chiếu | 1.956 |
| Câu chưa tạo được bản nháp đáp án | 3.828 |
| Đáp án đầy đủ đã được rà nội dung từng câu và duyệt cho người học | 0 |
| Request model / token đầu vào / token đầu ra | 0 / 0 / 0 |

1.956 bản nháp gồm 499 từ sách 2006 và 1.457 từ sách 2021. Chúng lấy nguyên một đoạn ngắn khớp với locator, trang OCR đã hiệu chỉnh và hash sách. Mỗi nháp hiện có một ý tự kiểm tra, trỏ tới đúng đoạn trích. Kiểm tra toàn vẹn nguồn không xác nhận đoạn đó bao quát hết yêu cầu của đề. Tất cả vẫn ở trạng thái draft.

## Việc cần quyết định theo từng ID

| Lý do chính | N | Hành động rà nội dung |
|---|---:|---|
| Đề nguyên bản từ sách | 126 | Giữ nguyên câu hỏi. Xác định các yêu cầu của đề, tìm đoạn trả lời tương ứng và kiểm PDF, kể cả khi cần hình, bảng hoặc trang liền kề. |
| Câu quan hệ cần đối chiếu chiều và điều kiện | 1.860 | Kiểm cả hai đầu, loại quan hệ, đoạn trích và điều kiện. Viết đáp án sau khi xác nhận. |
| Hai đầu quan hệ cùng nhãn | 1 | Xác định hai đầu từ locator trước khi viết lại câu hỏi. |
| Phạm vi bài chưa xác định duy nhất | 7 | Xác định mục và chủ thể từ nguồn. |
| Đoạn dài, lý do chính là cần tách ý | 108 | Đọc đủ phần trả lời, chọn ý và giữ nguyên các ngoại lệ. Trên toàn đầu vào có 109 câu với căn cứ văn bản dài hơn 1.500 ký tự; một câu dài được phân vào lý do chính khác. |
| Dấu hiệu hình/bảng hoặc chữ OCR chưa rõ | 221 | Đối chiếu trang và chỉ dùng hình/bảng đã đọc được. Các dấu hiệu này là bộ lọc tự động, chưa phải kiểm kê hình/bảng của toàn bộ sách. |
| Không có một đoạn ngắn nguyên vẹn đủ điều kiện lấy tự động | 1.505 | Kiểm nguồn theo từng mục, biên soạn thay vì lấy nguyên một dải văn bản. |
| Đã có nháp trích nguồn | 1.956 | Kiểm đề có khớp ý trả lời, điều kiện và tính đầy đủ trước khi cho người học xem. |

Không có ngân sách gọi model được cấp cho batch này. Phần biên soạn ngữ nghĩa từng câu, kiểm từng hình/bảng và xác nhận trùng theo nghĩa còn mở. Bộ lọc tự động phân công việc theo ID để biên tập theo phạm vi, không xác nhận chất lượng chuyên môn.

## Trùng lặp

5.658 câu KG có 4.997 đề gốc phân biệt, 343 nhóm trùng nguyên văn và 661 bản ghi dư theo phép đếm chữ. Sau thêm ngữ cảnh và làm rõ một số loại quan hệ, riêng KG có 5.425 đề hiển thị phân biệt, 189 nhóm còn cùng chữ và 233 bản ghi dư theo đề hiển thị. Cùng lời đề hoặc cùng đoạn nguồn vẫn có thể khác yêu cầu. Các nhóm có cùng đề gốc ghi riêng chapter, các đầu mút và hash nội dung căn cứ trong `duplicate-decisions.jsonl`. Giữ toàn bộ bản ghi để tránh gộp sai; trạng thái đã xác nhận là chưa có merge. API không đưa các đề KG còn trùng tiêu đề trong danh mục khả dụng hoặc thiếu phạm vi rõ vào lượt mới. Lịch sử đọc snapshot cũ.

Audit 130 câu Medical V2 ngày 23/11 ở `data/evaluation/medical-adapter-v2/source-audit-20261123/audit-inventory.json` ghi cả 130 có similarity 1,0 với tập giữ riêng. `local_model_testing/medical_v2_source_audit.py::audit` chỉ so question text; `medical_essay_data.py::normalize/closest` bỏ tiền tố “Theo…” nếu đúng mẫu, chuẩn hóa chữ/dấu câu và dùng SequenceMatcher. Evidence, rubric và JSON wrapper không tham gia điểm giống. Đây là trùng đề đã chuẩn hóa trong audit bảo vệ bài test, không phải lý do loại khỏi kho tự học. Không đổi ngưỡng hoặc tập đã khóa.

## Mở bản rà soát và chạy lại

Trong `data/knowledge-extraction/self-study-enrichment/`:

- `review.html` xem toàn bộ câu, tìm theo đề/bài/ID và lọc theo sách, nguồn, trạng thái, đã sửa, nghi trùng và mẫu phân tầng.
- `inventory.jsonl` là đầu vào với ID, nguồn, căn cứ, các node và điều kiện quan hệ. `questions-enriched.jsonl` giữ đề gốc, đề hiển thị, dữ liệu nguồn và đáp án nháp nếu có.
- `question-id-map.jsonl` ánh xạ đủ 5.784 ID. `source-review-queue.jsonl` nêu lý do và thao tác tiếp theo theo ID.
- `processing-manifest.json` có số theo chương, lý do, sách và danh sách mẫu rà phân tầng seed 23112026. `job-manifest.json` khóa đầu vào.
- `checkpoints/` chia 40 câu mỗi batch. Chạy lại đã tái sử dụng đủ 145 checkpoint. Không có cache inference.

Từ root, trong môi trường Python có dependencies backend:

```powershell
python -B scripts/enrich_study_questions.py
```

Dùng cùng thư mục với cùng fingerprint để resume. Khi đổi snapshot/mã, dùng `--output <thư-mục-mới>`; runner từ chối dùng checkpoint cũ. Khối lượng còn thiếu theo loại và ID nằm trong hàng đợi. Chưa có worker biên soạn hoặc ngân sách model được sử dụng.

## Code và luồng web

- `apps/backend/app/modules/study/questions.py` giữ thuật toán fingerprint cũ, tách đề hiển thị khỏi identity và ngữ cảnh tình huống. Vẫn lấy căn cứ theo cùng một sách. Câu quan hệ giữ điều kiện trong nguồn và yêu cầu học viên nêu điều kiện khi có.
- `apps/backend/app/modules/study/router.py` kiểm nguồn đang có cờ sửa và loại đề KG còn mơ hồ khỏi lượt mới. Snapshot của các phiên đã lưu vẫn do API cũ đọc và nằm ngoài batch.
- `apps/frontend/app/exams/page.tsx` có phần đáp án và các ý tự kiểm tra sau khi nộp. API ẩn các trường tham chiếu trong danh mục và bản nháp.
- Khi biên tập duyệt từng ID, có thể đặt `STUDY_APPROVED_QUESTIONS_PATH` tới JSONL quản trị tin cậy. Chỉ các dòng `publication_status=approved_for_self_study` và `revision` khớp kho hiện tại mới có hiệu lực. File batch là preview và toàn bộ là draft. Biên tập giữ `id`, `revision`, `title`, `reference_answer` và `key_points` kèm nguồn. Không có migration hoặc import database.


## Kiểm chứng kỹ thuật

17 test backend về KG/tự luyện/enrichment đạt trên container thử với SQLite biệt lập. TypeScript typecheck và bộ kiểm giao diện tĩnh đạt. Đối chiếu 5.784 ID giữa inventory, bản chỉnh lý, mapping và queue; 5.784 mục trong HTML; nguyên đề và revision cũ khớp toàn bộ; 145 checkpoint được tái sử dụng. Chưa kiểm hiển thị trình duyệt với dữ liệu đã duyệt trên bản triển khai.
