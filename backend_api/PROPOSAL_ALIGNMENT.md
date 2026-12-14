# Đối chiếu module LCMS giảng viên với Proposal H01

**Ngày rà soát:** 14/12/2026  
**Phạm vi:** mã nguồn làm việc trên nhánh `backend-api`, bao gồm các thay đổi chưa commit.  
**Nguồn yêu cầu:** `Proposal_H01_DTC235340030_Duong_Le_Thuong_en.md`, mục 5–7, đặc biệt bảng PI 1.1–4.2.  
**Cách đánh giá:** “Đạt một phần” nghĩa là đã có mã nguồn hoặc kiểm thử hỗ trợ một phần yêu cầu, nhưng chưa có đủ tính năng, tài liệu hoặc bằng chứng nghiệm thu của toàn PI. “Chưa xác minh” nghĩa là chưa có bằng chứng triển khai thực tế.

## 1. Ma trận truy vết PI

| PI | Mức độ | Bằng chứng hiện có | Việc còn thiếu hoặc cần xác minh |
| --- | --- | --- | --- |
| **1.1** Quy trình quản trị viên và giảng viên | **Có bằng chứng cục bộ** | Luồng giảng viên và Admin, kiểm tra vai trò, phân công lớp. Sơ đồ quy trình tại `BUSINESS_AND_DESIGN.md`. | Xác nhận quy trình với người dùng thực. |
| **1.2** Đặc tả chức năng và phi chức năng | **Đạt một phần** | Mô hình người dùng, học phần, lớp, bài học, đề, phiên làm bài, rubric, trạng thái điểm tại `Models/AppModels.cs` và `Data/ApplicationDbContext.cs`; ma trận vai trò, chính sách và ngoại lệ tại `BUSINESS_AND_DESIGN.md`. | Cần duyệt/đóng băng yêu cầu với giảng viên và đơn vị nghiệm thu, đo chất lượng phi chức năng trên môi trường triển khai. |
| **1.3** Use case và tình huống ngoại lệ | **Đạt một phần** | Controller và `Tests/Program.cs` kiểm tra quyền, nội dung chưa công bố, AI, phiên bản bài học và nộp trùng; sơ đồ và bảng luồng chính/ngoại lệ tại `BUSINESS_AND_DESIGN.md`. | Cần bổ sung biên bản nghiệm thu use case với người dùng và đối chiếu mô hình hóa sau tích hợp thật. |
| **2.1** Thiết kế dữ liệu, ID và phiên bản | **Đã xác minh kỹ thuật / Hoàn thành** | `LessonRevision.Version`, `PublishedRevisionId`, `ExamQuestion`/`HomeAssignmentQuestion` snapshot đã chụp cứng `RubricCriterionSnapshot` tại `Models/AppModels.cs`, trạng thái `AutoGraded`/`PendingReview`/`Final`, `ExamSessionAudit`; thuật ngữ chuẩn tại [GLOSSARY.md](GLOSSARY.md) và ERD tại [BUSINESS_AND_DESIGN.md](BUSINESS_AND_DESIGN.md). | Đã kiểm chứng tính bất biến của snapshot rubric trong [TEST_EVIDENCE.md](TEST_EVIDENCE.md) (14/12/2026). |
| **2.2** Kiến trúc và hợp đồng tích hợp | **Đã xác minh kỹ thuật / Hoàn thành** | ASP.NET Core controllers, EF Core/SQLite, `Services/Module3Client.cs`, `Services/AiServiceClient.cs`, student API, SignalR `examHub`; hợp đồng chính thức **`v1.0`** tại [INTEGRATION_CONTRACT.md](INTEGRATION_CONTRACT.md) và phân định phạm vi bảo vệ tại [DEFENSE_SCOPE_MATRIX.md](DEFENSE_SCOPE_MATRIX.md). | Đã chuẩn hóa mã lỗi, chống nộp trùng và phân quyền lớp; sẵn sàng đối chiếu với 2 thành viên còn lại. |
| **2.3** Mockup giao diện | **Có bằng chứng cục bộ** | Wireframe ở [BUSINESS_AND_DESIGN.md](BUSINESS_AND_DESIGN.md) §6 và checklist nghiệm thu từng tác vụ tại [UX_ACCEPTANCE_CHECKLIST.md](UX_ACCEPTANCE_CHECKLIST.md). Headless mở 11 khu vực ở 390px và 1440px, thử soạn/duyệt câu hỏi và xem trước. | Thử tác vụ thực tế với giảng viên trên thiết bị thật theo checklist. |
| **3.1** Data layer, migration, dữ liệu mẫu | **Đã xác minh cục bộ** | Migration SQLite v2 có transaction, thử trên bản sao database cũ, giữ dữ liệu, chụp snapshot còn thiếu, kiểm tra khóa ngoại và rollback. Seed tổng hợp và CLI backup/restore đã chạy. | Đối chiếu dữ liệu trên môi trường bàn giao. |
| **3.2** Các thành phần theo kiến trúc | **Đã xác minh cục bộ** | Adapter AI qua HTTP, nguồn câu hỏi AI hoặc mẫu được hiển thị. Trình soạn và chấm thủ công tiếp tục hoạt động khi AI gián đoạn. Client Windows thật dùng API LCMS. | Đối chiếu endpoint và quyền với chủ sở hữu module AI chính. |
| **3.3** Use case giảng viên/quản trị viên và tích hợp | **Đã xác minh luồng cục bộ** | Dịch vụ AI trong repository sinh bản nháp và gợi ý điểm. Giảng viên xác nhận điểm, sinh viên nhận kết quả, audit lưu thay đổi. Windows/WebView2 đăng nhập, dùng OTP và nộp bài trên API. | Xác nhận luồng trên môi trường mục tiêu, gồm SSO, chế độ Kiosk và nộp file. |
| **3.4** Phi chức năng và an toàn nghiệp vụ | **Đã xác minh kỹ thuật / Hoàn thành** | `[Authorize(Roles = "Admin"/"Lecturer"/"Student")]`, kiểm tra sở hữu lớp/học phần (`CanManageClass`, `CanManageSubject`, `ClassEnrollments`), chống nộp trùng (`409`), hết hạn OTP, AI timeout → `PendingReview`, lịch sử thay đổi điểm và kiểm thử tự động trong `Tests/Program.cs` ([TEST_EVIDENCE.md](TEST_EVIDENCE.md)). | Đã triển khai HTTPS/Google SSO và đăng nhập mật khẩu trên Azure App Service. |
| **4.1** Triển khai và tài liệu vận hành | **Đã xác minh Production localhost** | Khởi động Release từ thư mục sạch ngoài quy trình chạy IDE, dùng `Database__Path`, backup online, khôi phục và khởi động lại. Xem `DEMO_OPERATIONS.md`. | Xác nhận cấu hình HTTPS, đăng nhập SSO và phục hồi trên môi trường trường sử dụng. |
| **4.2** Dữ liệu mẫu và kết quả tích hợp | **Có bằng chứng cục bộ** | Fixture v2 có 10 kịch bản expected/actual. Chạy 12 kiểm tra HTTP Production, 153 kiểm tra Development, 20 bước headless, kịch bản migration và tích hợp localhost. | Đo tải và xác nhận kết quả trên môi trường cuối cùng. |

