# Biên bản kiểm thử và dữ liệu demo LCMS

## Đăng nhập tài khoản và mật khẩu ngày 08/12/2026

- Bổ sung form mật khẩu tại cổng giảng viên và Admin, đặt mật khẩu khi tạo/chỉnh sửa tài khoản, nguồn đăng nhập nhanh `password` và migration SQLite v4.
- `Tests/PasswordLoginSmoke.py` xác minh đăng nhập mật khẩu ở Production, cookie Secure, database cũ được nâng cấp, quyền API, đặt lại mật khẩu, thu hồi cookie cũ, từ chối tài khoản bị khóa, giới hạn thử sai qua restart và giới hạn yêu cầu theo IP. Kết quả **PASS** trên localhost.
- Controller/SQLite smoke **PASS**. `AuthenticatedDemoSmoke.ps1` **223/223** HTTP/assertion, `BrowserDemoSmoke.mjs` **25/25** bước, gồm Admin đặt mật khẩu qua màn hình chỉnh sửa và đăng nhập Admin/giảng viên qua form mới.
- Các lần chạy dùng tài khoản tổng hợp và database riêng. Azure cần Publish bản mới và khởi động lại để áp dụng schema v4. Mật khẩu Admin đầu tiên có thể thiết lập qua Google/Admin hoặc biến `Admin__BootstrapPassword` khi chưa có mật khẩu.

**Ngày:** 21/11/2026. **Nhánh:** `backend-api` với các thay đổi trong working tree chưa commit. **Đối tượng:** Backend API, giao diện giảng viên/sinh viên, dữ liệu SQLite thử nghiệm. **Proposal:** PI 3.4, 4.1, 4.2 và xác minh hồi quy PI 1.1–3.3. Kết quả nêu ở đây phản ánh những lần chạy thực tế ngày 21/11/2026, chưa đại diện cho nghiệm thu trên hosting.

## T00 — Mốc kiểm thử hiện hành, chốt ngày 21/11/2026

**Trạng thái:** PASS trong phạm vi baseline localhost. **Người xác minh kỹ thuật:** Codex (vai trò Dev LCMS + Test, thực thi và kiểm tra log tự động). Nghiệm thu người dùng của giảng viên được theo dõi riêng tại T12.

**Mã nguồn và trạng thái:** nhánh cục bộ `backend-api`, HEAD `25e2f75b1121d55851ac12342652252506ddcd7e`; ref theo dõi cục bộ `origin/backend-api` tại `9dfb1229e1305e39dd4957842415ff6bd75206cb` (chưa fetch lại trong T00). Working tree **chưa commit**. Bản thử nghiệm được nhận diện bằng [manifest SHA-256 của 87 tệp mã nguồn/cấu hình](Tests/Baselines/T00-20261121-source.sha256), SHA-256 của chính manifest là `8ee73834b4cc6e2023008d8db6f5db0f18dec8b4fb4889d99171bc439454a78a`. [Danh sách 85 mục thay đổi/chưa theo dõi](Tests/Baselines/T00-20261121-status.txt) được lưu bằng `git status --short --untracked-files=all` sau khi loại các tệp runtime sinh tự động; SHA-256 `d18955876b5685e6fc544adc81fa8ab4d31667e18801badc3fd9d7688c720bb8`. Manifest và danh sách trạng thái giúp phát hiện khác biệt với mốc đã thử trên máy hiện tại; cần commit mã nguồn khi muốn tái tạo từ Git trên máy khác.

**Môi trường:** Windows `10.0.26200.0`, .NET SDK `10.0.404`, Windows PowerShell `5.1.26100.9711`, PowerShell `7.6.9` (shell điều phối), Node.js `v22.14.0`, ASP.NET Core Development/Production trên HTTP loopback, SQLite tạm, Chrome/Edge headless qua nhánh browser smoke. Bộ dữ liệu tổng hợp [demo-v2.json](Tests/Fixtures/demo-v2.json), `id=LCMS-DEMO-2026-11-v2`, `schemaVersion=1`, SHA-256 `9f4b1c1f3cd67a544f770805b0fc9303c64a7c22031cd47f2e833d4fbe3d7ac3`. Mô phỏng 3 giảng viên, 2 sinh viên, 2 học phần, 3 lớp, Admin và các tác vụ phân quyền, thi, bài ở nhà, nộp/chấm, lưu sau khởi động lại. Hai SQLite thật trong workspace không được dùng làm đích ghi của smoke tests.

### Bảng kết quả chuẩn của T00

| Kiểm tra | Lệnh / điểm xác minh | Mong đợi | Kết quả chạy hiện hành | Trạng thái |
| --- | --- | --- | --- | --- |
| Build backend | `dotnet build backend_api/backend_api.csproj --no-restore -v:q` | Biên dịch thành công | 0 lỗi, 0 cảnh báo | **PASS** |
| Controller + SQLite | `dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q` | Tất cả các stage hoàn tất | Dòng kết `All stage 6 index checks and stage 7 LCMS flow checks passed.` | **PASS** |
| Cú pháp giao diện | `node --check` cho từng tệp `backend_api/wwwroot/js/*.js` | Tất cả tệp hợp lệ | **15/15** | **PASS** |
| HTTP Production | `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1` | Middleware, chặn demo login, backup/restore và restart đúng | **13/13** | **PASS** |
| HTTP Development xác thực | `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1` | Quyền Admin/Lecturer/Student, sở hữu dữ liệu, thao tác và persistence đúng | **155/155** | **PASS** |
| Browser headless trong Development smoke | `BrowserDemoSmoke.mjs` được script trên gọi | Trình soạn, MCQ A–D, barem, đăng nhập và nộp bài hoạt động | **23/23** | **PASS** |

**Log lần chạy:** `.test-runtime/T00-20261121/build.log`, `controller.log`, `js.log`, `HttpSmoke.log`, `dev-final.log` (cùng thư mục). Dấu kết trong `dev-final.log` là `BROWSER_DEMO_SMOKE_PASS_COUNT=23` và `AUTHENTICATED_DEMO_SMOKE_PASS_COUNT=155`; `HttpSmoke.log` kết thúc bằng `HTTP_SMOKE_PASS_COUNT=13`. Các lệnh chạy từ thư mục gốc repository. HTTP smoke dùng publish và SQLite tạm riêng, thử persistence bằng restart, trả exit code `0`; bộ controller dùng SQLite trong bộ nhớ.

**Lỗi đã xử lý trong đợt T00:** Windows PowerShell 5.1 có thể bọc mảng JSON gốc thành một đối tượng mảng lồng. Script `Tests/AuthenticatedDemoSmoke.ps1` đã chuẩn hóa đầu ra `Invoke-Api` theo từng phần tử khi HTTP trả JSON array; kiểm chứng riêng các mảng 0, 1 và nhiều phần tử rồi chạy lại toàn bộ 155 kiểm tra. Những thất bại giả trước đó về học phần trống và lịch sử bài nộp của hai sinh viên đến từ bộ kiểm thử; backend đã lọc dữ liệu theo người dùng trong các phản hồi HTTP quan sát được, không cần sửa quyền backend cho các lỗi này. Khi thử trong sandbox hạn chế, HTTP loopback bị Windows từ chối với socket `10013`; chạy trong môi trường được phép kết nối localhost cho kết quả Production và Development PASS. Một thư mục publish/SQLite tổng hợp bị sót từ lần thử lỗi đã được kiểm tra và dọn riêng, không đụng đến cơ sở dữ liệu của dự án.

