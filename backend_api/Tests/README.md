# Kiểm thử Backend API và nghiệp vụ LCMS

## Hồi quy đăng nhập bằng mật khẩu

Chạy `python backend_api/Tests/PasswordLoginSmoke.py` với Python có `httpx` và NuGet đã restore. Script publish vào thư mục thử riêng, kiểm tra đăng nhập trên Production, migration v3 lên v4, quyền giảng viên/Admin, đặt lại mật khẩu, thu hồi cookie cũ, khóa tài khoản qua restart và giới hạn IP. Bổ sung trong `BrowserDemoSmoke.mjs` kiểm tra Admin đặt mật khẩu qua giao diện, đăng nhập Admin và giảng viên bằng form, cùng dữ liệu lưu đăng nhập nhanh.

Bộ kiểm thử độc lập tại `Tests/Program.cs` chạy với .NET 10 và SQLite **trong bộ nhớ**. Các tình huống được gọi trực tiếp vào controller/service với dữ liệu kiểm thử riêng; không dùng hoặc sửa `ictu_exam.db` hay `ictu_exam_gold.db`.

## Chạy kiểm thử

Trong PowerShell, tại thư mục gốc repository:

```powershell
dotnet restore backend_api/Tests/BackendApiSmokeTests.csproj
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
dotnet build backend_api/backend_api.csproj --no-restore -v:q
powershell -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
```

Nếu máy đã có đủ NuGet packages và cần chạy offline, có thể thiết lập trước:

```powershell
$env:NUGET_PACKAGES = "$env:USERPROFILE\.nuget\packages"
$env:DOTNET_CLI_HOME = (Resolve-Path 'backend_api/.dotnet-cli').Path
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1'
$env:DOTNET_NOLOGO = '1'
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
```

Thư mục `.dotnet-cli` cần tồn tại trước khi dùng lệnh `Resolve-Path`. Bộ kiểm thử dừng ngay khi một kiểm tra thất bại và trả về mã thoát khác 0.

`HttpSmoke.ps1` tự publish một bản ứng dụng vào **thư mục tạm riêng** trong `Tests`, khởi động ở chế độ Production bằng cổng localhost ngẫu nhiên, kiểm tra HTTP thực qua ASP.NET Core middleware, rồi dừng server và xóa dữ liệu tạm. Script không chạy ứng dụng trực tiếp từ `backend_api/bin` và không mở database dự án. Môi trường sandbox cần cho phép kết nối HTTP đến `127.0.0.1`.

`AuthenticatedDemoSmoke.ps1` dùng bản publish Development riêng và dữ liệu SQLite tạm để xác minh đăng nhập giảng viên/sinh viên, cookie, phân quyền, nộp bài, chấm bài, làm lại, tải tài liệu, tạo/phê duyệt rubric và lưu dữ liệu qua lần khởi động lại server. Script tự dọn thư mục kiểm thử sau khi chạy. Môi trường cần cho phép kết nối HTTP đến `127.0.0.1`. Nếu có Chrome/Edge và Node.js, script còn thao tác đăng nhập thực trên trình duyệt headless cho cả hai vai trò.

### Kiểm thử T10–T11 — SignalR và thao tác đồng thời

Chạy từ thư mục gốc repository trên Windows có .NET 10, Python 3.11 và gói `httpx`, `websockets`:

```powershell
python backend_api/Tests/SignalRConcurrencySmoke.py
```

Script tự publish Release, mở ASP.NET Core Development trên cổng localhost ngẫu nhiên, dùng SQLite và Data Protection keyring tạm. Nó thử handshake WebSocket SignalR, quyền truy cập và nhận sự kiện theo lớp/học phần, ngắt/kết nối lại, 12 sinh viên bắt đầu/nộp bài đồng thời cùng hai yêu cầu nộp trùng, hai yêu cầu sửa điểm đồng thời và audit. Script backup SQLite trong lúc có ghi, restore vào database khác, kiểm tra số bản ghi, tính toàn vẹn và khóa ngoại. Kết quả hiển thị số request, mã HTTP, độ trễ và thoát mã khác `0` nếu assertion thất bại. Cần quyền kết nối `127.0.0.1`; không ghi vào hai database dự án. Phép thử chỉ xác nhận mức tải localhost, chưa phải kiểm thử tải Production. Số liệu của hai lần chạy xem `../TEST_EVIDENCE.md` mục T10–T11.

### Fixture nghiệm thu PI 4.2

