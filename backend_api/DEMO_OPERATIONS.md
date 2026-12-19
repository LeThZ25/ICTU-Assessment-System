# Hướng dẫn chạy demo và vận hành LCMS giảng viên

Tài liệu phục vụ yêu cầu PI 4.1–4.2 của Proposal H01. Các thao tác chạy thử dưới đây áp dụng cho Windows và PowerShell tại thư mục gốc repository.

## Chạy demo Development trên máy cá nhân

Yêu cầu máy có .NET SDK tương thích với dự án (`backend_api/backend_api.csproj`), trình duyệt và quyền sử dụng cổng localhost `5000`.

```powershell
dotnet restore backend_api/backend_api.csproj
dotnet run --project backend_api/backend_api.csproj --launch-profile http
```

Mở `http://localhost:5000/index.html` cho giảng viên, `http://localhost:5000/admin.html` cho quản trị viên hoặc `http://localhost:5000/student_web.html` cho sinh viên. Đây là **demo Development trên localhost**. `Program.cs` tạo dữ liệu mẫu khi cần trong Development và `AuthController` cho phép tài khoản demo đã được cấp sẵn.

Một số tài khoản mẫu thuộc dữ liệu Development là `gv_nguyenvana@ictu.edu.vn` (giảng viên), `dtc205122001@ictu.edu.vn` (sinh viên Google) và `dtc205122002@ms.ictu.edu.vn` (sinh viên Microsoft). Tài khoản này là dữ liệu mô phỏng, không đại diện cho tích hợp SSO với nhà trường.

## Chạy bản Release độc lập trên localhost để demo (T01)

Máy chạy demo cần .NET 10 SDK để publish và .NET 10 ASP.NET Core Runtime để khởi chạy bản đã publish. Mở PowerShell tại thư mục gốc repository, dừng server đang chiếm cổng `5000` nếu có, rồi chạy:

```powershell
dotnet restore backend_api/backend_api.csproj
$demoRoot = Join-Path $env:TEMP 'ictu-lcms-local-demo'
$release = Join-Path $demoRoot 'release'
$dataDir = Join-Path $demoRoot 'data'
$profileDir = Join-Path $demoRoot 'profile'
New-Item -ItemType Directory -Force -Path $release, $dataDir, $profileDir | Out-Null
dotnet publish backend_api/backend_api.csproj -c Release --no-restore -o $release

$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://127.0.0.1:5000'
$env:Database__Path = Join-Path $dataDir 'demo.db'
$env:LOCALAPPDATA = $profileDir
Set-Location $release
dotnet .\backend_api.dll
```

Chờ dòng `Now listening on: http://127.0.0.1:5000`, rồi mở ba cổng `http://127.0.0.1:5000/admin.html`, `http://127.0.0.1:5000/index.html` và `http://127.0.0.1:5000/student_web.html`. Đăng nhập bằng các danh tính mẫu đã được cấp trong SQLite Development mới: **Admin** `admin_lcms@ictu.edu.vn`, **Lecturer** `gv_nguyenvana@ictu.edu.vn`, **Student** `dtc205122001@ictu.edu.vn`. Giao diện thực hiện đăng nhập demo trên máy cục bộ, không cần chạy IDE hay thiết lập SSO. Mỗi vai trò chỉ có quyền truy cập đúng phần dữ liệu được cấp.

Nhấn `Ctrl+C` để dừng máy chủ. Để kiểm tra **khởi động lặp**, mở lại PowerShell, thiết lập lại bốn biến môi trường `ASPNETCORE_ENVIRONMENT`, `ASPNETCORE_URLS`, `Database__Path`, `LOCALAPPDATA` như trên, chuyển đến `$release` và chạy `dotnet .\backend_api.dll`. SQLite tại `$dataDir\demo.db` giữ nguyên học phần, bài đánh giá và lịch sử giữa các lần khởi động. Để sử dụng cổng khác, chỉnh `ASPNETCORE_URLS` cho cùng cổng mà bạn mở trên trình duyệt. Toàn bộ dữ liệu và hồ sơ thử nghiệm ở `$demoRoot`, tách khỏi hai SQLite có sẵn trong repository. Giữ bản sao `$dataDir` trước khi xóa thư mục demo.

