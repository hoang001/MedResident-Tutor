# Medical V2 và V3 trên web local

Profile này dùng Docker Desktop, GPU local và volume runtime
`medresident-local-model-venv`. Model được chọn từ manifest của phép so sánh
ngày 26/11/2026. API key riêng của network Docker được tạo ở
`.env.medical-selected-key` khi bật lần đầu. Giữ file này ở máy local.

Từ thư mục gốc repo, dùng PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Run
```

`Run` đợi PostgreSQL sẵn sàng rồi chạy frontend, backend và Medical V3 local
trong cùng cửa sổ. Mở [MedResident Tutor](http://localhost:3000). Đợi log
`All configured models ready` trước khi chấm bài. Thêm
`-Version V2` nếu cần chạy phiên bản V2. Khi dùng xong, bấm **Ctrl+C một lần**
trong cửa sổ này và đợi lệnh kết thúc. Compose dừng frontend, backend và worker
Medical. Khi worker thoát, GPU thu hồi bộ nhớ model. PostgreSQL chạy độc lập.

Nếu terminal bị đóng cưỡng bức hoặc Docker mất kết nối giữa chừng, chạy lệnh
sau khi Docker hoạt động lại để dừng cả ba service của phiên:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode StopAll
```

Các chế độ chạy rời vẫn có thể dùng:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Start -Version V3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Status
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Web -Version V3
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Stop
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/medical-local-selected.ps1 -Mode Web -Version V2
```

`Start` nạp model trên network local. `Status` gọi readiness và in định danh
adapter từ worker log. `Web` áp dụng override cho backend local và chạy frontend
trên cổng đang cấu hình. Quá trình nạp có thể mất vài phút. Khi muốn trở lại
cấu hình Compose gốc, dừng worker rồi chạy `docker compose up -d backend frontend`
với file Compose mặc định. `Stop` chỉ dừng service `medical-selected`. Worker
được đặt restart policy `no`.

| Bản | Artifact được chọn |
|---|---|
| V2 | `data/evaluation/medical-adapter-v2/r2-local-20261124/train/adapter`, checkpoint-250 |
| V3 | `data/evaluation/medical-adapter-v3/local-20261126/train/adapter`, checkpoint-312 |

Adapter smoke và dataset là artifact riêng. Đường dẫn, hash và runtime được
khóa trong manifest so sánh. Launcher tạo một bản sao phục vụ tạm thời để
chuẩn hóa trường tên base về `Qwen/Qwen3-4B-Instruct-2507`, với trọng số
giữ nguyên hash. Log và metadata của attempt mới ghi bản adapter thực tế,
checkpoint, hash và cấu hình đã nạp. Giao diện học viên dùng kết quả chấm
và nguồn như trước. Attempt cũ đọc snapshot đã lưu.

Medical HTTP nhận `question`, `student_answer`, `evidence` và `rubric`.
Approved package giữ snapshot evidence cùng trace lưu trong attempt.
Cấu hình retrieval của web vẫn được kế thừa. Profile local dùng
`PRACTICE_PROVIDER=http` và `PRACTICE_FEEDBACK_MODE=reference`.
Medical service dùng giới hạn 1.200 token mới và một slot GPU.
Backend HTTP read 180 giây, deadline orchestration 205 giây và frontend
submit/retry 215 giây. Thời hạn frontend được lấy từ `/practice/config`.

Báo cáo, raw output và gói chấm độc lập nằm trong
`data/evaluation/medical-adapter-v3/web-local-20261127/`.
