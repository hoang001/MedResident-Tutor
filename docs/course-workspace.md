# Không gian tự luyện theo học phần

## Dữ liệu và phạm vi kiểm kê

Kiểm kê PostgreSQL local ngày 20/11/2026 trước thay đổi gồm 100 câu phát hành
và 2 bản nháp. Một câu có `course_id=B21CN1` trong metadata đã nhập. Mười hai
câu thuộc batch `bank-expansion-20261116` có `original_ids` đối chiếu chính xác
với các bản ghi B21CN1 của `qa_items.jsonl`. Còn 87 câu phát hành chờ phân loại,
gồm những câu chỉ có nhãn chủ đề hoặc nhãn chung của ngân hàng demo. Toàn bộ
câu hỏi vẫn truy cập theo quy tắc phát hành cũ. Admin có bộ lọc **Chưa phân học
phần** tại trang Ngân hàng câu hỏi và API `GET /api/v1/admin/questions-without-course`.

Nguồn danh mục là `data/curriculum/curriculum_tree.json` với 27 mã học phần.
Trong đó 13 mục tham chiếu `curriculum_map.json` để lấy tên, tín chỉ và năm
của phần Chấn thương chỉnh hình trong khung dự án. Mã duy nhất trong bảng
PostgreSQL là mã gốc. `requirements` của cây có mục ngoại ngữ Bậc 4/6 theo
chứng chỉ. Mục này nằm ngoài 27 học phần. `pilot_scope.json` mô tả một phạm vi
B21CN1. Hai tệp QA và rubrics đã xử lý có 18 bản ghi mỗi tệp. `source_catalog`
có hai đầu sách. Bản đồ coverage ghi mức độ khớp nguồn theo chủ đề. Phần đếm
phát hành dựa trên PostgreSQL và cùng điều kiện khả dụng với trang làm bài.

| Hệ | Định danh và vai trò |
|---|---|
| JSON | `course_code` là định danh đối chiếu. Cây dùng tham chiếu mã cho 13 môn có trong bản đồ và giữ `internal_key` của 14 môn còn lại |
| PostgreSQL | Migration `20261120_0008` nạp 27 mã vào `practice_courses`. Mỗi câu vẫn giữ ID, rubric và approved package riêng |
| Neo4j | Importer giữ ID hiện hữu theo mẫu `CURRICULUM:<program_id>:COURSE:<code>` cho bản đồ gốc. Với 14 môn mở rộng, ID là `CURRICULUM:<program_id>:COURSE:INTERNAL:<internal_key>`. Đối chiếu qua thuộc tính `course_code`. Đây là quy ước importer, chưa kiểm kê node đang chạy |

Nếu hai metadata mã đơn mâu thuẫn, câu đi vào nhóm cần phân loại. Với mỗi câu
trong batch, chỉ xét định danh gốc đã được importer ghi. Mã trong tên hoặc
tiền tố của câu, tên chủ đề, tên nguồn và nhãn tác giả nhập tự do không được
sử dụng để suy ra môn. Luồng hiện tại chưa có thao tác xác nhận mapping
thủ công và dữ liệu đã kiểm kê chưa có trường hợp đa học phần được xác minh.

## Chương trình và giới hạn xác minh

