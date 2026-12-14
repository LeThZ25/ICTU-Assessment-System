# Bàn giao LCMS cho đội Test và Dev

**Ngày chốt** 21/11/2026 · **Nhánh** `backend-api` · **Phạm vi** LCMS giảng viên, quản trị, API sinh viên, tích hợp AI và desktop. Biên bản dựa trên mã nguồn trong working tree. Khi nhận bàn giao, ghi mã commit hoặc mã bản build dùng để nghiệm thu.

## 1. Tiến độ ước tính

**78,8% theo checklist bàn giao 13 hạng mục của PLAN.md.** Đây là số ước tính có trọng số bằng nhau, dùng để theo dõi công việc. Mỗi hạng mục nhận 100% khi đủ bằng chứng cho phạm vi bàn giao cục bộ đã nêu, 75% khi luồng chính đã được kiểm thử nhưng còn điều kiện nghiệm thu cụ thể, 50% khi mới đủ một phần hồ sơ hoặc sản phẩm. Tổng hiện tại là `(3 × 100 + 9 × 75 + 1 × 50) ÷ 13 = 78,8%` sau khi làm tròn một chữ số.

**13/13 hạng mục có triển khai hoặc tài liệu và bằng chứng liên quan.** Mức 100% ở từng dòng áp dụng cho phạm vi mô tả trong bảng. Tỷ lệ trên là chỉ số bàn giao, còn điểm Proposal H01 phụ thuộc đánh giá 12 PI của đơn vị nghiệm thu. P1-07 về OTP là hạng mục nhóm bổ sung trong PLAN.md.

| Hạng mục | Tiến độ | Bằng chứng đã có | Điều kiện để chốt |
| --- | ---: | --- | --- |
| P0-01 · Quản trị | 75% | API và giao diện Admin, phân công giảng viên, kiểm tra quyền và audit | Chạy với Admin thực qua SSO trường |
| P0-02 · Chấm và công bố điểm | 75% | Tự luận nhận gợi ý AI, giảng viên xem barem, xác nhận điểm, sinh viên thấy kết quả và audit lưu thay đổi | Nghiệm thu với giảng viên và dịch vụ AI chính |
| P0-03 · Tích hợp AI và desktop | 75% | AI Python trong repository và WinForms/WebView2 đã trao đổi HTTP với LCMS trên localhost | Chốt hợp đồng với hai chủ module, chạy endpoint AI chính và bản desktop mục tiêu |
| P0-04 · Triển khai độc lập | 75% | Publish Release sạch, cấu hình `Database__Path`, backup online, restore, khởi động lại Production | Chạy lại trên staging HTTPS/SSO và xác nhận phục hồi |
| P1-01 · Bài học và tài nguyên | 100% | Kiểm tra revision, công bố, truy cập theo ghi danh và đọc đúng phiên bản trong phạm vi localhost | Xác nhận trải nghiệm với người dùng khi nghiệm thu chung |
| P1-02 · Ngân hàng câu hỏi | 75% | Xem đáp án A–D/barem, chọn loại bài, tạo nháp theo CLO và xem trước | Giảng viên thực hiện trọn luồng ngân hàng, soạn, giao bài và chấm |
| P1-03 · SQLite và migration | 100% | Migration v2 có transaction, thử rollback, dữ liệu cũ, snapshot và lỗi khóa ngoại lịch sử | Đối chiếu dữ liệu staging trước khi triển khai tại trường |
| P1-04 · Bảo mật và nhất quán | 75% | Kiểm thử quyền, audit, nộp trùng/đồng thời và phục hồi cục bộ | Chạy HTTPS, SignalR và tải đồng thời trên hạ tầng mục tiêu |
| P1-05 · Hồ sơ thiết kế | 75% | Use case, ERD, kiến trúc, wireframe và hợp đồng API | Chủ module cùng giảng viên xác nhận mô hình và kịch bản |
| P1-06 · Dữ liệu kiểm thử | 100% | Fixture tổng hợp v2 với 10 kịch bản, kết quả kỳ vọng và thực tế có thể chạy lại | Bổ sung dữ liệu và số liệu theo cấu hình staging |
| P1-07 · OTP phòng thi | 75% | Backend thử hết hạn và khóa. WebView2 thật thử cấp lại, khôi phục sau khi đóng phòng và nộp | Chạy Kiosk và luồng desktop nộp file `ExamRoomSession` |
| P2-01 · UI/UX giảng viên | 75% | Headless mở 11 khu vực ở 390px và 1440px, kiểm tra trình soạn và ngân hàng | Giảng viên thao tác trên thiết bị thật, gồm bộ đề dài, bàn phím và lỗi AI |
| P2-02 · Hướng dẫn và báo cáo | 50% | Có hướng dẫn sử dụng, vận hành và đối chiếu nội dung Chương 1–4 | Hoàn thiện báo cáo theo mẫu chính thức của trường |