Fixture đang dùng là **`Tests/Fixtures/demo-v2.json`** với mã **`LCMS-DEMO-2026-11-v2`**, `schemaVersion = 1`. `AuthenticatedDemoSmoke.ps1` và `BrowserDemoSmoke.mjs` đọc cùng fixture để dùng nhất quán tài khoản mô phỏng, phạm vi học phần/lớp, đề thi, bài tập ở nhà, nội dung tài liệu, 4 tiêu chí rubric và kỳ vọng. `Tests/Fixtures/demo-v1.json` được giữ lại làm lịch sử. Script HTTP xác minh đúng phiên bản fixture trước khi chạy, publish ứng dụng riêng, bật `ICTU_HTTP_SMOKE=1` để seed Development và ghi mọi bản ghi trong SQLite tạm. Chạy lại script sẽ tạo môi trường độc lập mới, không cần reset thủ công cơ sở dữ liệu dự án.

Mười mã kịch bản được khai báo tại `scenarios` trong fixture: `AUTH-01` (đăng nhập và quyền), `ASSESS-01` (3 đề thi/OTP), `HOME-01` (chặn bài ở nhà không có câu hỏi), `HOME-02` (nộp, chấm, làm lại và lưu qua restart), `RUBRIC-01` (tài liệu, bản nháp, phê duyệt), `BROWSER-01` (MCQ A–D và barem tự luận trong trình soạn), `BROWSER-02` (sinh viên xem đề và nộp MCQ/tự luận/code), `AUTH-02` (độc lập tài khoản và phân quyền giảng viên), `SCOPE-01` (bài tập/đề thi trong học phần thứ hai và chủ sở hữu OTP) và `SCOPE-02` (giới hạn truy cập của sinh viên, riêng tư bài nộp và lưu qua restart). Trường `expected` trong fixture ghi kết quả cần so khớp; chi tiết kỳ vọng và quan sát từng kịch bản xem `../TEST_EVIDENCE.md` §4.

Fixture v2 xác minh **3 giảng viên** (phụ trách học phần thứ nhất, phụ trách học phần thứ hai, không được phân công), **2 sinh viên**, **2 học phần** và **3 lớp**. Hai lớp có sẵn trong SQLite Development seed; lớp thứ ba được giảng viên tạo bằng API xác thực trên cơ sở dữ liệu tạm để thử giới hạn quyền trong cùng học phần. Đây là dữ liệu thử localhost, chưa phải bộ seed triển khai staging, cũng chưa phải kết quả test AI service hoặc ứng dụng desktop thật.

Để kiểm tra cú pháp JavaScript của giao diện web (nếu đã cài Node.js):

```powershell
Get-ChildItem 'backend_api/wwwroot/js' -Filter '*.js' -File | ForEach-Object { node --check $_.FullName }
```

## Phạm vi kiểm thử hiện tại

- **Xác thực và phân quyền:** metadata `[Authorize]` của admin/lecturer/student/anti-cheat/SignalR; demo login và mock SSO bị chặn ngoài môi trường phát triển localhost; nhà cung cấp SSO không hợp lệ hoặc chưa cấu hình bị từ chối.
- **Quản trị viên:** tạo/sửa tài khoản, quản lý vai trò và giảng viên phụ trách lớp, không tự thu hồi Admin cuối cùng, từ chối tài khoản sai vai trò, ghi lịch sử điều chỉnh.
- **Bài học:** tạo phiên bản và công bố revision, từ chối cập nhật phiên bản cũ, chỉ sinh viên ghi danh đọc được bài học đã phát hành.
- **Quyền sở hữu dữ liệu:** giảng viên chỉ xem lớp, lịch dạy, ngân hàng câu hỏi và chấm bài thuộc phạm vi được phân công; sinh viên không thể truy cập, bắt đầu hoặc nộp bài dưới danh tính người khác.
- **Bài tập LCMS:** từ chối tạo bài ở nhà khi không có câu hỏi (cả trường bị bỏ qua và danh sách rỗng), bảo đảm không tạo bản ghi dở dang; nộp bài, chặn tự gán điểm, chấm bài hợp lệ, từ chối ghi đè điểm, yêu cầu và phê duyệt lượt làm lại, kiểm tra ngưỡng đạt và quyền dự thi cuối kỳ.
- **Bài lập trình:** kiểm tra điểm và feedback, xác nhận điểm cuối, chặn chấm lại khi đã khóa, mở lại có kiểm soát; đọc file mã nguồn và kiểm tra an toàn khi giải nén ZIP.
- **Phòng thi trên lớp:** mở phòng phát OTP có hạn, cấp lại/hết hạn/khóa khi nhập sai, quyền ghi danh, tiếp tục phiên đã gia nhập, kiểm tra dải IP và ngăn giả mạo `X-Forwarded-For`.
- **Thi trắc nghiệm:** bắt đầu và tiếp tục phiên thi, không lộ đáp án đúng, từ chối đáp án sai phiên hoặc trùng lặp, chấm điểm và lưu kết quả, chặn nộp lại.
- **SQLite:** tạo chỉ mục trên database mới và cũ, ghi baseline schema, sao lưu/khôi phục vào SQLite tách biệt và kiểm tra tính toàn vẹn, xác minh kế hoạch truy vấn sử dụng chỉ mục.
- **HTTP middleware:** xác minh trang giảng viên/sinh viên tải được; endpoint phiên đăng nhập, dữ liệu giảng viên/sinh viên và SignalR từ chối người chưa đăng nhập; Production khóa đăng nhập demo/mock SSO; origin không tin cậy không được bật CORS.