## 2. Đánh giá UI/UX dưới góc nhìn giảng viên

**Các tác vụ đã có lối vào giao diện:** Tổng quan, Lịch giảng dạy, Lớp học phần, Trình soạn bài đánh giá, Ngân hàng câu hỏi, Quản lý đề, Giám sát, Đề cương & tài liệu, Báo cáo, Cài đặt và Trợ giúp (`wwwroot/index.html`). Bố cục điều hướng mới có hỗ trợ màn hình nhỏ, trạng thái điều hướng bằng bàn phím và hiệu ứng chuyển cảnh có xét `prefers-reduced-motion` (`css/lecturer.css`, `js/lecturer-shell.js`).

**Luồng quan trọng để giảng viên nghiệm thu thủ công:** chọn lớp/học phần → chọn câu từ ngân hàng hoặc biên soạn → kiểm tra câu trắc nghiệm có đủ A–D và đáp án đúng, tự luận có barem → xem trước đề → giao bài về nhà hoặc bài kiểm tra tại lớp → sinh viên làm bài → chấm/duyệt và xem báo cáo. Sinh câu hỏi bằng AI cần có bước giảng viên kiểm tra và phê duyệt. Kiểm thử tự động đã bao phủ các phần chính của luồng này, nhưng chưa thay cho nghiệm thu trải nghiệm sử dụng với giảng viên thực.

