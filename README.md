# ICTU Assessment System

Hệ thống quản lý học phần, đánh giá sinh viên và hỗ trợ AI dành cho Trường Đại học Công nghệ Thông tin và Truyền thông (ICTU).

Repository tích hợp portal giảng viên/quản trị, ứng dụng thi sinh viên, ASP.NET Core API, SQLite và dịch vụ AI FastAPI.

## Tổng quan

Hệ thống hỗ trợ quy trình đánh giá học phần theo mô hình LCMS:

- Quản trị tài khoản, phân quyền và gán giảng viên cho lớp học phần.
- Quản lý học phần, lớp học, tài liệu và phiên bản bài giảng.
- Tạo bài trắc nghiệm và bài tập/tự luận với câu hỏi, rubric và snapshot đề đã phát hành.
- Tổ chức bài kiểm tra trên lớp bằng OTP, deadline và phiên làm bài.
- Sinh viên truy cập tài liệu, làm bài, nộp bài và xem kết quả.
- Giảng viên chấm bài, duyệt điểm, xem báo cáo và lịch sử điều chỉnh.
- AI hỗ trợ sinh câu hỏi, đề xuất rubric, chấm bài và tương tác vấn đáp.
- SignalR hỗ trợ cập nhật giám sát theo thời gian thực.

> AI được sử dụng như nguồn bản nháp và hỗ trợ quyết định. Điểm chính thức phải được kiểm tra hoặc duyệt theo quy trình của giảng viên.

## Kiến trúc

```mermaid
flowchart LR
    Lecturer[Giảng viên] -->|Browser| Web[Portal Web]
    Admin[Quản trị viên] -->|Browser| Web
    Student[Sinh viên] -->|Browser / WinForms| Client[Cổng thi sinh viên]

    Web --> API[ASP.NET Core API]
    Client --> API

    API --> DB[(SQLite)]
    API --> SignalR[SignalR Hub]
    API --> AIClient[AI Service Client]

    AIClient -->|Primary / fallback| AI[Module 3 AI Agent]

    subgraph Module 1
        Web
    end

    subgraph Module 2
        Client
    end

    subgraph Backend
        API
        DB
        SignalR
    end

    subgraph Module 3
        AI
    end
```

### Các thành phần chính

| Thành phần | Công nghệ | Vai trò |
| --- | --- | --- |
| `backend_api/` | .NET 10, ASP.NET Core, SQLite, SignalR | API, xác thực, phân quyền, dữ liệu và nghiệp vụ LCMS |
| `backend_api/wwwroot/` | HTML, CSS, JavaScript | Portal giảng viên, quản trị và cổng thi web |
| `student_desktop_app/` | C# .NET, WinForms | Ứng dụng thi sinh viên trên desktop Windows |
| `module3-ai-agent/` | Python, FastAPI | Module AI chính, hỗ trợ sinh câu hỏi, chấm bài và RAG |
| `ai_service/` | Python, FastAPI | Implementation AI dự phòng cho môi trường/luồng fallback |
| `tests/` | Python | Kiểm thử khám phá và kiểm tra động |
| `backend_api/Tests/` | C#, PowerShell | Smoke test, HTTP test và kiểm thử browser |

## Cấu trúc repository

```text
.
├── backend_api/             # ASP.NET Core API và portal web
├── student_desktop_app/     # Ứng dụng thi WinForms
├── module3-ai-agent/        # AI Agent chính
├── ai_service/              # AI fallback/local
├── tests/                   # Bộ kiểm thử động cấp repository
├── backend_api/Tests/       # Smoke test và HTTP test cho backend
├── start_all_system.bat     # Khởi động demo trên Windows
├── render.yaml              # Cấu hình triển khai AI module trên Render
└── README.md
```

## Yêu cầu môi trường

### Chạy demo backend và portal

- Windows hoặc môi trường hỗ trợ PowerShell.
- .NET 10 SDK.
- Trình duyệt hiện đại.
- Python 3.10+ nếu chạy dịch vụ AI fallback/local.

### Chạy ứng dụng desktop

- Windows.
- .NET 10 SDK.
- Kết nối tới backend tại `http://localhost:5000`.

## Chạy demo nhanh trên Windows

Tại thư mục gốc repository, nhấp đúp:

```text
start_all_system.bat
```

Script sẽ khởi động các dịch vụ rồi mở portal giảng viên. Các endpoint mặc định:

| Giao diện | Địa chỉ |
| --- | --- |
| Giảng viên | `http://localhost:5000/index.html` |
| Quản trị viên | `http://localhost:5000/admin.html` |
| Sinh viên web | `http://localhost:5000/student_web.html` |
| Backend API | `http://localhost:5000` |
| AI fallback/local | `http://localhost:8000` |