**Đối chiếu số liệu:** mốc hiện hành là **Development 155, Production 13, browser 23, JS 15**. Các con số **153/12/20** trong `PLAN.md`, `PROPOSAL_ALIGNMENT.md` và bảng lịch sử phía dưới thuộc các lần chạy trước trên working tree khác. Hồ sơ còn ghi **153/11/16** ở fixture cũ. Những số cũ được giữ để truy vết lịch sử và không được dùng làm kết quả nghiệm thu mới nhất. Baseline T00 chưa kết luận tình trạng AI service của thành viên, desktop/Kiosk thật, SSO trường, HTTPS staging hoặc tải hạ tầng, là phạm vi của T04–T16 và các mục hoãn D01–D03.

**Cách kiểm tra lại mốc mã nguồn:** chạy `Get-Content backend_api/Tests/Baselines/T00-20261121-source.sha256` từ thư mục gốc và so khớp SHA-256 từng tệp bằng `Get-FileHash -Algorithm SHA256`. Một tệp mã nguồn thay đổi làm mốc này không còn trùng bản được thử. Không commit hoặc push trong T00.

## T01 — Release localhost độc lập cho demo, nghiệm thu kỹ thuật ngày 21/11/2026

**Trạng thái:** PASS. **Người xác minh:** Codex (Dev triển khai + Test). **Nhánh/commit nền:** `backend-api` / `25e2f75b1121d55851ac12342652252506ddcd7e`, working tree chưa commit. **Mã binary kiểm tra:** SHA-256 `backend_api/bin/Release/net10.0/backend_api.dll` = `77425ACAD455AFD1094D75A8F1110007AAD9555F5DA25764C00B6449F55914CC`. **Môi trường:** Windows, .NET SDK 10.0.404, bản publish `Release` chạy ngoài IDE trên HTTP `127.0.0.1` với hai môi trường ASP.NET Core Development/Production và SQLite tổng hợp tách biệt.

**Lệnh tái hiện:** `dotnet build backend_api/backend_api.csproj -c Release --no-restore -v:q`, `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1` và `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1`. Hai script tự `dotnet publish -c Release --no-restore`, khởi chạy `backend_api.dll` từ thư mục publish tạm, dùng `Database__Path` riêng và khởi động lại server sau thao tác dữ liệu. Hướng dẫn thao tác trực tiếp tại `DEMO_OPERATIONS.md` mục **Chạy bản Release độc lập trên localhost để demo (T01)**, mặc định cổng `5000`, với ba cổng Admin/Lecturer/Student.

| Mong đợi | Kết quả thực tế | Trạng thái |
| --- | --- | --- |
| Build độc lập thành công, JS hợp lệ | .NET Release 0 lỗi/0 cảnh báo; `node --check` **15/15** tệp | **PASS** |
| Publish sạch, khởi động và phục vụ giao diện với `Database__Path` tạm | Production trả HTTP 200 cho `admin.html`, `index.html`, `student_web.html`; tạo SQLite riêng | **PASS** |
| Khởi động lại từ SQLite đã backup/restore | Production restart từ bản snapshot; Development restart nhiều lần, nội dung bài và lịch sử vẫn truy xuất | **PASS** |
| Luồng đăng nhập demo ba vai trò hoạt động trên Release Development | Admin, Lecturer, Student đều đăng nhập thành công; kiểm thử nghiệp vụ Development **185/185**, browser **23/23** | **PASS** |
| Production chặn đăng nhập demo | `POST /api/Auth/login` trả **403**, cả bộ Production **13/13** | **PASS** |
| Log không lộ bí mật | Log lưu kết quả, endpoint, đường dẫn SQLite tạm và thông báo server; không ghi cookie/token hoặc giá trị OTP | **PASS khi rà soát log thử nghiệm** |

**Log lần nghiệm thu:** `.test-runtime/T01-T03-20261121/build.log`, `js.log`, `production.log`, `development.log`. Lần chạy Production đầu tiên trong sandbox hạn chế không thể kết nối HTTP loopback dù Kestrel đã báo `Now listening` và thoát mã `1`; chạy lại khi được phép kết nối `127.0.0.1` trả mã thoát `0`, 13/13 PASS. Cùng quyền loopback, Development hoàn tất 185/185 và browser 23/23, trả mã thoát `0`. Đã chạy lại cả hai script và lưu log. Bước thao tác bằng người dùng khác trên máy khác thuộc nghiệm thu UAT sau này; T01 xác nhận quy trình kỹ thuật có thể tái hiện trên môi trường local đã thử.

## T02 — Migration, backup/restore SQLite đầy đủ trên dữ liệu demo

**Trạng thái:** PASS. **Người xác minh:** Codex (Dev DB + Test). **Môi trường:** .NET Release, `Microsoft.Data.Sqlite`, bản SQLite tổng hợp tạo tự động tại thư mục tạm trong `Tests/bin/Release`, xóa sau kiểm thử. **Dataset:** schema LCMS v2 với dữ liệu seed Development và bản ghi thi/audit tổng hợp, gồm snapshot câu hỏi gắn đề `9001`, lượt thi `9001` có điểm **7.5**, một bản ghi lịch sử điều chỉnh điểm và một audit Admin. Các file database thật trong workspace không bị thao tác.

**Lệnh tái hiện:** `dotnet build backend_api/Tests/BackendApiSmokeTests.csproj -c Release --no-restore -v:q` rồi `dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj -c Release --no-build --no-restore -v:q`. `SqliteMaintenanceTests.Run` được gọi trong bộ Controller/SQLite. **Kỳ vọng:** migration lên v2 giữ lịch sử, backup online nhất quán; restore ghi đè có giữ bản trước restore; số bản ghi ở từng bảng, schema version, snapshot, điểm, lịch sử audit giống hệt trước backup; khóa ngoại không vi phạm và `PRAGMA integrity_check` trả `ok`; chạy migration lặp và mở lại không gây thay đổi.

**Kết quả thực tế:** tất cả assertion của bộ Controller/SQLite PASS và dòng kết `All stage 6 index checks and stage 7 LCMS flow checks passed.`. Trước backup và sau restore, số bản ghi khớp từng bảng như sau.

| Bảng | Trước backup | Sau restore |
| --- | ---: | ---: |
| `Subjects` | 2 | 2 |
| `CourseClasses` | 2 | 2 |
| `Users` | 3 | 3 |
| `Questions` | 4 | 4 |
| `Exams` | 2 | 2 |
| `ExamQuestions` | 5 | 5 |
| `ExamSessions` | 1 | 1 |
| `ExamSessionAudits` | 1 | 1 |
| `AdminAudits` | 1 | 1 |
| `SchemaMigrations` | 1 | 1 |

`SchemaVersion = 2`, `foreign_key_check = 0`, `integrity_check = ok`. Snapshot vẫn chứa `Original snapshot`, điểm sau restore **7.5** so với điểm **1** đã chủ động thay đổi sau backup. Bản SQLite trước restore còn được giữ riêng với điểm `1`; cả hai lịch sử audit khớp bản gốc. Chạy `EnsureCurrent` hai lần và mở lại database vẫn giữ nguyên dữ liệu. Dòng `LCMS_RESTORE_COUNTS` cùng kết quả kiểm tra có trong `.test-runtime/T01-T03-20261121/controller.log`; build kiểm thử **0 lỗi/0 cảnh báo** ở `controller-build.log`. Thử schema chưa đầy đủ và schema tương lai vẫn bị từ chối theo kịch bản bảo vệ migration. **Trạng thái:** PASS.

## T03 — Đăng nhập demo, phân quyền và thu hồi phiên theo ba vai trò

**Trạng thái:** PASS trong phạm vi xác thực demo localhost. **Người xác minh:** Codex (Dev xác thực + Test). **Nhánh/commit nền:** `backend-api` / `25e2f75b1121d55851ac12342652252506ddcd7e` với working tree chưa commit. **Dataset:** `LCMS-DEMO-2026-11-v2` (`Tests/Fixtures/demo-v2.json`, `schemaVersion=1`), tài khoản Admin `admin_lcms@ictu.edu.vn`, Lecturer `gv_nguyenvana@ictu.edu.vn`, Student `dtc205122001@ictu.edu.vn`, giảng viên khác học phần và sinh viên khác lớp. Một giảng viên giả lập được tạo riêng để thử vô hiệu hóa.