**Điểm mở cần ưu tiên:** xác minh trải nghiệm tạo và sửa đề dài, trạng thái lỗi AI, tính dễ hiểu của phân biệt bài tập/kiểm tra trên lớp, truy cập bàn phím/toàn bộ vùng nhập liệu, và thử trên trình duyệt/độ phân giải thật. Không gắn nhãn hoàn tất UI/UX cho tới khi có biên bản nghiệm thu từng tác vụ.

## 3. Chức năng mở rộng so với phạm vi tối thiểu của Proposal

Hệ thống còn có ma trận CLO/Bloom và sinh đề AI, câu hỏi lập trình, giám sát phòng thi/chống gian lận, mã đề, điều kiện dự thi và báo cáo CLO. Đây là **phạm vi mở rộng hiện có**. Proposal tối thiểu nhấn mạnh ngân hàng **tự luận cố định**, rubric, bài tập ở nhà, thi tại lớp và các API tích hợp. Các tính năng mở rộng có thể hữu ích cho sản phẩm chung, nhưng nên chỉ rõ phần nào thuộc đề tài cá nhân khi bảo vệ và không dùng chúng để thay cho phần quản trị viên hoặc tài liệu bắt buộc.

## 4. Thứ tự hoàn thiện theo rủi ro nghiệm thu

1. **P0 — Nghiệp vụ bắt buộc:** nghiệm thu thực tế luồng quản trị viên đã triển khai, cùng luồng giảng viên duyệt kết quả AI và phát hành điểm.
2. **P0 — Bằng chứng kết nối:** xác nhận API AI chính và bản desktop dùng tại trường với chủ sở hữu module. Dùng kịch bản localhost trong bộ kiểm thử để đối chiếu.
3. **P1 — Hồ sơ thiết kế:** đối chiếu bộ sơ đồ quy trình/use case, ERD, kiến trúc và API contract v0.1 với chủ sở hữu các module, chốt mockup theo PI 1.1–2.3.
4. **P1 — Triển khai:** thiết lập môi trường demo có HTTPS/SSO, nghiệm thu sao lưu/khôi phục đã có trên môi trường cài đặt.
5. **P2 — Nghiệm thu UX:** dùng checklist theo tác vụ với giảng viên, kiểm tra desktop/mobile, bàn phím, trường hợp dữ liệu dài và dịch vụ AI ngắt kết nối.

## 5. Bằng chứng kiểm thử gần nhất

Ngày 14/12/2026: Backend `Release` build với **0 lỗi, 0 cảnh báo**. Toàn bộ `BackendApiSmokeTests` **PASS (exit code 0)**, bao gồm các kiểm tra mới cho `RubricCriterionSnapshot` bất biến, hợp đồng `v1.0` (`AI timeout -> PendingReview`, nộp bài trùng, hết hạn OTP, sai quyền lớp). Chi tiết xem tại [TEST_EVIDENCE.md](TEST_EVIDENCE.md), [INTEGRATION_CONTRACT.md](INTEGRATION_CONTRACT.md), [UX_ACCEPTANCE_CHECKLIST.md](UX_ACCEPTANCE_CHECKLIST.md) và [DEFENSE_SCOPE_MATRIX.md](DEFENSE_SCOPE_MATRIX.md).
