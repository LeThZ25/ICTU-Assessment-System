# Plan.md — Đánh giá & Kế hoạch xử lý (`backend_api`)

> **Trạng thái triển khai (Deployable State):** **SẴN SÀNG DEPLOY**
> - `dotnet build backend_api\backend_api.csproj -c Release`: **PASS (0 Error, 0 Warning)**
> - `dotnet run --project backend_api\Tests\BackendApiSmokeTests.csproj`: **PASS (exit code 0)**

---

## 1. Kết quả rà soát logic đăng nhập mới

Các thành phần đã kiểm tra:
- `backend_api/Services/AccountPasswords.cs`
- `backend_api/Services/AdminBootstrap.cs`
- `backend_api/Controllers/AuthController.cs` (luồng đăng nhập riêng giữa trang giảng viên và admin panel — đã xác nhận hoạt động ổn định).

### Điểm đạt yêu cầu
1. **Quản lý mật khẩu (`AccountPasswords.cs`)**:
   - Dùng `PasswordHasher<UserAccount>` chuẩn của ASP.NET Core Identity.
   - Ràng buộc độ dài mật khẩu rõ ràng (`12–128` ký tự), tự động tăng `PasswordVersion`, reset `FailedLoginAttempts` và `LockoutUntilUtc` khi đặt lại mật khẩu.
   - Xử lý an toàn `PasswordVerificationResult.SuccessRehashNeeded` và `FormatException` đối với hash cũ/hỏng.
2. **Khởi tạo Admin (`AdminBootstrap.cs`)**:
   - Thực thi trong transaction (`BeginTransaction`), kiểm tra đuôi `@ictu.edu.vn`, chống trùng lặp tài khoản, gán đúng `Role = "Admin"`, `IsActive = true`.
   - Chỉ gán `initialPassword` khi `PasswordHash` đang rỗng (không ghi đè mật khẩu admin đã thiết lập).
3. **Kiểm thử tự động (`BackendApiSmokeTests`)**:
   - Toàn bộ các ca kiểm thử mới cho Admin Bootstrap & Auth đều **PASS**:
     - `Configured administrator is provisioned even when a demo admin already exists`
     - `Administrator provisioning is repeatable and preserves other administrators`
     - `Configured administrator is created when the account is absent`
   - Toàn bộ hồi quy (OTP, SQLite v3 migration, LCMS, Lesson, Admin, AI fallback, ZIP security) đều **PASS**.

---

## 2. Tổng hợp vấn đề tồn đọng & Mức độ nghiêm trọng

| # | Vấn đề | Mức độ | Trạng thái | Hướng xử lý |
|---|--------|--------|------------|-------------|
| 1 | Thư mục tạm `backend_api/Tests/.module-smoke-*` và 2 file `.md` bị tạo nhầm ở thư mục gốc repo | Thấp | **Đã xử lý** | Đã xóa sạch thư mục tạm và chuyển toàn bộ `Plan.md`, `Task.md` vào trong `backend_api/`. |
| 2 | Thư mục cục bộ `backend_api/.dotnet-cli/` (nếu không dùng làm cache build trên máy) | Thấp | **Chờ xác nhận** | Chỉ xóa nếu bạn xác nhận không cần dùng làm cache `.NET` cục bộ (đảm bảo `.gitignore` bỏ qua nếu giữ lại). |
| 3 | Tích hợp thực tế với Module 2 (Desktop App) và Module 3 (AI Service) | Trung bình | **Tạm hoãn** | Chờ bạn đẩy code lên nhánh GitHub cá nhân để kiểm tra conflict, sau đó mới triển khai tích hợp. |

---

## 3. Nguyên tắc triển khai tiếp theo
- Mọi thay đổi mã nguồn đều phải được xác nhận trước khi thực hiện.
- Sau mỗi đợt rà soát/chỉnh sửa đều cập nhật lại `backend_api/Plan.md` và `backend_api/Task.md`, đồng thời đảm bảo `Release` build đạt `0 Error, 0 Warning`.