**Lệnh tái hiện:** `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1` và `powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1`. Các yêu cầu chạy qua HTTP và cookie thật trong bản publish Release/Development hoặc Release/Production, sử dụng cổng ngẫu nhiên và SQLite tạm. Browser headless thực hiện login/logout qua nút giao diện và kiểm tra phiên.

| Kỳ vọng theo vai trò | Quan sát thực tế | Trạng thái |
| --- | --- | --- |
| Admin/Lecturer/Student đăng nhập và nhận role/cookie đúng | Cả ba `POST /api/Auth/login` trả 200; `GET /api/Auth/session` trả email/role chính xác | **PASS** |
| Vô danh và vai trò sai bị từ chối | Admin users vô danh 401, Lecturer/Student 403; Admin gọi API Lecturer 403; Student yêu cầu `requireLecturer` 400 | **PASS** |
| Dữ liệu học phần/lớp/bài nộp được giới hạn đúng phạm vi | Lecturer khác học phần, Lecturer chưa phân công và Student ngoài lớp bị từ chối 403; lịch sử hai sinh viên độc lập | **PASS** |
| Vô hiệu hóa tài khoản có hiệu lực với cookie đang dùng | Admin tạo rồi khóa tài khoản thử, cookie cũ nhận 401, đăng nhập mới 403 với `ACCOUNT_DISABLED`, audit có hành động `UpdateAccount` | **PASS** |
| Đăng xuất và đăng nhập lại nhất quán | Admin/Lecturer logout → session 401 → login lại và được cấp quyền phù hợp; Student đăng nhập lại khi server restart | **PASS** |
| Production bảo vệ endpoint demo | Login demo 403; dữ liệu và SignalR yêu cầu xác thực, không công bố danh sách tài khoản demo | **PASS** |

**Số đo:** `AUTHENTICATED_DEMO_SMOKE_PASS_COUNT=185`, `BROWSER_DEMO_SMOKE_PASS_COUNT=23`, `HTTP_SMOKE_PASS_COUNT=13`, tất cả script trả exit code `0`. **Log:** `.test-runtime/T01-T03-20261121/development.log`, `production.log`. SSO nhà trường và bảo mật HTTPS ngoài localhost thuộc phần hoãn D01–D02; nghiệm thu Admin/UAT bởi người dùng được theo dõi tiếp tại T13.

**Dấu vết mã nguồn T01–T03:** SHA-256 `AuthenticatedDemoSmoke.ps1` = `4B3EC1BE74736AC26B3FAA574B7ADBB7472EA0FEB764044B1A68B1EAD5927A8E`; `HttpSmoke.ps1` = `E5572695CA32936DC015984857AF028C5A2CCBDEBF2AA5BA5185982B1DAA4BF6`; `SqliteMaintenanceTests.cs` = `0B68035A209C3429B2686E52E65C255AAE1F03DBA775F93133E7C5413401B820`; fixture `demo-v2.json` = `1BD1BB9D14EAD987D3D328D2056A1ABEFCCB39C7D2F68BCB647E23533C346B8D`. Các thay đổi chưa commit cần được lưu cùng phiên bản khi bàn giao sang máy khác.

## T04–T06 — Hồi quy hợp đồng AI, sinh câu CLO và chấm điểm ngày 21/11/2026

**Trạng thái:** PASS các phép thử kỹ thuật dưới đây; **BLOCKED nghiệm thu tích hợp và giảng viên**. **Người xác minh kỹ thuật:** Codex (Dev LCMS + Test). **Môi trường:** Windows, nhánh `backend-api`, working tree chưa commit trên nền HEAD `25e2f75b1121d55851ac12342652252506ddcd7e`; .NET 10, SQLite trong bộ nhớ và SQLite tổng hợp riêng cho HTTP Development. **Dữ liệu:** tài liệu học phần và câu hỏi SQL giả lập, MCQ/CLO2, tự luận có barem, các điểm AI giả lập (-1, 0, 8.5, 10, 11, `NaN`), lỗi 429/timeout; tài khoản giảng viên ngoài học phần để kiểm tra quyền. Không ghi vào cơ sở dữ liệu thật.

| Mã task | Mong đợi | Quan sát trên build hiện tại | Phạm vi | Kết quả |
| --- | --- | --- | --- | --- |
| T04 | Lỗi hợp đồng và AI không khả dụng được xử lý có giới hạn chờ | Adapter từ chối điểm thiếu, ngoài [0,10], `heuristic`; HTTP 429 và timeout chuyển từ primary sang fallback; cả hai nguồn lỗi trả `null`. Nhánh chấm điểm primary/local có timeout 15 giây. | Mock HTTP handler đối với hai endpoint AI | **PASS kỹ thuật / BLOCKED chủ AI xác nhận** |
| T05 | Sinh câu từ tài liệu học phần đủ MCQ A–D, đáp án, essay/barem, duyệt và lưu đề | Kiểm tra tài liệu sai ID (404), ngoài học phần (403), AI thiếu (503), index trả mã và tái sử dụng mã, câu MCQ/CLO2 + essay/CLO2 hợp lệ; mẫu không được tự chèn vào nội dung yêu cầu theo tài liệu. Giảng viên duyệt vào ngân hàng, tạo đề từ ID câu được duyệt, `DbContext` mới đọc lại dữ liệu; AI không trả câu hợp lệ báo lỗi. | AI mock, SQLite/controller; `DbContext` mới **chưa phải restart tiến trình** | **PASS kỹ thuật / BLOCKED AI live + UAT** |
| T06 | AI chỉ gợi ý, điểm lỗi giữ chờ, giảng viên quyết định điểm chính thức | Adapter chấp nhận ranh giới 0 và 10; từ chối điểm âm, quá 10, `NaN`, thiếu điểm, `success=false` và nguồn heuristic/unavailable. Controller chấm code trả 503 cho kết quả không hợp lệ và giữ bài chưa chấm; điểm 8.5 hợp lệ ghi `AiSuggested` với điểm chính thức vẫn trống. HTTP Development và browser smoke hồi quy PASS. | Mock AI/controller + HTTP Development với SQLite tạm | **PASS kỹ thuật / BLOCKED AI live + lecturer UAT** |

**Lệnh đã chạy và kết quả quan sát:**

```powershell
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
dotnet build backend_api/backend_api.csproj --no-restore -v:q
Get-ChildItem backend_api/wwwroot/js -Filter '*.js' -File | ForEach-Object { node --check $_.FullName }
python -m compileall -q ai_service/app
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
```

Bộ controller/SQLite trả exit code **0**, kết thúc bằng `All stage 6 index checks and stage 7 LCMS flow checks passed.`; build backend **0 lỗi, 0 cảnh báo**; cú pháp JS và Python **PASS**; HTTP Development **185/185** và browser **23/23**, exit code **0**. Lượt HTTP đầu tiên trong sandbox bị `Server not ready` do request loopback `127.0.0.1` thất bại dù server đã lắng nghe. Chạy lại có quyền localhost trên cùng bộ kiểm thử hoàn tất PASS; đây là hạn chế môi trường của lượt thử đầu, không phải lỗi trả về từ nghiệp vụ AI.