**Cấu hình triển khai:** bản Release nêu trên được **biên dịch Release và chạy môi trường Development trên HTTP loopback** để dùng đăng nhập demo. Khi chạy `ASPNETCORE_ENVIRONMENT=Production`, endpoint `POST /api/Auth/login` từ chối đăng nhập demo với HTTP `403`; cần định danh thực đã cấu hình trước khi dùng Production. T01 được xác minh bằng cả hai script HTTP publish Release, chạy ngoài IDE và khởi động lại với cơ sở dữ liệu riêng. Không ghi cookie, khóa bí mật hoặc thông tin đăng nhập vào log.

## Kịch bản trình diễn tối thiểu

1. Đăng nhập giảng viên và mở **Lớp học phần**. Chọn lớp gắn với giảng viên mẫu.
2. Mở **Trình soạn bài đánh giá**, lấy một câu từ **Ngân hàng câu hỏi** hoặc tạo câu mới. Với trắc nghiệm, kiểm tra A–D và khóa đáp án; với tự luận, kiểm tra barem và hướng dẫn đánh giá.
3. Xem trước, lưu đề rồi đối chiếu chế độ **Bài tập ở nhà** và **Kiểm tra trên lớp**. Với bài kiểm tra mới, mở phòng để sinh OTP sáu chữ số có hạn dùng 5/10/15 phút; thử cấp lại OTP và gia nhập bằng tài khoản sinh viên đúng lớp. Chỉ phát hành bài đã rà soát.
4. Mở tài liệu/bài học được xuất bản. Đăng nhập sinh viên để xác minh chỉ tài liệu công khai của lớp ghi danh được hiển thị.
5. Sinh viên làm/nộp bài; quay lại giảng viên để xem bài nộp, chấm/duyệt, báo cáo và lịch sử điều chỉnh nếu có.
6. Đăng nhập Admin, thử xem tài khoản, phân quyền, gán giảng viên phụ trách lớp và xem nhật ký điều chỉnh.
7. Nếu có dịch vụ AI độc lập đang chạy, thử sinh câu hỏi/đề xuất chấm và ghi rõ đó là tích hợp **thật** hay **mock/fallback**.

## Chạy lại kiểm thử hồi quy với dữ liệu tách biệt

```powershell
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
dotnet build backend_api/backend_api.csproj --no-restore -v:q
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
Get-ChildItem backend_api/wwwroot/js -Filter '*.js' -File | ForEach-Object { node --check $_.FullName }
```

Các script HTTP tự publish ứng dụng và tạo/xóa SQLite tạm trong thư mục `backend_api/Tests`. Chúng cần quyền kết nối `127.0.0.1`, có thể bị sandbox chặn nếu không cấp quyền loopback. Chi tiết và phạm vi từng bộ kiểm thử ở `Tests/README.md`.

Bộ kịch bản đang dùng `Tests/Fixtures/demo-v2.json` (`LCMS-DEMO-2026-11-v2`) cung cấp tài khoản và dữ liệu tổng hợp dùng chung cho HTTP Development và kiểm thử Chrome headless. **10 kịch bản** gồm `AUTH-01`, `ASSESS-01`, `HOME-01`, `HOME-02`, `RUBRIC-01`, `BROWSER-01`, `BROWSER-02`, `AUTH-02`, `SCOPE-01`, `SCOPE-02`; bảng kỳ vọng và kết quả thực tế nằm tại `TEST_EVIDENCE.md` §4. Fixture v2 thử 3 giảng viên, 2 sinh viên, 2 học phần và 3 lớp; lớp thứ ba được tạo qua API trên SQLite tạm sau khi seed hai lớp đầu. `demo-v1.json` được lưu làm lịch sử. Dữ liệu fixture dùng với seed Development, khác với dữ liệu cần chuẩn bị riêng cho môi trường staging/Production.

## Xuất bản bản Release và cấu hình môi trường thật

