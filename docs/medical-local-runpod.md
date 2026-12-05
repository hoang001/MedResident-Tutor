# Medical local và RunPod cho web

Chế độ `PRACTICE_PROVIDER=auto` dùng Medical local trước. Khi local chưa sẵn sàng, mất kết nối hoặc bận, backend thử RunPod. Khi cả hai sẵn sàng, một yêu cầu chỉ được gửi tới local. Timeout sinh và lỗi dữ liệu không kích hoạt việc chấm lại ở endpoint khác. Metadata của lượt chấm ghi `provider=local` hoặc `provider=runpod`. Chế độ này dùng phản hồi tham khảo, với `PRACTICE_FEEDBACK_MODE=reference`.

Trong `.env`, đặt `MODEL_CALLS_ENABLED=true`, `PRACTICE_PROVIDER=auto`, `MEDICAL_LOCAL_BASE_URL=http://medical-local:8101` và `MEDICAL_LOCAL_API_KEY` bằng khóa riêng. Giữ nguyên cấu hình RunPod hiện có. Dịch vụ local tái sử dụng GPU, base, adapter đã khóa và Docker volume `medresident-local-model-venv`. Cổng local chỉ được dùng trên mạng Docker của ứng dụng.

Chạy từ root repo trong PowerShell.

```powershell
$composeFiles = @('-f','docker-compose.yml','-f','docker-compose.authoring.yml','-f','docker-compose.medical-local.yml')
docker compose @composeFiles --profile medical-local up -d --no-deps medical-local backend
docker compose @composeFiles --profile medical-local logs -f medical-local
docker compose @composeFiles --profile medical-local stop medical-local
```

Lệnh cuối dừng đúng dịch vụ Medical local, giải phóng GPU và để web tiếp tục dùng RunPod nếu RunPod khả dụng. Sau khi Medical sẵn sàng, có thể bấm **Thử lại** trên lượt đã lưu bị lỗi Medical.