**Thay đổi kỹ thuật của đợt:** `LecturerLcmsController.GradeCodeByAi` kiểm tra `Success`, `Source`, điểm hữu hạn và thang điểm trước khi ghi `AiSuggested`; `AiServiceClient.GradeSubmissionAsync` giới hạn 15 giây cho fallback. Thêm fixture/trường hợp kiểm tra index tài liệu, Ma trận CLO, duyệt vào ngân hàng, tạo đề, lỗi chấm code và 429/timeout trong `Tests/Program.cs`, `Tests/ExamGroupATests.cs`, `Tests/AiServiceClientTests.cs`. Các thay đổi khác có sẵn trên working tree được bảo toàn.

**Điều kiện còn chờ để tích `[x]`:** (T04) Dev AI và Dev LCMS thống nhất bản API, auth/version/ID và ký xác nhận trên log contract test cùng AI service thật; (T05) dùng tài liệu học phần thật đã được phép thử, chấm chất lượng nội dung và thao tác giảng viên duyệt/sửa trên UI, khởi động lại cả LCMS và AI; (T06) dùng AI thật để xác nhận điểm, trường hợp lỗi, giảng viên công bố, sinh viên thấy kết quả và lịch sử điều chỉnh bằng tài khoản demo. Không ghi ba task là nghiệm thu hoàn tất khi chưa có các bước này.

### Bổ sung kiểm thử các route FastAPI thực tế (21/11/2026)

**Người kiểm tra:** Codex (Dev/Test). **Build:** working tree `backend-api` chưa commit, trên HEAD `25e2f75b1121d55851ac12342652252506ddcd7e`. **Môi trường:** Python 3.11, FastAPI TestClient gọi trực tiếp ứng dụng `ai_service.app.main` qua ASGI, bộ nhớ chỉ mục của tiến trình thử và thư mục upload tạm. **Dữ liệu:** tệp `lesson.txt` tổng hợp về A*, CLO2, đáp án A–D và barem minh họa; điểm 8.5 và điểm không hợp lệ 11. Không sử dụng dữ liệu người dùng hay CSDL chính.

**Cách chạy lại:** `python -B backend_api/Tests/AiServiceAsgiContractSmoke.py` từ thư mục gốc. Cần quyền khởi tạo event loop/socket nội bộ trên Windows; sandbox giới hạn đã khiến TestClient treo khi gọi API nên lượt PASS được chạy ở chế độ cho phép localhost. **Kết quả mong đợi và thực tế:** 8/8 PASS cho phiên bản dịch vụ `1.0.0`; tải `.txt` và cấp ID 8 ký tự, sinh MCQ có A–D/đáp án C và tự luận có `key_points` theo CLO2, khôi phục chỉ mục sau khi xóa trạng thái trong bộ nhớ, ID không có trả 404, LLM không phản hồi trả danh sách rỗng, chấm 8.5 trả `source=ai`, điểm 11 bị chuyển thành `source=heuristic`. Dấu kết `FASTAPI_TEXT_CONTRACT_PASS=8`, exit code `0`.

**Giới hạn:** Đây là **route ASGI thực với phản hồi LLM giả lập**, chưa phải AI model/service triển khai độc lập hay hợp đồng đã được chủ module AI xác nhận. Máy thiếu gói `pypdf`; thử cài vào `.test-runtime/ai-deps` thất bại do DNS (`getaddrinfo failed`, `No matching distribution found`), nên script chỉ thay import PDF bằng stub trong tiến trình thử và **không kiểm thử PDF**. Lượt kiểm tra này tăng độ bao phủ kỹ thuật cho T04–T06, không đổi trạng thái `[ ]`/`BLOCKED` của ba task.

## T07–T09 — Hợp đồng LCMS ↔ desktop, WebView2 và nộp file (21/11/2026)

**Trạng thái:** **PASS kỹ thuật** trên bản Windows desktop thực và HTTP/SQLite tạm; **BLOCKED nghiệm thu chính thức** của chủ module desktop, kiểm tra Kiosk thao tác thực và video/log UAT. **Người kiểm tra kỹ thuật:** Codex (Dev LCMS + Test). **Phiên bản:** nhánh `backend-api`, working tree chưa commit trên HEAD `25e2f75b1121d55851ac12342652252506ddcd7e`. **Môi trường:** Windows, .NET 10, bản publish Release, LCMS localhost trên cổng ngẫu nhiên, WinForms/WebView2 Runtime, Chrome DevTools Protocol, dữ liệu và profile WebView2 riêng. Không ghi vào SQLite của người dùng.

| Task | Kỳ vọng | Quan sát thực tế | Kết quả |
| --- | --- | --- | --- |
| T07 | Phân biệt `ExamSession`/`ExamRoomSession`, quyền truy cập, OTP, contract tạo/đọc phòng và dữ liệu qua desktop | HTTP tạo phòng `Published`, từ chối phòng mở trùng; chỉ giảng viên phụ trách xem và cấp OTP; sinh viên thuộc lớp mới thấy phòng và vào hợp lệ. WebView2 WinForms đăng nhập, gọi đúng ID phòng, native nhận bắt đầu Monitoring và server trả hạn nộp. | **PASS kỹ thuật / chờ chủ desktop ký hợp đồng** |
| T08 | Mã cũ vô hiệu sau cấp lại, OTP hết hạn, tải lại không mất phiên/hạn, phòng đóng/quá hạn bị chặn | OTP cũ trả `401 OTP_INVALID`, hết hạn trả `401 OTP_EXPIRED`, mã mới cho vào; phòng đã tham gia có thể `resumed=true`; thời hạn không đổi sau đổi mã và tải lại WebView2. API chặn gia nhập/nộp khi đóng hoặc quá hạn theo máy chủ. Luồng `Exam` cũ trên WebView2 cũng PASS. | **PASS kỹ thuật / chờ kiểm tra Kiosk thao tác thực, video/log** |
| T09 | File đúng định dạng, an toàn, chỉ nộp một lần, lưu nguyên bytes, giảng viên đọc/chấm, sinh viên thấy kết quả | `VALIDATION` cho `.exe`/rỗng, `413 FILE_TOO_LARGE` cho >2 MiB, `ZIP_PATH_TRAVERSAL`/`ZIP_NO_SOURCE` cho ZIP lỗi. Nộp Python trả `PendingGrading`; nộp trùng `409 ALREADY_SUBMITTED`; tải file đúng bytes, sai quyền bị từ chối. Giảng viên xác nhận 8.5 (`LecturerConfirmed`), sinh viên thấy **8.5/10** sau WebView2 reload và không thể nộp tiếp; mở lại có lịch sử bản cũ và nộp bản mới. | **PASS kỹ thuật / chờ UAT người dùng cuối** |

**Lệnh chạy đã xác minh:**

```powershell
python -m py_compile backend_api/Tests/ModuleIntegrationSmoke.py backend_api/Tests/CodeRoomIntegrationSmoke.py
node --check backend_api/Tests/DesktopCodeRoomSmoke.mjs
python backend_api/Tests/ModuleIntegrationSmoke.py --code-room --desktop
python backend_api/Tests/ModuleIntegrationSmoke.py --desktop
dotnet build backend_api/backend_api.csproj --no-restore -v:q
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
```

**Kết quả quan sát:** cú pháp Python/Node PASS, **cả hai luồng desktop WinForms/WebView2 PASS** (phòng nộp mã nguồn và đề `Exam` hiện hữu), build backend **0 cảnh báo, 0 lỗi**, controller/SQLite smoke PASS với dấu kết `All stage 6 index checks and stage 7 LCMS flow checks passed.`. Phép thử cần quyền loopback localhost trên Windows. Kịch bản HTTP đổi thời điểm OTP/hạn nộp **trên SQLite thử tách biệt** nhằm tái hiện hết hạn. Phép thử WebView2 chạy Monitoring và tự động điều khiển qua CDP; chưa có người thử hành vi Kiosk thực, mất kết nối mạng thật hoặc ký biên bản phía desktop. Các testcase và cách lặp lại nằm tại `Tests/CodeRoomIntegrationSmoke.py`, `Tests/DesktopCodeRoomSmoke.mjs`, `Tests/ModuleIntegrationSmoke.py` và `Tests/README.md`.