```powershell
dotnet publish backend_api/backend_api.csproj -c Release -o C:\ictu-lcms-release
```

Tạo thư mục dữ liệu ngoài thư mục publish. Chạy Release từ đúng thư mục chứa ứng dụng để ASP.NET Core đọc cấu hình và phục vụ tệp tĩnh. Ví dụ bind loopback để thử quy trình Production trên một máy Windows đã cài .NET 10 Runtime.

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

Lần khởi động đầu tạo schema v2. Bản Production mới khởi tạo cơ sở dữ liệu trống. Cấu hình `Admin__BootstrapEmail` chỉ định email ICTU được cấp quyền Admin khi khởi động, bao gồm database đã có Admin demo. Nếu email đã tồn tại, tài khoản được kích hoạt và chuyển sang Admin/Google. Khi thu hồi quyền bằng giao diện, đồng thời bỏ cấu hình này để lần khởi động sau giữ quyết định thu hồi. Để giao dữ liệu mẫu, dùng bản Development chạy loopback và fixture trong bộ kiểm thử. Giữ tệp học liệu trong `storage` cùng vị trí khi thay bản phát hành.

Trong môi trường đăng nhập thật, cấu hình HTTPS, URL callback và các giá trị `Authentication__Google__ClientId`, `Authentication__Google__ClientSecret` hoặc nhóm `Authentication__Microsoft__TenantId`, `Authentication__Microsoft__ClientId`, `Authentication__Microsoft__ClientSecret`. Xác định từ cấu hình thực tế các endpoint `AiService__PrimaryUrl`, `AiService__LocalFallbackUrl`, và `AiService__PrimaryEvaluationDocumentId` nếu sử dụng tài liệu tham chiếu chung cho AI chính. Lưu thông tin xác thực bên ngoài repository. Production đặt cookie `Secure` và chỉ phục vụ đăng nhập SSO đã cấu hình. Xem bằng chứng mới nhất trong [biên bản kiểm thử](TEST_EVIDENCE.md).

## Sao lưu và khôi phục SQLite

### Azure và tài khoản quản trị

Để khởi tạo mật khẩu cho Admin cấu hình khi chưa có mật khẩu, đặt thêm `Admin__BootstrapPassword` trong Azure App Settings, sử dụng giá trị riêng từ 12 đến 128 ký tự. Ứng dụng chỉ dùng giá trị này khi tài khoản chưa có mật khẩu. Sau khi xác nhận đăng nhập thành công, gỡ biến mật khẩu khỏi App Settings. Admin hiện có cũng có thể đăng nhập Google rồi tự đặt mật khẩu trong màn hình quản lý tài khoản. Thay đổi mật khẩu về sau thực hiện trong giao diện Admin.

Bản cập nhật đăng nhập mật khẩu dùng schema v4, tự bổ sung các cột mật khẩu vào SQLite cũ trong transaction. Tạo bản backup trước khi Publish, giữ nguyên `Database__Path` và Restart ứng dụng để nâng cấp.

Đặt `ASPNETCORE_ENVIRONMENT=Production` và kiểm tra `DOTNET_ENVIRONMENT` nếu đã khai báo để ứng dụng chạy Production. Đặt `Admin__BootstrapEmail` bằng email ICTU của quản trị viên, ví dụ `dtc235340030@ictu.edu.vn`, và giữ `Database__Path=/home/ictu_exam.db` nếu đây là database đang vận hành. Bản sửa hiện cấp tài khoản cấu hình trước khi tạo dữ liệu demo trong mọi môi trường. Sau Publish và Restart, kiểm tra Log stream xác nhận môi trường và đường dẫn database.

Log ngày 08/12/2026 cho thấy Azure chạy Development trên database thiếu học phần mẫu. Bước tạo `CourseClasses` lỗi khóa ngoại, tài khoản chưa được cấp và Google callback báo `Account identity is missing or ambiguous`. Đã sửa để chỉ tạo lớp demo khi đủ học phần gốc và tách cấp Admin khỏi bước demo. Kiểm thử tái hiện database trống tạo ở Production rồi chuyển sang Development đã PASS, có Admin/Google hoạt động và không phát sinh lỗi khóa ngoại.