Để chỉ khởi động từng thành phần:

```text
start_backend_api.bat
start_ai_service.bat
start_student_app.bat
```

## Chạy backend bằng dòng lệnh

```powershell
dotnet restore backend_api/backend_api.csproj
dotnet run --project backend_api/backend_api.csproj --launch-profile http
```

Mở:

- `http://localhost:5000/index.html` — giảng viên
- `http://localhost:5000/admin.html` — quản trị viên
- `http://localhost:5000/student_web.html` — sinh viên

Trong môi trường Development, ứng dụng có thể tạo dữ liệu demo và tài khoản mẫu. Đây là dữ liệu mô phỏng, không đại diện cho tài khoản SSO thật của nhà trường.

## Chạy AI fallback/local

```powershell
cd ai_service
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Kiểm tra dịch vụ:

```text
http://localhost:8000/docs
```

Cấu hình khóa/model AI thông qua biến môi trường hoặc file cấu hình phù hợp của từng implementation. Không commit API key hoặc thông tin đăng nhập vào repository.

## Chạy ứng dụng desktop

```powershell
cd student_desktop_app
dotnet run
```

Ứng dụng dùng WinForms và giao tiếp với backend bằng HTTP cookie. Cơ chế chống gian lận của desktop chỉ là biện pháp hỗ trợ trong môi trường demo/phòng máy; không thay thế quy trình giám sát và kiểm tra độc lập.

## Kiểm thử

Chạy build backend:

```powershell
dotnet build backend_api/backend_api.csproj --no-restore
```

Chạy smoke test .NET:

```powershell
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore
```

Chạy HTTP smoke test:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
```

Kiểm tra cú pháp JavaScript:

```powershell
Get-ChildItem backend_api/wwwroot/js -Filter '*.js' -File | ForEach-Object { node --check $_.FullName }
```

Chi tiết kịch bản và bằng chứng kiểm thử:

- `backend_api/Tests/README.md`
- `backend_api/TEST_EVIDENCE.md`
- `TEST_REPORT_ICTU.md`

## Publish backend

```powershell
dotnet publish backend_api/backend_api.csproj -c Release -o C:\ictu-lcms-release
```

Chạy bản Release với SQLite riêng:

```powershell
$release = 'C:\ictu-lcms-release'
$dataDir = 'C:\ictu-lcms-data'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$env:ASPNETCORE_ENVIRONMENT = 'Production'
$env:ASPNETCORE_URLS = 'http://127.0.0.1:5000'
$env:Database__Path = Join-Path $dataDir 'ictu_exam.db'

Set-Location $release
dotnet .\backend_api.dll
```

Cấu hình Production cần thiết lập HTTPS, callback SSO, cookie bảo mật, `Database__Path`, tài khoản Admin bootstrap và các endpoint AI ngoài repository.

Với môi trường Azure/hosting, xem hướng dẫn vận hành đầy đủ tại `backend_api/DEMO_OPERATIONS.md`.

## Cấu hình dữ liệu và tích hợp

- SQLite được dùng làm cơ sở dữ liệu demo và vận hành hiện tại.
- `Database__Path` xác định đường dẫn file SQLite.
- Các tệp học liệu có thể được lưu trong thư mục `storage` tương ứng với bản phát hành.
- Google/Microsoft SSO cần cấu hình riêng trong môi trường thật.
- Module AI chính là `module3-ai-agent`; `ai_service` là implementation fallback/local.
- Giá trị triển khai và tài liệu contract nằm trong `backend_api/INTEGRATION_CONTRACT.md` và `backend_api/BUSINESS_AND_DESIGN.md`.

## Tài liệu kỹ thuật

- `AGENTS.md` — nguồn sự thật và quy ước làm việc trong repository.
- `backend_api/GLOSSARY.md` — thuật ngữ và mô hình miền.
- `backend_api/BUSINESS_AND_DESIGN.md` — nghiệp vụ và thiết kế.
- `backend_api/INTEGRATION_CONTRACT.md` — contract tích hợp.
- `backend_api/DEMO_OPERATIONS.md` — chạy demo, publish, backup và restore.
- `backend_api/PROPOSAL_ALIGNMENT.md` — phạm vi proposal và giới hạn nghiệm thu.

## Lưu ý an toàn

- Không commit database thật, cookie, client secret, API key hoặc log chứa dữ liệu sinh viên.
- Tạo backup SQLite trước migration hoặc publish.
- Production không nên dùng dữ liệu và tài khoản demo.
- Không quy đổi kết quả AI thành điểm chính thức khi chưa có quy trình duyệt.
- SSO ICTU, hosting TLS và AI chính cần được kiểm chứng end-to-end trước nghiệm thu thực tế.