## 2. Những thay đổi đã thực hiện

| Nhóm | Thay đổi và kết quả | Điểm vào mã nguồn |
| --- | --- | --- |
| AI và Ma trận CLO | Kiểm tra dữ liệu trắc nghiệm có đủ bốn phương án phân biệt và khóa đáp án, tự luận có barem. Bản nháp hiển thị nguồn AI hoặc mẫu và báo số câu thực trả. Phê duyệt kiểm tra lại dữ liệu trước khi lưu ngân hàng. Adapter kiểm tra ID tài liệu và ngừng tạo UUID giả cho luồng chấm/hỏi đáp. Hỏi đáp sinh viên đi qua API LCMS theo phiên. | [AiServiceClient.cs](Services/AiServiceClient.cs), [LecturerController.cs](Controllers/LecturerController.cs), [studio-creator.js](wwwroot/js/studio-creator.js), [dịch vụ AI](../ai_service/app) |
| Chấm và công bố | Tách điểm đề xuất, barem, điểm chính thức và lịch sử. Phản hồi thiếu điểm, điểm ngoài thang hoặc điểm heuristic để bài ở `PendingReview`. Đã thử luồng AI gợi ý, giảng viên xác nhận và sinh viên đọc điểm cuối. | [StudentController.cs](Controllers/StudentController.cs), [LecturerController.cs](Controllers/LecturerController.cs), [reports.js](wwwroot/js/reports.js) |
| OTP và khôi phục lượt thi | API trả `canResume` cho lượt còn hạn kể cả khi phòng đóng. WebView2 khôi phục bản nháp, giữ thời hạn máy chủ và tiếp tục thi. Sửa lỗi SQLite đọc lại giờ thiếu UTC khiến trình duyệt báo hết giờ sai. | [StudentController.cs](Controllers/StudentController.cs), [ApplicationDbContext.cs](Data/ApplicationDbContext.cs), [student_web.html](wwwroot/student_web.html) |
| SQLite và Production | Tách migration v2 khỏi luồng khởi động cũ, ghi phiên bản trong cùng transaction, kiểm tra schema và bổ sung snapshot. Snapshot bổ sung cho bản ghi cũ lấy nội dung còn lưu tại thời điểm nâng cấp. Bản Release có đường dẫn SQLite cấu hình độc lập và lệnh backup/restore. | [SqliteSchemaVersioning.cs](Data/SqliteSchemaVersioning.cs), [Migrations](Data/Migrations), [Program.cs](Program.cs), [DEMO_OPERATIONS.md](DEMO_OPERATIONS.md) |
| Sự cố đăng nhập | Tái hiện `Failed to fetch` trên bản sao SQLite Development. Backend dừng khi migration gặp 4 lượt thi cũ trỏ tới đề đã bị xóa. Đã giữ bốn lượt cũ, tiếp tục bắt lỗi khóa ngoại mới, sao lưu DB đang dùng, khởi động lại và xác minh cả ba tài khoản demo trên localhost. Cổng hiện đưa hướng dẫn và nút kiểm tra kết nối khi API không tới được. | [SqliteSchemaVersioning.cs](Data/SqliteSchemaVersioning.cs), [AuthController.cs](Controllers/AuthController.cs), [auth.js](wwwroot/js/auth.js) |
| Đăng nhập nhanh | Sau khi xác nhận phiên, trình duyệt lưu email và phương thức đăng nhập. Có thể chọn lại hoặc xóa từng mục. Tải lại trang giữ kết quả xóa. Tài khoản Google dùng đăng nhập SSO có gợi ý email. Ba tài khoản trải nghiệm được tải từ API Development localhost. | [index.html](wwwroot/index.html), [auth.js](wwwroot/js/auth.js), [AuthController.cs](Controllers/AuthController.cs) |
| UI và hồ sơ | Thêm xem đáp án/barem trong ngân hàng, kiểm tra 11 khu vực điều hướng và các bước trình soạn. Cập nhật sử dụng, thiết kế, vận hành, hợp đồng tích hợp và bằng chứng kiểm thử. | [question-bank.js](wwwroot/js/question-bank.js), [USER_GUIDE.md](USER_GUIDE.md), [BUSINESS_AND_DESIGN.md](BUSINESS_AND_DESIGN.md), [INTEGRATION_CONTRACT.md](INTEGRATION_CONTRACT.md) |

## 3. Kết quả kiểm thử