**Điều kiện còn chờ để tích `[x]`:** T07 cần chủ module desktop đối chiếu và xác nhận bản build/API contract; T08 cần UAT Kiosk trên máy Windows mục tiêu với video/log khi mở/đóng phòng, OTP, reload/resume và deadline; T09 cần chủ desktop + giảng viên nghiệm thu trên giao diện thật từ nộp file đến đọc/chấm/trả kết quả. Những kết quả PASS kỹ thuật này là bằng chứng của build cục bộ chưa commit, phải chạy lại với revision bàn giao.

## T10–T11 — SignalR, nộp/chấm đồng thời và SQLite online backup (21/11/2026)

**Trạng thái:** PASS trong phạm vi localhost, hai lượt chạy độc lập. **Người xác minh:** Codex (Dev backend + Test). **Nhánh:** `backend-api`, HEAD nền `25e2f75b1121d55851ac12342652252506ddcd7e`, working tree chưa commit, bao gồm bản sửa transaction của `OverrideScore`. **Môi trường:** Windows, .NET 10, Python 3.11 (`httpx`, `websockets`), ASP.NET Core Development chạy trên cổng `127.0.0.1` ngẫu nhiên, SQLite và Data Protection keyring riêng trong thư mục thử nghiệm. Fixture `Tests/Fixtures/demo-v2.json` (`LCMS-DEMO-2026-11-v2`), ba giảng viên, hai sinh viên seed và mười sinh viên tổng hợp được thêm vào database tạm.

| Task / tình huống | Mong đợi | Quan sát thực tế | Kết quả |
| --- | --- | --- | --- |
| T10 — hub chưa xác thực | Không thể negotiate hoặc mở WebSocket SignalR | `negotiate` trả HTTP `401`, WebSocket chưa xác thực bị từ chối | **PASS** |
| T10 — quyền và phạm vi phòng thi | Chặn sai vai trò, sai mã sinh viên, lớp/học phần không phụ trách | Các lời gọi hub vượt quyền bị từ chối; giảng viên chỉ nhận `OnViolationAlert` và `OnStudentSubmitted` của phiên thuộc quyền phụ trách | **PASS** |
| T10 — kết nối lại | Có thể ngắt, kết nối lại và vào đúng nhóm phòng khi phiên còn hiệu lực | Kết nối WebSocket lại và gia nhập nhóm thành công; phiên đã nộp không thể gia nhập tiếp | **PASS** |
| T11 — nộp bài song song và nộp trùng | Mỗi phiên ghi nhận một lượt nộp, không sinh bản ghi trùng | Mỗi lượt có **12 sinh viên / 14 yêu cầu nộp**, 12 HTTP `200`, hai yêu cầu trùng HTTP `400`, không có lỗi ngoài mong đợi | **PASS** |
| T11 — sửa điểm đồng thời | Điểm lưu nhất quán với câu trả lời và audit có thứ tự | Hai yêu cầu `override-score` cùng lúc đều HTTP `200`; điểm cuối khớp câu trả lời, có hai audit liên tiếp; `AfterJson` lần trước bằng `BeforeJson` lần sau | **PASS** |
| T11 — backup/restore khi có tải | Snapshot SQLite nhất quán, phục hồi độc lập, không lỗi ràng buộc | Backup online khi start/submit đang diễn ra; restore sang SQLite khác, `PRAGMA integrity_check = ok`, `foreign_key_check` không có kết quả | **PASS** |

**Chỉ số thực đo:** Lượt 1 có thời gian trung bình của yêu cầu nộp **309,4 ms**, p95 **929,8 ms**, batch bắt đầu phiên **794,9 ms**. Lượt 2 tương ứng **189,1 ms**, p95 **646,0 ms**, batch bắt đầu **321,6 ms**. Cả hai lượt đều có **12/14 yêu cầu nộp thành công**, hai yêu cầu trùng bị từ chối theo kỳ vọng. Cả hai lượt đều xác nhận hai yêu cầu sửa điểm thành công.

**Đối chiếu số bản ghi:** Trước thử nghiệm, lần lượt `ExamSessions/ExamAnswers/ExamSessionAudits/CheatingLogs` là **1/1/0/1**. Snapshot backup trong lượt 1 là **13/4/0/1**, trong lượt 2 là **13/5/0/1**; các snapshot phản ánh thời điểm nhất quán khi luồng ghi còn diễn ra. Sau khi nộp xong là **13/13/0/1**, sau hai lần sửa điểm là **13/13/2/1** ở cả hai lượt. Bản restore được kiểm tra độc lập về toàn vẹn và khóa ngoại.

**Lỗi tìm thấy và sửa:** `LecturerController.OverrideScore` trước đây đọc lượt thi, câu trả lời và tổng điểm **trước khi bắt đầu transaction**. Hai yêu cầu sửa điểm đồng thời có thể ghi `BeforeJson` audit từ trạng thái cũ. Đã chuyển `BeginTransactionAsync` lên trước lần đọc đầu tiên và bỏ transaction trùng ở phía sau; kiểm thử phát hiện hồi quy audit và hai lần chạy lại đều PASS.

**Lệnh tái hiện từ thư mục gốc repository:**

```powershell
python -m py_compile backend_api/Tests/SignalRConcurrencySmoke.py
python backend_api/Tests/SignalRConcurrencySmoke.py
dotnet build backend_api/backend_api.csproj --no-restore -v:q
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
```

**Hồi quy cùng đợt:** build backend 0 lỗi, 0 cảnh báo; controller/SQLite PASS với dòng kết `All stage 6 index checks and stage 7 LCMS flow checks passed.`; HTTP Production **13/13**, HTTP Development **185/185** (bao gồm browser smoke). Lệnh Python tự publish bản Release, chạy Development HTTP với SQLite/keyring tạm và xóa dữ liệu sau kiểm thử. Windows sandbox hạn chế từng từ chối socket localhost với `WinError 10013`; hai lượt PASS được chạy trong môi trường cho phép loopback. Không dùng hoặc chỉnh sửa `ictu_exam.db` hay `ictu_exam_gold.db`.

**Giới hạn:** Kết quả là kiểm thử tích hợp và mức tải **12 sinh viên trên localhost**, chưa thay thế phép đo tải Production nhiều thiết bị, HTTPS/SSO trường hoặc UAT. Snapshot SQLite có thể được chụp tại bất kỳ điểm nhất quán nào giữa các yêu cầu ghi đồng thời.

## Bằng chứng hồi quy đăng nhập trước khi chốt T00

- Tái hiện lỗi `Failed to fetch` trên bản sao SQLite Development đã dùng. Migration dừng do 4 lượt thi lịch sử trỏ tới đề đã bị xóa. Sau sửa, cả 4 bản ghi được giữ khi nâng lên v2, ràng buộc khóa ngoại từ chối lượt mới thiếu đề gốc và cả 3 tài khoản trải nghiệm đăng nhập thành công.
- Kiểm thử Chrome headless mô phỏng mất kết nối, đăng nhập từ nút trải nghiệm, lưu email từ phiên đã xác thực, đăng xuất, đăng nhập lại và xóa email đã lưu. Sau khi xóa, phiên hiện tại vẫn hợp lệ và tải lại trang giữ nguyên danh sách sau xóa.
- Controller/SQLite **PASS**, HTTP Development **155/155**, Production **13/13**, headless **23/23**. Đường Google của tài khoản đã lưu được xác minh ở bước tạo yêu cầu SSO. Luồng đăng nhập Google với tài khoản trường cần chạy trong môi trường có SSO.

## Bằng chứng lịch sử của các bản sửa LCMS ngày 21/11/2026