## Kết quả xác minh ngày 21/11/2026

- Toàn bộ kiểm tra smoke/integration ở mức controller và SQLite: **PASS**, gồm cả kiểm tra các nhóm A/B/C và nộp bài đồng thời.
- 13/13 kiểm tra HTTP với ứng dụng Production tạm, đi qua middleware thực: **PASS**.
- 185/185 kiểm tra Development gồm yêu cầu HTTP, phân quyền nhiều tài khoản/lớp và assertion về dữ liệu sau khi khởi động lại: **PASS**.
- 23/23 kiểm tra trên trình duyệt headless, gồm đăng nhập giảng viên/sinh viên và những thao tác chính của trình soạn bài đánh giá: **PASS**.
- `dotnet build backend_api/backend_api.csproj --no-restore`: **thành công**, 0 lỗi, 0 cảnh báo.
- Kiểm tra cú pháp 15 tệp JavaScript bằng `node --check`: **PASS**.

Đối chiếu kết quả và giới hạn kiểm thử theo `../TEST_EVIDENCE.md`.

## Kiểm thử dịch vụ AI, Windows WebView2 và migration trên bản sao

Khôi phục NuGet cho hai dự án trước khi chạy. Dùng Windows có WebView2 Runtime và Node.js hỗ trợ `WebSocket` khi bật `--desktop`. Để chạy `--ai`, dùng Python đã cài `ai_service/requirements.txt` và cấu hình mô hình được phép nhận dữ liệu tổng hợp. Nếu chỉ cần một luồng, truyền tùy chọn tương ứng.

```powershell
dotnet restore backend_api/backend_api.csproj
dotnet restore student_desktop_app/student_desktop_app.csproj
python backend_api/Tests/ModuleIntegrationSmoke.py --code-room
python backend_api/Tests/ModuleIntegrationSmoke.py --code-room --desktop
python backend_api/Tests/ModuleIntegrationSmoke.py --desktop
python backend_api/Tests/ModuleIntegrationSmoke.py --ai --desktop --legacy-db backend_api/ictu_exam_gold.db
```

Script publish Release, khởi chạy các tiến trình trên cổng localhost ngẫu nhiên và dùng thư mục SQLite, khóa phiên, dữ liệu AI, hồ sơ WebView2 tách biệt. `--code-room` kiểm thử phòng `ExamRoomSession` qua HTTP, OTP cũ/mới/hết hạn, quyền ghi danh/giảng viên, nộp tệp sai định dạng/quá kích thước/ZIP không an toàn, quá hạn, nộp trùng, tải lại bản gốc, xác nhận điểm, mở lại và lưu lịch sử. `--code-room --desktop` còn điều khiển **ứng dụng WinForms/WebView2 thực trên Windows** qua Chrome DevTools Protocol để kiểm tra đăng nhập, đổi OTP, sự kiện native Monitoring, đồng hồ server, tải lại/tiếp tục, nộp `desktop_main.py`, `PendingGrading`, kết quả giảng viên xác nhận **8.5/10** và đóng ứng dụng. `--desktop` riêng kiểm tra lại luồng đề thi `Exam` vốn có.

`--legacy-db` mở nguồn ở chế độ chỉ đọc để tạo bản sao. `--ai` yêu cầu ít nhất một câu có nguồn từ mô hình và đề xuất điểm thật qua LCMS. Nhà cung cấp giới hạn yêu cầu hoặc không trả điểm hợp lệ có thể làm nhánh nghiệm thu AI dừng. Luồng nghiệp vụ thông thường vẫn giữ bài ở trạng thái chờ chấm. Chi tiết lần chạy lưu tại [TEST_EVIDENCE.md](../TEST_EVIDENCE.md).

## Giới hạn cần kiểm thử bổ sung

Các lần chạy localhost dùng dữ liệu tổng hợp và WebView2 chế độ Monitoring, đã xác minh nộp file qua `ExamRoomSession` trên desktop Windows. HTTPS/SSO trường, AI chính do thành viên triển khai riêng, **Kiosk thao tác thực và video/log UAT có chủ module desktop**, tải đồng thời trên hạ tầng triển khai và nghiệm thu với giảng viên vẫn cần chạy tại môi trường mục tiêu.