Phạm vi là Bác sĩ nội trú Ngoại khoa, Trường Đại học Y Hà Nội, phần Chấn
thương chỉnh hình của khung dự án gắn năm 2025. Số và ngày quyết định không
hiện trên ảnh trích dùng để nhập dữ liệu. Bản mô tả đầy đủ của đúng phiên bản
và đề cương chi tiết chưa có trong dữ liệu dùng cho tính năng này.
Hồ sơ công khai trên tên miền HMU có nhắc Quyết định 2185/QĐ-ĐHYHN ngày
19/6/2023 ở bảng chương trình đã đưa vào sử dụng, dòng BSNT Ngoại khoa.
Đây là dẫn chiếu đến quyết định, chưa đủ để nhận diện ảnh trích năm 2025 hay
suy ra điều kiện từng môn. [Hồ sơ HMU, bảng chương trình đã thẩm định](https://apiwebhmu.hmu.edu.vn/Upload/Images/7375eb36-09e4-4e56-b9e5-68bcc0e5b8de.pdf)

| Hạng mục | Mức xác minh, vị trí và phạm vi |
|---|---|
| Thời gian đào tạo | **3 năm** theo thông báo tuyển sinh sau đại học HMU năm 2024, mục 1.1, dòng BSNT. Danh mục LMS HMU đúng chuyên ngành Ngoại khoa có ba nhóm năm. Khoá 51 năm 2026–2029 là minh chứng riêng về thời gian của khoá đó, chưa xác định phiên bản chương trình của người dùng. [Thông báo 2024](https://sdh.hmu.edu.vn/images/2024/TUY%E1%BB%82N%20SINH/Th%C3%B4ng%20b%C3%A1o%20TS/TB%20tuy%E1%BB%83n%20sinh%20SDH%202024_final.pdf) · [LMS Ngoại khoa](https://lms.hmu.edu.vn/course/index.php?categoryid=1944) · [Thông cáo khoá 51](https://hmu.edu.vn/vn/tID7491_thong-cao-bao-chi-ve-viec-to-chuc-ngay-dang-ky-chuyen-nganh-dao-tao-bac-si-noi-tru-khoa-51-20262029.html) |
| Phân bố năm | Năm 1, 2, 3 có trong danh mục và khung dự án. Với 13 môn Chấn thương chỉnh hình dùng mốc năm từ Round của khung, gồm B21CN1 năm 1. 14 môn còn lại dùng năm đã đối chiếu khi xây cây. [LMS Ngoại khoa, nhóm năm thứ nhất đến thứ ba](https://lms.hmu.edu.vn/course/index.php?categoryid=1944) |
| Tín chỉ | Bản khung trích mục 3.2.1 ghi tổng 40 tín chỉ cho khối chuyên ngành, phân 24 ở năm 2 và 16 ở năm 3. B21CN1 mục 3.1 có 4 tín chỉ riêng. Chưa xác minh tín chỉ cho 14 môn ngoài bản đồ và chưa xác minh giới hạn mỗi kỳ |
| Học kỳ, đợt luân khoa | Chưa xác định cho danh mục này. Các nhóm năm của LMS và Round trong dự án chỉ có độ phân giải theo năm |
| Tiên quyết, học trước, song hành | Chưa xác định cặp môn nào trong danh mục. Danh mục và thông báo công khai đã đọc thiếu điều kiện ở cấp học phần. Danh sách công bố của trường là nơi đối chiếu tiếp khi có bản mô tả phù hợp. [Danh mục chuẩn đầu ra và bản mô tả BSNT của HMU](https://sdh.hmu.edu.vn/news/tID11814_chuan-dau-ra-va-ban-mo-ta-chuong-trinh-dao-tao-sau-dai-hoc.html) |
| Gợi ý chuẩn bị | Chưa có đề cương hoặc đối chiếu đủ căn cứ để đưa gợi ý lên UI |

Giao diện hiển thị học phần và tự luyện. Lượt đã nộp được tính mỗi câu một
lần trong phạm vi bài khả dụng. Mọi học phần đều có thể mở, kể cả khi dữ liệu
học kỳ và điều kiện tiên quyết đang thiếu.

## Sử dụng và rollback

- `/courses` là điểm đến mặc định sau đăng nhập. Tìm theo mã/tên rồi vào
  `/courses?code=B21CN1`, lọc chủ đề hoặc trạng thái tự luyện và mở bài.
- `/learn?question=<ID>` và `/history?attempt=<UUID>` tiếp tục hoạt động.
  Breadcrumb của bài mới dùng định danh học phần lưu cùng snapshot khi có mapping.
- `/learn?course=unassigned` mở các bài khả dụng còn thiếu mã. Tài liệu,
  hình ảnh, điểm, quyền sở hữu và gói chấm tiếp tục đi qua API cũ.
- Áp dụng `alembic upgrade 20261120_0008` cho DB phát triển. Nếu cần rollback,
  hoàn tác code đợt này rồi chạy `alembic downgrade 20261110_0007` với bản build
  còn chứa migration mới. Downgrade chỉ bỏ bảng danh mục mới. Giữ snapshot bài
  nộp có thêm course metadata đọc được bởi mã cũ.

## Kiểm chứng

- Web local đã chạy migration `20261120_0008`. API xác thực trả 27 học phần,
  13 bài khả dụng ở B21CN1 và 87 bài chưa phân. Toàn bộ nội dung 102 câu,
  102 rubric, 286 liên kết evidence và 11 lượt làm khớp fingerprint
  trước/sau migration.
- 41 test CPU/PostgreSQL đạt, gồm replay V2, contract V1, nhập và phát hành,
  lưu lượt làm, ownership và kiểm tra schema. Upgrade, downgrade và upgrade
  lại đạt trên PostgreSQL riêng.
- Playwright Chromium đã kiểm tra mặc định sau đăng nhập, tìm theo mã/tên,
  học phần trống, phạm vi bài, không lộ đáp án, làm bài bằng mock, bộ lọc tự
  luyện, lịch sử và ownership. TypeScript và bản build Next.js đạt.
  [Danh mục desktop](course-screens/courses-desktop.png) ·
  [Chi tiết học phần mobile](course-screens/course-mobile.png).
- Cấu hình local khi kiểm tra là Medical qua `runpod` và phản hồi `reference`.
  Kiểm tra web local là đọc dữ liệu. Các bài nộp kiểm thử chỉ tồn tại trong
  DB test với provider mock. 0 inference mới.

## Danh sách học phần và số bài kiểm kê

Năm và tín chỉ dưới đây thuộc dữ liệu nguồn nêu trên. Dấu “—” là thiếu dữ liệu.

| Mã | Học phần | Năm | Tín chỉ | Bài phát hành |
|---|---|---:|---:|---:|
| SĐH001 | Triết học | 1 | — | 0 |
| SĐH002 | Phương pháp NCKH, chuyển đổi số và ứng dụng trí tuệ nhân tạo | 2 | — | 0 |
| SĐH006 | Thống kê và phân tích số liệu nghiên cứu | 2 | — | 0 |
| SĐH009 | Phương sư phạm lâm sàng | 2 | — | 0 |
| SĐH010 | Dịch tễ học lâm sàng | 2 | — | 0 |
| CS032 | Tính chuyên nghiệp + Học từ thực tế và phát triển bản thân trong trong thực hành y khoa. | 1 | — | 0 |
| CS033 | Thực hành dựa trên hệ thống + Kỹ năng giao tiếp và phối hợp trong thực hành y khoa. | 1 | — | 0 |
| CS034 | Kỹ năng lâm sàng Ngoại khoa cơ bản | 1 | — | 0 |
| HT015 | Gây mê hồi sức Ngoại khoa | 1 | — | 0 |
| B21CN1 | Cấp cứu ngoại Chấn thương chỉnh hình | 1 | 4 | 13 |
| B21CN2 | Cấp cứu ngoại Thần kinh - Cột sống | 1 | — | 0 |
| B21CN3 | Cấp cứu ngoại Tiêu hóa - Gan mật tụy | 1 | — | 0 |
| B21CN4 | Cấp cứu ngoại Thận tiết niệu - Nam học | 1 | — | 0 |
| B21CN5 | Cấp cứu ngoại Tim mạch - Lồng ngực | 1 | — | 0 |
| B21CN6 | Cấp cứu ngoại Nhi | 1 | — | 0 |
| B21CN7 | Chấn thương chỉnh hình chi trên | 2 | 6 | 0 |
| B21CN8 | Chấn thương chỉnh hình chi dưới | 2 | 6 | 0 |
| B21CN9 | Phẫu thuật khớp | 2 | 6 | 0 |
| B21CN10 | Chấn thương cột sống | 2 | 6 | 0 |
| B21CN11 | Phẫu thuật gãy xương, trật khớp chi trên | 3 | 4 | 0 |
| B21CN12 | Phẫu thuật gãy xương, trật khớp chi dưới - khung chậu | 3 | 4 | 0 |
| B21CN13 | Phẫu thuật thay khớp và nội soi khớp | 3 | 4 | 0 |
| B21CN14 | Phẫu thuật kết hợp xương ít xâm lấn | 3 | 4 | 0 |
| B21CN15 | Phẫu thuật chấn thương cột sống | 3 | 4 | 0 |
| B21CN16 | Bệnh lý thoái hóa cột sống cổ | 3 | 4 | 0 |
| B21CN17 | Bệnh lý thoái hóa cột sống thắt lưng | 3 | 4 | 0 |
| B21CN18 | Phẫu thuật cột sống ít xâm lấn | 3 | 4 | 0 |
