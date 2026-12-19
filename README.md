# ICTU Assessment System

Hệ thống quản lý học phần và đánh giá sinh viên của Trường Đại học Công nghệ Thông tin và Truyền thông (ICTU). Nhánh `backend-api` phụ trách **LCMS, dữ liệu và quy trình chấm điểm**; ứng dụng thi Windows và dịch vụ AI là các thành phần tích hợp.

**Backend:** ASP.NET Core · .NET 10 · SQLite v9 · SignalR

**Tích hợp:** WinForms/WebView2 · Module 3 (FastAPI) · hợp đồng `v1.0-rc`

## Ba cổng sử dụng

| Vai trò | Azure App Service | Chức năng chính |
| --- | --- | --- |
| Giảng viên | [Cổng giảng viên](https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/) | Công bố học liệu, tạo đề và rubric, mở phiên thi, duyệt điểm và xuất CSV/CLO |
| Quản trị viên | [Cổng quản trị](https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/admin.html) | Quản lý tài khoản, vai trò và phân công giảng viên |
| Sinh viên | [Cổng sinh viên web](https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/student_web.html) | Xem học liệu, làm và nộp bài, xem điểm và phản hồi đã công bố |

**Luồng điển hình:** Admin cấp quyền → Giảng viên công bố bài đánh giá → Sinh viên làm bài (thi trên lớp có phiên và OTP) → Backend lưu bài → Giảng viên xác nhận điểm cần duyệt → Sinh viên xem kết quả.

## Kiến trúc

```mermaid
flowchart LR
    W["Cổng web · Giảng viên / Admin / Sinh viên"] --> B["LCMS · ASP.NET Core"]
    D["Student Desktop · WinForms / WebView2"] --> B
    B --> S[("SQLite v9 · dữ liệu và snapshot")]
    B --> H["SignalR · sự kiện giám sát"]
    B --> M["Module 3 · AI chính trên Render"]
    B -. "Khi có cấu hình fallback" .-> F["ai_service · AI dự phòng / local"]
```

| Thư mục | Trách nhiệm |
| --- | --- |
| [`backend_api/`](backend_api/) | Xác thực, phân quyền, học phần, phiên làm bài, nộp bài, chấm điểm và dữ liệu |
| [`backend_api/wwwroot/`](backend_api/wwwroot/) | Ba cổng web dùng HTML, CSS và JavaScript |
| [`student_desktop_app/`](student_desktop_app/) | Ứng dụng thi Windows tích hợp cổng sinh viên bằng WebView2 |
| [`module3-ai-agent/`](module3-ai-agent/) | AI chính: hỗ trợ soạn câu hỏi, rubric, gợi ý chấm và tra cứu tài liệu |
| [`ai_service/`](ai_service/) | AI dự phòng hoặc chạy local, không phải Module 3 chính |
| [`backend_api/Tests/`](backend_api/Tests/) | Smoke test .NET, SQLite, HTTP và hồi quy giao diện |

### Snapshot và điểm chính thức

- **Cố định căn cứ chấm theo câu hỏi:** Backend lưu căn cứ chấm AI đã duyệt tại mốc tương ứng: nhận bài tập ở nhà, bắt đầu lượt thi hoặc phát hành phòng nộp code. Thay hoặc xóa rubric nguồn sau đó không đổi bản chụp đã lưu.
- **AI chỉ đề xuất:** Điểm AI cho bài tự luận/code chưa được cộng vào điểm chính thức khi còn chờ giảng viên duyệt. Nếu AI lỗi hoặc dữ liệu cũ không có căn cứ chấm đáng tin cậy, bài giữ trạng thái chờ xử lý thủ công.
- **Backend quyết định quyền và hạn:** Các cổng dùng phiên xác thực do server cấp. Backend kiểm tra vai trò, ghi danh, phiên làm bài và hạn nộp.

## Chạy nhanh trên máy phát triển

Cần **.NET 10 SDK** và trình duyệt. Student Desktop cần **Windows + WebView2 Runtime**. Chỉ cần Python nếu chạy AI local.

```powershell
dotnet restore backend_api/backend_api.csproj
dotnet run --project backend_api/backend_api.csproj --launch-profile http
```

Local: [Giảng viên](http://localhost:5000/) · [Quản trị viên](http://localhost:5000/admin.html) · [Sinh viên](http://localhost:5000/student_web.html).

- **Demo Windows:** `start_all_system.bat` mở backend và AI local rồi mở portal. Chạy `start_student_app.bat` riêng nếu cần desktop.
- **Desktop bằng CLI:** `dotnet run --project student_desktop_app/student_desktop_app.csproj`. Mặc định kết nối local; để dùng môi trường khác, truyền URL cổng sinh viên qua đối số sau `--`.
- **AI local:** Trong `ai_service/`, tạo môi trường ảo Python và cài `requirements.txt`, sau đó chạy `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`. Tài liệu API ở [`/docs`](http://localhost:8000/docs). Module 3 chính được cấu hình riêng trong [`render.yaml`](render.yaml).

## Build, kiểm thử và triển khai

```powershell
dotnet build backend_api/backend_api.csproj -c Release
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj
dotnet publish backend_api/backend_api.csproj -c Release -o C:\ictu-lcms-release
```

Lệnh `publish` chỉ tạo gói **cục bộ**, không triển khai lên Azure. Khi vận hành, cấu hình `Database__Path` trỏ tới SQLite trên vùng lưu trữ bền vững và quản lý khóa AI/SSO ngoài repository. Trước khi nâng schema, sao lưu **đúng DB đang được ứng dụng sử dụng** và kiểm tra restore trên bản sao. Không commit khóa, cookie, DB thật hoặc tài liệu chứa dữ liệu sinh viên.

| Bằng chứng | Phạm vi |
| --- | --- |
| **20/20 UAT LCMS** | Kết quả lũy kế trên bản Azure trước v9; không phải toàn bộ ma trận được chạy lại trên v9 |
| **8/8 hồi quy Graphify** | Azure cho luồng nghiệp vụ trực tuyến; SQLite cách ly cho ca phục hồi dữ liệu |
| **Tích hợp v9** | Desktop Debug ở chế độ Monitoring → Azure → Module 3 → giảng viên chốt điểm → sinh viên đọc kết quả |
| **Chưa chốt bàn giao** | Cần xác nhận đúng gói `.exe` Release, Kiosk thủ công và tương thích giữa các module trước khi chốt `v1.0` |

## Tài liệu trong repo

- [Nghiệp vụ và thiết kế](backend_api/BUSINESS_AND_DESIGN.md) · [Thuật ngữ](backend_api/GLOSSARY.md) · [Hướng dẫn người dùng](backend_api/USER_GUIDE.md)
- [Cách chạy kiểm thử](backend_api/Tests/README.md) · [Bằng chứng kiểm thử](backend_api/TEST_EVIDENCE.md) · [Đối chiếu Proposal H01](backend_api/PROPOSAL_ALIGNMENT.md)
- [Tham chiếu API](backend_api/INTEGRATION_CONTRACT.md) · [Module 3](module3-ai-agent/README.md) · [Quy ước repository](AGENTS.md)

Một số tài liệu trong repo mô tả các mốc trước v9. Trạng thái bàn giao hiện hành là **`v1.0-rc`**, chưa phải hợp đồng đã được các module xác nhận.
