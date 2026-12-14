# Task.md — Theo dõi tiến độ (`backend_api`)

## Đã hoàn thành
- [x] Rà soát logic đăng nhập mới (`Services/AccountPasswords.cs`, `Services/AdminBootstrap.cs`).
- [x] Kiểm tra build Release (`dotnet build backend_api\backend_api.csproj -c Release`): **PASS (0 Warning, 0 Error)**.
- [x] Chạy toàn bộ bộ kiểm thử hồi quy (`BackendApiSmokeTests`): **PASS (exit code 0)**, bao gồm các test Admin Bootstrap & Auth mới.
- [x] Dọn dẹp file rác: xóa `Plan.md` / `Task.md` ở thư mục gốc và các thư mục tạm `backend_api/Tests/.module-smoke-*`.
- [x] Cập nhật `backend_api/Plan.md` và `backend_api/Task.md` đúng vị trí trong thư mục `backend_api/`.

## Đang tạm hoãn (Chờ thao tác của bạn)
- [ ] Bạn push nhánh hiện tại lên GitHub và kiểm tra conflict.
- [ ] Xác nhận xem có muốn dọn thêm thư mục `backend_api/.dotnet-cli/` hay không.

## Phương hướng tiếp theo (Sau khi bạn push GitHub xong)
- [ ] Thực hiện tích hợp thực tế giữa `backend_api` (Module 1) với Module 2 (Desktop App) và Module 3 (AI Service).
- [ ] Chạy lại toàn bộ smoke test & kiểm tra trạng thái Release sẵn sàng deploy sau khi tích hợp.