Theo kết quả đã chạy trên Windows, với .NET 10, SQLite tách biệt, Chrome hoặc Edge headless và ứng dụng WinForms/WebView2 thật.

| Kịch bản | Quan sát |
| --- | --- |
| Build Backend API và desktop | 0 lỗi, 0 cảnh báo cho mỗi dự án |
| Hồi quy | Controller/SQLite PASS, cú pháp 15/15 tệp JavaScript PASS |
| Production localhost | 12/12 HTTP PASS, publish Release vào thư mục sạch, khởi động với `Database__Path`, backup online, restore vào tệp khác và khởi động lại từ tệp đã khôi phục |
| Development và giao diện | 153/153 HTTP/assertion, 20/20 bước headless. Mở 11 khu vực giảng viên ở 390px và 1440px, xem đáp án và barem ngân hàng, kiểm tra luồng Ma trận CLO khi AI không chạy |
| Migration v2 | Trên bản sao `ictu_exam_gold.db`, giữ nguyên nội dung các câu hỏi, bổ sung snapshot cho đề cũ, `foreign_key_check` không có lỗi. Bộ controller kiểm tra chạy lặp, rollback và chặn phiên bản schema tương lai |
| AI tích hợp qua HTTP | Dịch vụ AI Python trong repository nhận tài liệu và trả ID để LCMS gọi sinh câu. Có lần ghi nhận trắc nghiệm đủ A–D và câu tự luận có barem do mô hình tạo. LCMS duyệt vào ngân hàng, lưu đề xuất điểm trước khi giảng viên xác nhận, sau đó sinh viên nhìn thấy điểm cuối và audit lưu thao tác |
| AI bị giới hạn yêu cầu | Quan sát nhà cung cấp trả HTTP 429 trong lần chạy lặp. Gợi ý điểm trống và bài giữ `PendingReview`. Không ghi nhận điểm heuristic là điểm do mô hình đề xuất |
| Windows/WebView2 | Đăng nhập bằng tài khoản thử có cookie, OTP cũ bị từ chối sau cấp lại, OTP mới vào được. Ở chế độ Monitoring, tải lại khi phòng đã đóng vẫn tiếp tục đúng phiên, giữ đáp án đã chọn, nộp và thấy điểm 10/10. API lịch sử xác nhận điểm đã lưu |

Lỗi hết giờ khi tải lại đã được tái hiện trên WebView2. Kiểm thử sau sửa xác nhận `expiresAtUtc` đọc từ SQLite luôn có chỉ dấu UTC và thời gian còn lại không thay đổi do múi giờ máy khách.

Lệnh tái hiện các luồng tách biệt có trong [Tests/README.md](Tests/README.md). **Tại thời điểm của bảng lịch sử này**, kết quả chưa bao phủ endpoint AI chính do thành viên vận hành, SSO/HTTPS của trường, kiểm thử Kiosk thao tác thật hoặc ứng dụng nộp file qua `ExamRoomSession`. **Bằng chứng T07–T09 bổ sung ngày 21/11/2026 phía trên đã xác minh nộp file qua ứng dụng WinForms/WebView2 trên localhost.** Môi trường headless chỉ kiểm thử các thao tác tự động ở kích thước đã nêu. Các bảng dưới đây lưu kết quả trước khi có bản sửa.

## 1. Điều kiện chạy và dữ liệu

- Môi trường chạy kiểm thử dùng .NET SDK tương thích dự án, Node.js cho JavaScript syntax và PowerShell cho HTTP smoke tests. Trình duyệt Chrome/Edge được dùng cho nhánh kiểm thử headless khi khả dụng.
- `Tests/BackendApiSmokeTests.csproj` sử dụng SQLite trong bộ nhớ, đối tượng controller/service và dữ liệu mô phỏng. Hai script `Tests/HttpSmoke.ps1` và `Tests/AuthenticatedDemoSmoke.ps1` publish ứng dụng tạm với dữ liệu SQLite riêng, sau đó dọn thư mục thử nghiệm.
- Các tình huống đã sử dụng tài khoản mô phỏng Admin/Lecturer/Student, học phần, lớp, bài học, câu MCQ/tự luận/code, bài ở nhà, bài trên lớp, lượt thi và bài nộp. Dữ liệu kiểm thử không phải dữ liệu người dùng của ICTU.
- Các tệp `backend_api/ictu_exam.db` và `backend_api/ictu_exam_gold.db` của workspace không được dùng làm nguồn ghi để chạy các smoke tests. Script HTTP Production kiểm tra chính middleware và chế độ Production của một bản publish tách biệt.
- Có một giới hạn kỹ thuật ở sandbox khi kết nối loopback `127.0.0.1`. Lần thử HTTP ban đầu trong sandbox bị từ chối do hạn chế kết nối localhost. Chạy lại trong môi trường được cấp quyền loopback đã **PASS**. Điều này không phải lỗi nghiệp vụ của API.

## 2. Lệnh tái hiện

Chạy ở thư mục gốc repository bằng PowerShell:

```powershell
dotnet restore backend_api/Tests/BackendApiSmokeTests.csproj
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore -v:q
dotnet build backend_api/backend_api.csproj --no-restore -v:q
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
Get-ChildItem backend_api/wwwroot/js -Filter '*.js' -File | ForEach-Object { node --check $_.FullName }
```

`HttpSmoke.ps1` yêu cầu quyền HTTP loopback. `AuthenticatedDemoSmoke.ps1` thêm nhánh kiểm thử trình duyệt headless khi có Chrome/Edge và Node.js. Xem `Tests/README.md` nếu môi trường cần cài NuGet packages hoặc điều chỉnh quyền chạy PowerShell.

## 3. Kết quả mong đợi và quan sát

