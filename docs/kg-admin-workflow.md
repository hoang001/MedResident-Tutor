# Quản trị đồ thị tri thức

- [Đồ thị tri thức trên web local](http://localhost:3000/admin/kg)
- [Nhập tài liệu vào KG trên web local](http://localhost:3000/admin/kg/import)

Hai màn hình yêu cầu tài khoản admin. Backend cũng kiểm tra quyền trên mọi endpoint `/api/v1/admin/kg`.

## Xem và chỉnh sửa

1. Tìm theo tên, bí danh hoặc ID. Có thể lọc loại và ID tài liệu. Kết quả có 24 node mỗi trang, với số khớp và tổng node hiển thị riêng. Chọn node rồi bấm **Mở rộng kết nối**. API trả 40 cạnh mỗi trang, theo chiều và loại đã chọn. Bảng chi tiết, cây và danh sách hỗ trợ chọn bằng bàn phím.
2. Đồ thị dùng SVG tương tác trong web hiện có. Kéo node hoặc vùng trống để di chuyển, dùng các nút để thu phóng, vừa khung hoặc sắp xếp lại. Các cạnh song song được vẽ riêng. **Ẩn khỏi màn hình** chỉ ảnh hưởng vùng đang xem. **Đặt làm tâm** bắt đầu vùng mới và đặt lại gốc cây. Tọa độ kéo được giữ khi khám phá trong phiên trang hiện tại.
3. Cây mở tối đa bốn bước, đánh dấu node đã xuất hiện trên cùng đường đi và hiển thị hướng thật của từng quan hệ. Gập một nhánh chỉ ẩn phần trình bày của nhánh đó. Đồ thị giới hạn 180 node và 320 cạnh đã nạp. Đặt tâm mới để khám phá xa hơn.
4. Node hiển thị block, tên ấn phẩm, năm hoặc ấn bản khi có dữ liệu, đoạn trích và trang PDF/in riêng. Dùng liên kết nguồn để mở trang trong PDF được lưu. TXT và DOCX có vị trí logic thay cho số trang PDF.
5. Thêm node bằng taxonomy KG v2, tên, bí danh và ít nhất một đoạn trích có kiểm chứng từ SourceUnit. Dùng **Tìm node có thể trùng** để xem ứng viên. Đổi tên giữ ID. Đổi loại y khoa kiểm lại quan hệ hiện hữu. Form tách văn bản giảng viên biên soạn khỏi trường đoạn trích nguyên văn. Có thể sửa, thêm hoặc bỏ block và thay nguồn, miễn giữ ít nhất một nguồn cho mỗi block.
6. Quan hệ có hai đầu, loại, điều kiện và nguồn. Có thể sửa hai đầu hoặc loại nếu vẫn hợp taxonomy. Backend tạo lại relationship trong cùng transaction với cùng ID nghiệp vụ, giữ thuộc tính và nguồn hiện có khi không yêu cầu đổi. IS_A và HAS_SUBSKILL được kiểm chu trình.
7. Trước khi xóa, xem các cạnh và câu hỏi đang phát hành tham chiếu. Node còn cạnh hoặc phần tử còn tham chiếu trực tiếp trong metadata đã phát hành bị chặn. Backend dùng `DELETE` cho node đã tách hết cạnh. PostgreSQL ghi snapshot trước/sau cùng người thực hiện. Gói câu hỏi và lượt học đã lưu giữ snapshot lịch sử.

## Tải lên, phân tích và áp dụng

1. Tải PDF có lớp chữ, DOCX hoặc TXT trong giới hạn file cấu hình, mặc định 10 MiB. Nhập tên, tác giả/cơ quan, năm và phiên bản nếu có. Cùng hash file dùng lại Document của KG. Giá trị metadata của lần upload đầu được giữ khi tải lại cùng file.
2. Chọn trang gốc và bấm **Xem quy mô**. Tối đa 15 trang PDF và 24 đoạn/job, tối đa 4.200 byte văn bản/đoạn. Preview báo số đoạn, trần yêu cầu và trang cần OCR. File rỗng hoặc PDF ảnh đi vào trạng thái tương ứng. DOCX đọc phần text từ XML, gồm text trong bảng nếu có. PDF chỉ đọc lớp chữ. Hình ảnh, biểu đồ và bố cục bảng không được diễn giải thành tri thức.
3. Bấm **Phân tích** để lưu job. Cùng tài liệu, phạm vi, cấu hình và phiên bản extractor dùng lại job. Worker sống trong FastAPI lifespan, claim từng đoạn từ PostgreSQL và ghi checkpoint. Hủy ngăn phần tiếp theo bắt đầu. Phần đã gửi có thể hoàn tất, kết quả vẫn được giữ. Tiếp tục dùng tối đa hai lần trên một đoạn, gồm lần đầu. Sau tiến trình bị ngắt, lease hết hạn cho phép nhận diện phần chưa hoàn tất và tiếp tục có giới hạn. Bảng tiến độ hiển thị lỗi từng phần.
4. Đọc phân loại của phần đã chọn, đoạn gốc, node gợi ý, khác biệt và nội dung dự kiến. Đề xuất được lọc theo loại và trang. Có thể sửa, chọn ID node khác, tạo node mới, từ chối hoặc để chờ. Trùng và mâu thuẫn chỉ là cờ xem xét. Dùng một đề xuất ghi thay đổi rõ ràng nếu muốn áp dụng. Với cạnh, hai đầu mút phải tồn tại, nên duyệt/tạo node phụ thuộc trước.
5. Chỉ chọn các đề xuất đã chấp nhận và xem tóm tắt trước khi áp dụng. Mỗi batch tối đa 20 thay đổi và mỗi phần tử chỉ được sửa một lần trong batch. Backend kiểm lại revision, nguồn và điều kiện graph. Trạng thái áp dụng ghi trong journal. Nếu bị ngắt sau khi graph đã commit, mở audit và bấm **Tiếp tục áp dụng** bằng cùng tài khoản để đối chiếu lại cùng change set.

## Cấu hình

Migration `20261122_0009` bổ sung bảng `kg_admin_records`. Dùng quy trình migrate và khởi động backend thông thường của ứng dụng. Neo4j dùng các biến hiện có ở phía server. File gốc lưu qua DocumentService; văn bản trích và locator lưu trong SourceUnit; job, proposal, quyết định và audit lưu PostgreSQL. Không có metadata vận hành trong graph y khoa.

```dotenv
KG_EXTRACT_PROVIDER=off
KG_EXTRACT_URL=
KG_EXTRACT_API_KEY=
KG_EXTRACT_MODEL=
```

Sau khi có ngân sách và thông tin endpoint, chọn `KG_EXTRACT_PROVIDER=openai`, điền endpoint và model được cấp quyền, bật `MODEL_CALLS_ENABLED=true`, rồi khởi động lại backend. Dùng transport OpenAI-compatible sẵn có của repo, không dùng Medical adapter chấm bài. Worker dùng document_toolkit cho PDF và chia đoạn, taxonomy/serializer KG v2 cho dữ liệu graph, và prompt riêng mô tả schema đề xuất. Mỗi cuộc gọi chỉ nhận một đoạn, tối đa 10 ứng viên từ tìm kiếm tên/bí danh, và có timeout. Cấu hình `fixture` dành cho môi trường development/kiểm thử, có nhãn ở job và nội dung đề xuất.

### Registry, journal và retrieval

ID node hiện có là canonical ID Neo4j từ registry offline. Web và pipeline dùng chung hàm cấp ID theo taxonomy. Các ID đã duyệt trên web và quyền chi phối chỉnh sửa của chúng lưu trong journal bên cạnh snapshot và audit. Request HTTP không chỉnh file JSON của registry. Lệnh offline `kg_v2.neo4j_import --apply` cần `KG_ADMIN_JOURNAL_DATABASE_URL` trỏ tới **đúng PostgreSQL của Neo4j đích**, với quyền đọc journal. Import apply dùng cùng PostgreSQL advisory lock, từ chối chồng lấn ID đã sửa/xóa qua web và dừng khi có change set chưa đối soát. Dry-run không yêu cầu kết nối này. Khi cần hợp nhất một canonical đã quản lý từ web và offline, thực hiện quyết định định danh riêng; không tự hợp nhất theo tên.

Neo4j ghi một transaction cho batch. PostgreSQL ghi kế hoạch trước và trạng thái sau. Retry đọc snapshot mới và nhận diện trạng thái đã commit. Thao tác Cypher trực tiếp ngoài đường web/import không tham gia khóa journal. Gói đã duyệt của câu hỏi và attempt giữ nguyên snapshot.

Cache thư viện được vô hiệu hóa sau apply. Retrieval qua Neo4j live lấy cạnh/nội dung hiện hành. Tài liệu upload mới chỉ được đưa vào dynamic KG retrieval khi nằm trong allowlist nguồn của câu hỏi. Backend kiểm locator, trang, ID chứng từ và đoạn trích trước khi lấy SourceUnit. Có thể dò bằng tên/bí danh khi đã có scope hợp lệ. Chế độ prelinked, vector-only, corpus vector đóng băng và các cấu hình đánh giá cũ không được tự thay thế khi duyệt tài liệu.

## Phạm vi và khôi phục

- Skill cho tạo, chỉnh tên, loại nhận thức/thực hành và nội dung. SampleQuestion cho xem. Chưa cấp mới SampleQuestion hoặc ClassificationCategory qua form vì mỗi loại cần trường định danh và căn cứ riêng. Cạnh cũ thiếu ID nghiệp vụ chỉ cho đọc.
- Nguồn cũ có thể thiếu thông tin ấn bản, trang in hoặc file gốc. Giao diện dùng dữ kiện có trong catalog hoặc provenance.
- Rollback mã bằng cặp image frontend/backend trước lần cập nhật hoặc hoàn nguyên riêng phần thay đổi của hai module KG ở một checkout sạch rồi build lại hai service. Bản cập nhật này không cần migration mới.
- Rollback dữ liệu đã xóa bằng **Audit và khôi phục**, phục hồi node trước cạnh nếu xóa riêng. Với thay đổi sửa, đọc bản trước trong audit rồi nhập lại qua form dựa trên revision mới nhất. Với thao tác tạo nhầm, xem ảnh hưởng và xóa bằng form. Nếu dữ liệu có xung đột hoặc cần hoàn nguyên cả đợt, sử dụng bản sao lưu Neo4j và đối soát journal PostgreSQL theo cùng mốc.

## Kiểm thử 27/11/2026

Kiểm thử trình duyệt chạy trên PostgreSQL và Neo4j biệt lập. Neo4j được nạp bản sao snapshot ngày 02/11/2026 tại `data/knowledge-extraction/v2/source-review-20261102/audit/neo4j-after-all.json` (1.279 node, 1.012 cạnh). Fixture CRUD chỉ tồn tại trong môi trường kiểm thử. E2E có tùy chọn `KG_BROWSER_NEO4J_HTTP` và `KG_BROWSER_NEO4J_AUTH` để đối chiếu độc lập giá trị đã sửa và xác nhận ID đã xóa. Chỉ dùng tùy chọn này với Neo4j test. Hai kịch bản Playwright Chromium đạt, gồm thao tác kéo node, chọn cạnh, cạnh song song, mở/gập cây, sửa khối nội dung, kiểm lại sau reload và chặn student. Next.js production build và TypeScript đạt. Smoke backend xác nhận provenance, idempotency, retrieval live và xóa. Kiểm tra PostgreSQL xác nhận cách nhận diện ID đang được tham chiếu trong metadata câu hỏi đã phát hành. Các dịch vụ chính đang chạy dùng image trước đợt này.

- [Chọn cạnh trên đồ thị](../data/kg-admin-checks/interactive-edge.png)
- [Mở cây khám phá](../data/kg-admin-checks/interactive-tree.png)
- [Đồ thị trên desktop](../data/kg-admin-checks/interactive-desktop.png)
- [Đồ thị trên mobile](../data/kg-admin-checks/interactive-mobile.png)
- [Xác nhận sau CRUD](../data/kg-admin-checks/interactive-crud.png)
- [Playwright](../apps/frontend/e2e/kg-admin.spec.ts)
- [Smoke API và retrieval](../apps/backend/postgres_tests/kg_admin_smoke.py)

## Xác minh trình khám phá KG ngày 28/11/2026

URL quản trị local: http://localhost:3000/admin/kg.

Backend quản trị đọc Neo4j thật. Kiểm tra qua cấu hình Compose xác nhận đích là
`bolt://host.docker.internal:7687`, database `neo4j`, cùng tiến trình Neo4j Desktop
lắng nghe cổng 7687 trên Windows. Truy vấn chỉ đọc đếm được 4.224 node toàn DB,
gồm cả node ngoài vùng quản trị y khoa. Không đọc hoặc in credential trong
báo cáo. Không có ba ảnh trong thư mục tệp văn bản đính kèm, nên đối chiếu
triệu chứng ghi trong yêu cầu với mã và kết quả truy vấn trực tiếp.

Màn hình cũ của người dùng lấy node từ danh sách phân trang và có thể đưa node
lên canvas trước khi lấy quan hệ. Trong code ngay trước đợt này, chọn node chỉ
nạp node vào vùng và chỉ cập nhật cạnh đã có; nút mở rộng mới nhập hàng xóm.
Endpoint danh sách chủ đích chỉ trả node. Query chi tiết đã đọc cả chiều vào
và ra bằng business ID nhưng renderer chỉ có thể vẽ khi cả hai đầu được nạp.
Cạnh nối tới loại ngoài vùng y khoa không có đầu mút tương ứng để vẽ. Không
có bằng chứng ID nội bộ bị dùng làm ID nghiệp vụ cho các cạnh kiểm chứng.

Chọn kết quả tìm kiếm bây giờ tự nạp tối đa 40 cạnh một bước và vừa khung.
API chi tiết trả cờ phân biệt node cô lập, quan hệ ngoài phạm vi và kết quả
lọc rỗng. Endpoint `POST /api/v1/admin/kg/region-links` chỉ đọc, nhận tối đa
180 business ID và trả tối đa 320 cạnh thật giữa các đầu mút đã nạp. Phân
trang mở rộng theo chiều và loại quan hệ; chọn đối tượng trong canvas không
bố trí lại vùng. Cytoscape.js 3.33.1 dùng CoSE mặc định, breadthfirst cho
phân tầng và circle tùy chọn. Chế độ danh sách/cây và CRUD dùng tiếp API cũ.

### Đối chiếu cùng tập đầu mút và hướng

Điều kiện kiểm tra là cả hai chiều, mọi loại quan hệ, trang 0 tối đa 40
cạnh gốc và tối đa 320 cạnh nội vùng. Cột Neo4j mọi quan hệ gồm cả liên kết
ngoài vùng quản trị y khoa. Số node/cạnh canvas đọc trực tiếp từ các phần tử
trong Cytoscape. So sánh tập business ID và bộ
`[id_cạnh, id_nguồn, loại_cạnh, id_đích]` đã sắp thứ tự.

| Node và business ID | Neo4j mọi cạnh gốc | API cạnh gốc | Neo4j / API cạnh nội vùng | Canvas node / cạnh |
|---|---:|---:|---:|---:|
| Gãy xương hở · `MC_485db981fe124da3a01227402f6e298c` | 41 | 40 | 41 / 41 | 41 / 41 |
| Trật khớp vai · `COMP2021_22018c7a1390f216d2d071031e09` | 20 | 19 | 19 / 19 | 19 / 19 |
| Chấn thương cột sống · `DRN_45373e7562cd56cf82aff0dd63c0ee89` | 12 | 11 | 11 / 11 | 12 / 11 |
| Amitaze · `DRN_b142c68572b951aba48098a4ca1347cb` | 2 | 1 | 1 / 1 | 2 / 1 |
| Phẫu thuật · `COMP2021_01681d75bafecf06fe8cdf96dacd` | 0 | 0 | 0 / 0 | 1 / 0 |

Với Amitaze, cạnh trong phạm vi là
`DRN_bcbee10971815eb79bb7be539127649f –[USES_DRUG DRE_77ee3804918a8edb8ddb89da]→ DRN_b142c68572b951aba48098a4ca1347cb`.
Cạnh còn lại là `HAS_EXTRACTED_NODE` từ `StudyChapter`, ngoài bộ loại
`MedicalConcept`, `Skill`, `SampleQuestion` của trình xem. `Phẫu thuật`
là ví dụ cô lập thật và web hiện thông báo tương ứng.

- [Dữ liệu truy vấn Neo4j độc lập](../data/kg-admin-checks/view-neo4j-baseline.json)
- [Đối chiếu ID, hướng và phần tử Cytoscape](../data/kg-admin-checks/view-verified.json)
- [Inspector cạnh có nguồn](../data/kg-admin-checks/view-live-inspector.png)
- [Canvas toàn màn hình](../data/kg-admin-checks/view-live-fullscreen.png)
- [Kiểm thử Chromium](../apps/frontend/e2e/kg-admin.spec.ts)

Kiểm thử ghi chạy trong Neo4j và PostgreSQL biệt lập, với 105 node và 105 cạnh
trích từ các vùng lân cận của snapshot cũ cùng fixture được tạo qua web.
Kiểm tra đọc dùng đúng DB Neo4j Desktop trong một API test riêng. Model,
ontology, nguồn sách và dữ liệu học viên nằm ngoài phạm vi thay đổi.

Bản chạy cuối đạt 3/3 kịch bản Playwright và Next.js production build kèm
TypeScript. Đã nạp lại frontend/backend local và xác nhận URL quản trị trả
HTTP 200, API node yêu cầu đăng nhập. Container kiểm thử đã được dọn.

## Chế độ toàn bộ KG

Bấm **Xem toàn bộ KG** để xem toàn bộ node và cạnh trong phạm vi quản trị
y khoa hiện có. Bấm một node trên canvas hoặc trong kết quả tìm kiếm để
chuyển sang vùng kết nối của node đó. Nút **Trở về toàn bộ KG** đưa canvas
về tổng quan. Tổng quan nạp theo yêu cầu, dùng bố cục lưới phân nhóm theo
loại node để giữ thao tác ổn định với hàng nghìn phần tử.