| Bộ kiểm thử | Kết quả gần nhất | Phạm vi |
| --- | --- | --- |
| Build backend và desktop | 0 lỗi, 0 cảnh báo | Bản sửa tích hợp LCMS trên Windows và .NET 10 |
| Controller và SQLite | PASS | Phân quyền, migration, khóa ngoại lịch sử, OTP, chấm, audit và tạo yêu cầu SSO |
| Cú pháp JavaScript | 15/15 PASS | Toàn bộ file giao diện ở lượt kiểm thử LCMS, sau đó chạy lại các script đăng nhập đã sửa |
| HTTP Development | 155/155 PASS | Kiểm tra HTTP/xác nhận dữ liệu, phiên demo, quyền và lưu qua restart |
| HTTP Production localhost | 13/13 PASS | Release sạch, backup/restore, quyền mặc định và chặn danh sách demo |
| Trình duyệt headless | 23/23 PASS | Điều hướng, trình soạn, đăng nhập, mô phỏng mất kết nối, lưu/xóa tài khoản |
| AI và Windows thật | PASS trên localhost | AI trong repo sinh câu và gợi ý điểm. Có lần upstream trả 429, bài giữ chờ chấm. Windows Monitoring thử OTP, khôi phục bản nháp, nộp và đọc kết quả 10/10 |

Các tỷ lệ PASS trong bảng phản ánh bộ ca đã chạy. Đội Test dùng [TEST_EVIDENCE.md](TEST_EVIDENCE.md) để đối chiếu lượt chạy, và [PROPOSAL_ALIGNMENT.md](PROPOSAL_ALIGNMENT.md) để kiểm theo từng PI.

## 4. Chạy lại trên bản build bàn giao

Từ gốc repository, dùng PowerShell với .NET 10 và Node.js. Chrome hoặc Edge cần cho nhánh headless. Thiết lập Python theo `ai_service/requirements.txt`, WebView2 Runtime và mô hình AI được phép nhận dữ liệu tổng hợp khi chạy tích hợp.

```powershell
dotnet restore backend_api/Tests/BackendApiSmokeTests.csproj
dotnet restore student_desktop_app/student_desktop_app.csproj
dotnet run --project backend_api/Tests/BackendApiSmokeTests.csproj --no-restore
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
python backend_api/Tests/ModuleIntegrationSmoke.py --ai --desktop --legacy-db backend_api/ictu_exam_gold.db
```

Các smoke test HTTP dùng bản publish và SQLite tách biệt. Tùy chọn `--legacy-db` tạo bản sao từ nguồn mở ở chế độ chỉ đọc. Có thể chạy riêng `--ai` và `--desktop` khi hạ tầng AI tạm thời giới hạn yêu cầu. Xem [Tests/README.md](Tests/README.md) để biết cách tái hiện.

## 5. Việc bàn giao cho Test và Dev

| Ưu tiên | Kịch bản cần chốt | Kết quả mong đợi | Đầu mối |
| --- | --- | --- | --- |
| P0 | SSO Google trường qua HTTPS, người có quyền, người sai vai trò hoặc bị vô hiệu hóa, đăng xuất rồi chọn email đã lưu | Phiên và quyền đúng theo tài khoản thực. Tài khoản lưu khởi tạo yêu cầu SSO mới. Production ẩn và từ chối demo | Test, Dev xác thực, quản trị SSO |
| P0 | Endpoint AI chính với upload, ID tài liệu, sinh câu, gợi ý điểm, lỗi 429/timeout và xác nhận điểm | Câu đủ cấu trúc, nguồn rõ, điểm đề xuất tách khỏi điểm chính thức, lỗi AI giữ chờ chấm | Test, Dev LCMS, chủ module AI |
| P0 | Release staging chạy lặp, backup online, restore vào bản sao và khởi động lại | Cấu hình HTTPS, đường dẫn SQLite và dữ liệu đối chiếu được | Dev triển khai, Test |
| P1 | Desktop Kiosk, OTP hết hạn/cấp lại, tiếp tục lượt, nộp trùng và luồng nộp file | Máy chủ giữ đúng phiên và thời hạn. Phân biệt luồng `Exam` và `ExamRoomSession` | Test, chủ module desktop |
| P1 | Tải đồng thời, SignalR xác thực, phân quyền và dữ liệu cũ trên staging | Ghi số người dùng đồng thời, lỗi, độ trễ, số lượt và số bản ghi sau thử tải | Test, Dev backend |
| P2 | Giảng viên làm trọn tác vụ trên thiết bị thật và đối chiếu báo cáo theo mẫu trường | Có biên bản thao tác, danh sách lỗi, bản báo cáo và người duyệt | Test, giảng viên, nhóm hồ sơ |

Mỗi lỗi phát sinh nên ghi bản build, môi trường, vai trò, mã ca, bước tái hiện, kết quả mong đợi/thực tế và độ ảnh hưởng. Dùng dữ liệu tổng hợp trong log và ảnh, che cookie, token, OTP còn hạn và thông tin cá nhân. Sau sửa, ghi bản build và kết quả chạy lại trước khi cập nhật tỷ lệ.