| Mã | Đối tượng/kịch bản | Kỳ vọng | Quan sát 21/11/2026 | Trạng thái |
| --- | --- | --- | --- | --- |
| T-01 | Build `backend_api.csproj` | Compile thành công, không phát sinh lỗi | Build thành công, **0 lỗi, 0 cảnh báo** | **PASS** |
| T-02 | Kiểm tra cú pháp JavaScript giao diện | Mỗi tệp JS vượt qua `node --check` | **15 tệp JS** đều hợp lệ | **PASS** |
| T-03 | Controller / SQLite trong bộ nhớ | Quản trị, quyền, lớp, học liệu, bài thi và chấm điểm hoạt động trong kịch bản mô phỏng | Bộ `BackendApiSmokeTests` chạy hoàn tất | **PASS** |
| T-04 | HTTP Production với bản publish tạm | Middleware giữ API riêng tư, chặn demo login/mock SSO; trang tĩnh được phục vụ | **11/11 kiểm tra HTTP** | **PASS** |
| T-05 | HTTP Development có cookie và dữ liệu tạm | Đăng nhập, quyền theo nhiều vai trò/học phần/lớp, tạo/giao bài, chấm, tải tài liệu và dữ liệu lưu qua restart đúng | **153 kiểm tra** (gồm yêu cầu HTTP và xác nhận trạng thái/dữ liệu), bao gồm từ chối bài tập không có câu hỏi và các truy cập sai phạm vi | **PASS** |
| T-06 | Browser headless | Đăng nhập giảng viên/sinh viên và một phần thao tác trình soạn chính hoàn tất | **16 kiểm tra giao diện** | **PASS** |
| T-07 | Admin | Tạo/sửa tài khoản, phân quyền, phân công lớp, audit và bảo vệ Admin cuối cùng | Các ca tương ứng trong controller smoke/HTTP Development | **PASS trong phạm vi mô phỏng** |
| T-08 | Lesson revision/publication | Không ghi đè revision cũ, chỉ người thuộc lớp đọc revision đã công bố | Kiểm thử API/controller với tài khoản và lớp giả lập | **PASS trong phạm vi mô phỏng** |
| T-09 | OTP phòng thi | Cấp/cấp lại OTP, kiểm hạn, số lần thử, tiếp tục phiên, quyền ghi danh/IP | Kiểm thử nghiệp vụ liên quan tại controller | **PASS trong phạm vi mô phỏng** |
| T-10 | Nộp bài/chấm điểm | Kiểm tra thời hạn, 60 giây đệm, nộp trùng/đồng thời; AI lỗi → chờ chấm; điểm tổng nhất quán | Bộ controller và SQLite smoke gồm những trường hợp trên | **PASS trong phạm vi mô phỏng** |
| T-11 | Snapshot, audit, mở lại | Snapshot câu hỏi, điểm/phiên lịch sử, quản lý lượt mở lại đúng | Bộ smoke cho bài thi, bài tập và SQLite | **PASS trong phạm vi mô phỏng** |
| T-12 | SQLite backup/restore độc lập | Snapshot hợp lệ, khôi phục được, integrity check qua | Kiểm thử maintenance sử dụng SQLite tách biệt | **PASS trong phạm vi mô phỏng** |
| T-13 | AI độc lập qua mạng | Gọi primary/fallback thật, kiểm payload, đối chiếu kết quả sinh/chấm | Chưa chạy hợp đồng tích hợp với AI module của thành viên | **CHƯA XÁC MINH** |
| T-14 | Student desktop thật | Đăng nhập, nhận bài, OTP, kiosk, nộp và xem kết quả qua desktop | Tại thời điểm bảng lịch sử chưa có biên bản; xem **bằng chứng T07–T09 mới** phía trên cho Windows WebView2/Monitoring và nộp file. Kiosk thủ công/UAT vẫn chưa có biên bản. | **CHƯA XÁC MINH tại thời điểm ghi bảng** |
| T-15 | Staging/Production HTTPS và SSO trường | SSO thật, cookie HTTPS, khởi động lặp lại và truy cập ổn định | Chưa chạy trên môi trường ngoài máy phát triển | **CHƯA XÁC MINH** |
| T-16 | Thử tải thực tế và phục hồi triển khai | Nhiều sinh viên đồng thời qua HTTP, khôi phục trên staging, đo hiệu năng | Chưa có số liệu hoặc biên bản | **CHƯA XÁC MINH** |

**Cách diễn giải:** “PASS trong phạm vi mô phỏng” chỉ xác nhận nhánh logic và dữ liệu thử đã thực sự được kiểm tra. Nó không thay thế kiểm thử giữa các module do thành viên khác phát triển. Mục “CHƯA XÁC MINH” chưa có kết quả PASS hoặc FAIL để kết luận.

## 4. Fixture có phiên bản và truy vết kịch bản nghiệm thu

Fixture đang dùng là **`Tests/Fixtures/demo-v2.json`**, `id = LCMS-DEMO-2026-11-v2`, `schemaVersion = 1`, được đọc trực tiếp bởi `AuthenticatedDemoSmoke.ps1` và `BrowserDemoSmoke.mjs`. Fixture `demo-v1.json` được giữ trong cây mã nguồn làm việc để đối chiếu lịch sử. Script HTTP khởi chạy bản publish Development riêng với `ICTU_HTTP_SMOKE=1`, nhận dữ liệu nền từ seed Development của `Program.cs`, sau đó tạo dữ liệu bài đánh giá theo fixture. Mỗi lần chạy dùng thư mục và SQLite tạm được dọn sau kiểm thử. Fixture là **cấu hình kịch bản tổng hợp**, không phải bản sao dữ liệu SQLite có thể nhập vào Production.

| Thành phần trong fixture | Dữ liệu đã xác định | Phạm vi xác minh |
| --- | --- | --- |
| Danh tính mô phỏng | 3 lecturer (chủ học phần 1, chủ học phần 2, chưa phân công), 2 student, 1 email không tồn tại | Đăng nhập, cookie, vai trò, chủ sở hữu, cô lập danh tính và bài nộp |
| Học phần/lớp | 2 học phần (`subjectId = 1, 2`), 3 lớp (`courseClassId = 1, 2, 3`) | Hai lớp seed, lớp 3 được tạo bằng `POST /api/Lecturer/classes` trong SQLite tạm; kiểm quyền cùng học phần và khác học phần/lớp |
| Đề thi trên lớp | 3 đề cho học phần đầu: thường 40 phút/monitoring, 15 phút/kiosk, cuối kỳ 60 phút/kiosk; thêm 1 đề cho học phần thứ hai | Đề đóng trước khi mở, sinh OTP 6 chữ số, quyền mở phòng của đúng giảng viên và quyền xem của sinh viên ghi danh |
| Bài tập về nhà | 1 bài tự luận có ngưỡng đạt/làm lại, 1 bài kết hợp MCQ–tự luận–SQL, thêm 1 bài MCQ trong học phần thứ hai | Từ chối bài thiếu câu hỏi, tạo/giao, nộp/chấm/làm lại, riêng tư lịch sử bài nộp và giới hạn lớp |
| Tài liệu và rubric | 1 tài liệu `.txt` tổng hợp, 4 tiêu chí rubric | Tải lên, trích nội dung, sinh bản nháp, phê duyệt sau restart |
| Kỳ vọng | HTTP 400/`VALIDATION`, trạng thái Pending/Fail/Pass, số câu và OTP | Đối chiếu dữ liệu tạo/lưu thực tế |

Các bước được liên kết theo mã kịch bản trong fixture như sau. Một kịch bản có thể gồm nhiều yêu cầu HTTP, assertion và thao tác trình duyệt; vì vậy số lượng kịch bản không trùng số đếm kiểm tra.

| Kịch bản | Kỳ vọng theo fixture | Quan sát ngày 21/11/2026 | Trạng thái |
| --- | --- | --- | --- |
| `AUTH-01` | Email không tồn tại nhận 403, phiên lecturer/student và quyền sở hữu được kiểm soát | Đăng nhập/đọc cookie và từ chối truy cập chéo trong HTTP Development | **PASS** |
| `ASSESS-01` | 3 đề ban đầu đóng, khi mở cấp OTP 6 chữ số còn hạn | Kiểm tra trạng thái trước/sau mở và danh sách sinh viên của 3 đề | **PASS** |
| `HOME-01` | Bài chỉ có mô tả hoặc danh sách câu rỗng nhận 400 `VALIDATION` | Cả hai payload bị từ chối, luồng tạo bài có câu hỏi tiếp tục thành công | **PASS** |
| `HOME-02` | Bài nhiều câu được lưu, nộp và làm lại/chấm sau restart | Bài tự luận đi qua Pending → Fail → Pass; lịch sử 2 lượt còn sau restart, bài MCQ/tự luận/SQL được nộp qua browser | **PASS** |
| `RUBRIC-01` | Tạo 4 câu từ tài liệu/rubric, lưu và phê duyệt bản nháp sau restart | Bản nháp được tạo, phê duyệt sau khởi động lại; không được phê duyệt lần hai | **PASS** |
| `BROWSER-01` | Giảng viên xem/sửa MCQ A–D, đáp án đúng và hướng dẫn chấm tự luận | Trình soạn và bản nháp AI hiển thị các trường tương ứng trong Chrome headless | **PASS** |
| `BROWSER-02` | Sinh viên thấy 3 loại đề, nộp bài 3 loại câu và vào luồng OTP | Các mục đề/bài ở nhà hiển thị, nộp qua browser và vào workspace đề thường bằng OTP | **PASS** |
| `AUTH-02` | Giảng viên thứ hai chỉ thấy phạm vi của mình, giảng viên chưa phân công không có học phần; hai tài khoản sinh viên không mạo danh nhau | Đăng nhập nhiều tài khoản, đọc danh sách học phần/lớp; các yêu cầu vượt quyền bị từ chối, giảng viên đầu tạo được lớp thứ ba ở đúng học phần | **PASS** |
| `SCOPE-01` | Chỉ giảng viên phụ trách học phần 2/lớp 2 tạo được bài tập/đề thi và mở OTP | Tạo bài MCQ một câu và đề thi ở học phần 2; giảng viên học phần 1 bị từ chối khi tạo bài ở lớp 2 hoặc mở đề của người khác | **PASS** |
| `SCOPE-02` | Sinh viên ngoài lớp không xem được bài/đề lớp đó; bài nộp giữa các tài khoản tách biệt và lưu được sau restart | Kiểm tra quyền xem, lịch sử bài nộp của hai sinh viên và khả năng duy trì bài tập/đề thi sau khởi động lại server | **PASS** |