SQLite dùng `Database__Path` khi được cấu hình. Đường dẫn tương đối được tính từ thư mục chứa `backend_api.dll`, nơi đặt `ictu_exam.db` theo mặc định. Khi nâng cấp cơ sở dữ liệu đã vận hành, tạo backup trước, thử nâng cấp trên bản sao, rồi khởi động Release với đường dẫn đã xác minh. CLI tích hợp trong `Program.cs` dùng API SQLite Backup để tạo snapshot nhất quán kể cả khi nguồn đang được đọc/ghi. **Khôi phục phải thực hiện sau khi dừng ứng dụng**, bảo đảm không còn tiến trình giữ tệp `-wal`/`-shm`. Ví dụ với bản publish trong `C:\ictu-lcms-release`:

```powershell
$release = 'C:\ictu-lcms-release'
$dataDir = 'C:\ictu-lcms-data'
$backupDir = 'C:\ictu-lcms-backups\backup-2026-11-21'
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$appDll = Join-Path $release 'backend_api.dll'
$database = Join-Path $dataDir 'ictu_exam.db'
$backup = Join-Path $backupDir 'ictu_exam.db'
dotnet $appDll --db-backup $database $backup
```

CLI kiểm tra `PRAGMA integrity_check` cho nguồn và snapshot; từ chối ghi đè bản backup đã tồn tại. Để khôi phục vào database cũ, trước tiên dừng ứng dụng và bảo đảm SQLite đã checkpoint, không còn tệp sidecar `ictu_exam.db-wal` hoặc `ictu_exam.db-shm`. Sau đó chạy:

```powershell
dotnet $appDll --db-restore $backup $database --overwrite
```

Lệnh khôi phục xác minh dữ liệu và giữ database trước khi thay thế thành tệp `*.before-restore-*.db` cùng thư mục. Khởi động ứng dụng rồi xác minh học phần, lớp, câu hỏi, phiên thi và kết quả trên bản sao/staging. Giữ và bảo quản riêng khóa Data Protection theo chính sách triển khai nếu cần duy trì phiên đăng nhập đã mã hóa. **Đã kiểm thử backup/restore với SQLite tách biệt; chưa khôi phục dữ liệu production và chưa nghiệm thu trên hosting.**

## Biên bản kết quả đã đo và giới hạn

| Môi trường/kịch bản | Kỳ vọng | Kết quả quan sát 21/11/2026 |
| --- | --- | --- |
| Build .NET và kiểm tra cú pháp JS | Không lỗi | PASS, build 0 lỗi/0 cảnh báo, JS syntax PASS |
| Controller và SQLite tạm | Quyền, thời gian thi, nộp bài, chấm và xuất bản nhất quán | PASS |
| HTTP Production với dữ liệu tạm | Trang tĩnh truy cập, API riêng tư từ chối vô danh, demo login bị khóa | 13/13 PASS |
| HTTP Development với đăng nhập thực và SQLite tạm | Admin/Lecturer/Student, giới hạn học phần/lớp, thu hồi tài khoản, nộp/chấm lại, lưu sau restart | 185/185 kiểm tra HTTP và xác nhận dữ liệu PASS |
| Browser headless | Đăng nhập giảng viên/sinh viên, trình soạn và nộp bài | 23/23 kiểm tra PASS |
| AI trong repository và Windows WebView2 | Giảng viên duyệt bản nháp và điểm, sinh viên nộp qua desktop | **PASS trên localhost** |
| SSO trường, AI chính và hosting TLS | Hoạt động end-to-end | **Chưa xác minh** |

Trước buổi nghiệm thu chính thức, cần ghi ngày chạy, commit/revision được thử, địa chỉ triển khai, danh tính bộ dữ liệu **giả lập**, số ca đạt/trượt và ảnh/chứng cứ cho các luồng chưa xác minh. Các kết quả hiện tại thuộc working tree chưa commit trên `backend-api`.