**Kết quả tổng hợp cùng lần chạy:** `AuthenticatedDemoSmoke.ps1` **153/153** kiểm tra HTTP và xác nhận dữ liệu **PASS**; `BrowserDemoSmoke.mjs` **16/16** bước kiểm tra trình duyệt **PASS**; `HttpSmoke.ps1` Production **11/11** **PASS**. Bản ghi này dựa trên working tree ngày 21/11/2026, chưa có mã commit riêng tương ứng. Các kịch bản này là smoke/integration trên localhost với tài khoản tổng hợp nhiều vai trò/học phần/lớp; chưa bao phủ AI độc lập, desktop thật, SSO/HTTPS staging hoặc đo tải.

Để mở rộng PI 4.2 khi có môi trường tích hợp, cần bổ sung tài liệu/bài học có nhiều revision, phúc khảo với lịch sử điểm trong fixture end-to-end, kịch bản đa người dùng đồng thời qua HTTP và bằng chứng trên staging. Các kiểm tra controller/SQLite đã có một phần logic tương ứng tại T-07–T-12. Đã bổ sung giảng viên ngoài phạm vi, sinh viên thứ hai, học phần thứ hai và lớp thứ ba trong fixture v2.

### Mẫu ghi nhận kiểm thử tích hợp

| Trường | Nội dung cần điền |
| --- | --- |
| Phiên bản và commit | Revision của `backend_api`, AI service, student desktop |
| URL/môi trường | Development localhost, staging, HTTPS và cấu hình endpoint |
| Dataset | Tên fixture và phiên bản, dữ liệu đã ẩn danh |
| Tên kịch bản | Ví dụ `AI-MCQ-01`, `DESKTOP-OTP-EXPIRED-01` |
| Kết quả mong đợi | Status HTTP, `code`, trạng thái lưu DB, màn hình cần thấy |
| Kết quả quan sát | Response đã loại thông tin nhạy cảm, ảnh/màn hình/log/timestamp |
| Kết luận | PASS/FAIL/BLOCKED, người thử, ngày thử, issue liên quan |

## 5. Danh sách nghiệm thu trên môi trường mục tiêu

1. **AI chính của thành viên:** xác nhận quyền truy cập, endpoint upload/generate/evaluate, UUID tài liệu và kiểu phản hồi cho từng tác vụ. Chạy lỗi dịch vụ, đối chiếu nguồn, chấm đề xuất và audit.
2. **Student desktop trên môi trường trường:** đã chạy localhost WinForms/WebView2 Monitoring cho cả luồng `Exam` và `ExamRoomSession` nộp file, chấm và xem kết quả (xem T07–T09). Cần tiếp tục kiểm thử SSO trường khi triển khai, tài nguyên đã xuất bản, Kiosk thao tác thực, video/log UAT và nộp file trên bản bàn giao/môi trường mục tiêu.
3. **Giảng viên nghiệm thu UX:** soạn đề có nhiều câu, thêm từ ngân hàng, sửa AI draft, tạo bài ở nhà và kiểm tra tại lớp, xem trước, duyệt điểm và xem báo cáo. Thử màn hình rộng/hẹp, bàn phím và trạng thái lỗi.
4. **Staging:** publish sạch, cấu hình secrets bên ngoài mã nguồn, HTTPS/SSO, cookie, SignalR xác thực, backup/restore trên bản sao, khởi động lại server và xác minh số liệu.
5. **Bảo vệ dữ liệu:** chạy các tình huống sai vai trò, bài chưa xuất bản, quyền sở hữu, thay đổi phiên bản/snapshot, nộp trùng/đồng thời và chấm điểm chính thức trên cùng môi trường tích hợp.

## 6. Quy tắc báo cáo kết quả

- Ghi trạng thái **CHƯA XÁC MINH** cho chức năng đã có mã nhưng chưa chạy trên thành phần thật. Chỉ chuyển thành PASS khi có kết quả đo và bằng chứng tương ứng.
- Không đưa dữ liệu cá nhân thật, token SSO, cookie phiên, OTP còn hạn hay thông tin bí mật vào log, ảnh hoặc repository.
- Khi demo các thành phần thay thế, ghi nhãn rõ **mock**, **fallback** hoặc **live service**. Lưu kết quả mong đợi và quan sát của từng trường hợp.
- Khi phát hiện FAIL, lưu yêu cầu tái hiện, dữ liệu đầu vào giả lập, lỗi trả về, ảnh/log, độ nghiêm trọng và thay đổi sửa lỗi. Kiểm thử lại sau sửa để có bằng chứng hồi quy.

**Nguồn kiểm tra:** `Tests/Program.cs`, `Tests/HttpSmoke.ps1`, `Tests/AuthenticatedDemoSmoke.ps1`, `Tests/README.md`, `DEMO_OPERATIONS.md`, `PROPOSAL_ALIGNMENT.md`, `INTEGRATION_CONTRACT.md`, Proposal H01.

## Kiểm thử hợp đồng & ngoại lệ ngày 14/12/2026

- **Lệnh chạy:** `dotnet run --project backend_api\Tests\BackendApiSmokeTests.csproj` -> **PASS (exit code 0)**, kết thúc bằng `All stage 6 index checks and stage 7 LCMS flow checks passed.`
- **Xác minh các kịch bản ngoại lệ & hợp đồng v1.0 trong `Tests/Program.cs`:**
  - **AI timeout -> PendingReview:** `AI: primary timeout routes to the configured local fallback` (**PASS**), `AI: timeouts from both engines leave grading pending` (**PASS**).
  - **Nộp bài trùng (Duplicate request):** `already-submitted MCQ exam cannot be resubmitted` (**PASS**), `C: simultaneous first homework submissions accept exactly one attempt` (**PASS**).
  - **Hết hạn OTP:** `OTP: expired codes reject new students` (**PASS**), `OTP: a valid in-progress session resumes after the join code expires` (**PASS**).
  - **Sai quyền lớp / sở hữu:** `student cannot query another student's classes` (**PASS**), `another student cannot submit exam session` (**PASS**), `A4: unrelated lecturer cannot view, grade, reopen, force-submit, or extend exam` (**PASS**).

## Kiểm thử Rubric Snapshot & Toàn vẹn dữ liệu (PI 2.1) ngày 14/12/2026

- **Build Release:** `dotnet build backend_api\backend_api.csproj -c Release --nologo -v q` -> **PASS (0 Warning, 0 Error)**.
- **Smoke Tests:** `dotnet run --project backend_api\Tests\BackendApiSmokeTests.csproj` -> **PASS (exit code 0)**.
- **Các ca kiểm thử mới bổ sung trong `Tests/Program.cs`:**
  - `ExamQuestion snapshot preserves frozen RubricCriterion items after live changes` (**PASS**)
  - `HomeAssignmentQuestion snapshot preserves frozen RubricCriterion items after live changes` (**PASS**)
  - `Legacy snapshot without RubricCriteria deserializes safely as empty list` (**PASS**)
