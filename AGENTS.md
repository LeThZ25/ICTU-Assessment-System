# ICTU Assessment System — hướng dẫn cho các phiên làm việc

Review tĩnh ngày 18/12/2026. Đây là bản đồ tiếp nhận, không phải chứng nhận nghiệm thu hoặc kiểm toán toàn bộ từng dòng. Đọc và kiểm tra mã hiện tại trước khi thay đổi; không suy diễn các số PASS lịch sử thành kết quả vừa chạy.

## Nguồn sự thật

- Khái niệm: [GLOSSARY](backend_api/GLOSSARY.md).
- Nghiệp vụ và thiết kế: [BUSINESS_AND_DESIGN](backend_api/BUSINESS_AND_DESIGN.md).
- Interface tích hợp: [INTEGRATION_CONTRACT](backend_api/INTEGRATION_CONTRACT.md).
- Phạm vi Proposal và giới hạn nghiệm thu: [PROPOSAL_ALIGNMENT](backend_api/PROPOSAL_ALIGNMENT.md).
- Vận hành: [DEMO_OPERATIONS](backend_api/DEMO_OPERATIONS.md).
- Kiểm thử: [Tests/README](backend_api/Tests/README.md), [TEST_EVIDENCE](backend_api/TEST_EVIDENCE.md).

Mỗi fact nên có một home trong các tài liệu trên. Hướng dẫn này dẫn đường, không thay thế contract. Khi mã và tài liệu bất đồng, báo rõ bất đồng trước khi cập nhật cả hai.

## Bản đồ kiến trúc

Web vanilla JS và desktop WinForms gọi ASP.NET Core bằng cookie. Backend sở hữu phân quyền, ghi danh, lịch thi, hạn nộp, điểm, SQLite và audit. SignalR phát thông tin giám sát. Backend gọi AI qua HTTP: IAiServiceClient có primary/fallback; IModule3Client phục vụ matrix, rubric, grading và RAG. ai_service là implementation dự phòng; module3-ai-agent là implementation AI chính được render.yaml triển khai. Không đánh đồng hai module AI hoặc coi ID tài liệu của chúng là ID LCMS.

Module nghiệp vụ chính nằm trong các partial LecturerController, StudentController và AdminController. Interface gồm cả quyền, trạng thái, lỗi, snapshot, thời hạn và thời gian chạy, không chỉ route/DTO. IAiServiceClient và IModule3Client là các seam đang được dùng; ưu tiên tăng locality bằng quy tắc dùng chung, không thêm adapter chỉ để chuyển tiếp.

Luồng: Admin cấp tài khoản/phân công → Lecturer soạn lesson revision và câu hỏi → duyệt → tạo assessment với snapshot → Student ghi danh truy cập nội dung đã công bố → gia nhập/nộp theo phiên và hạn máy chủ → chấm/duyệt → công bố và audit.

## Các ràng buộc phải giữ

- Kiểm tra role tại middleware và quyền sở hữu/ghi danh tại mỗi thao tác. Lấy email, StudentCode, role từ phiên xác thực; không tin client tự khai. Admin không tự đồng nghĩa Lecturer.
- ExamSession là lượt làm đề; ExamRoomSession là phòng/phiên LCMS cho luồng bài nộp riêng. Không thay thế ID của hai loại cho nhau.
- OTP hết hạn cho phép gia nhập và hạn nộp là hai ràng buộc khác nhau. UTC do máy chủ quyết định. Giữ các kiểm tra đồng thời, transaction, cập nhật có điều kiện và từ chối nộp trùng.
- Khi giao đề/bài tập, capture nội dung câu hỏi, đáp án và rubric vào ExamQuestion/HomeAssignmentQuestion. Các đường đọc/chấm phải sử dụng snapshot. Không cập nhật ngân hàng rồi vô tình sửa bài đã giao.
- LessonRevision là phiên bản mới; Student chỉ đọc PublishedRevision trong lớp được phép. Không sửa trực tiếp revision đã công bố.
- Rubric AI phê duyệt, barem text của câu hỏi và RubricCriterionSnapshot là các khái niệm riêng. Không tuyên bố mọi rubric AI đã được snapshot: HomeworkAiGrader hiện chọn rubric Approved mới nhất lúc chấm. Muốn cố định rubric phải thiết kế liên kết phiên bản rõ ràng.
- AI là nguồn bản nháp/gợi ý; giữ nguồn, cảnh báo thiếu câu, trạng thái lỗi và quyền xác nhận điểm. Không biến lỗi AI thành câu mẫu hoặc điểm chính thức âm thầm.
- Không đưa đáp án/barem hoặc bài người khác ra DTO Student. Audit phải giữ danh tính người thao tác và lịch sử sửa điểm.
- SQLite migration hiện là SqliteSchemaVersioning và SQL nhúng, không mặc định là EF Core migrations tiêu chuẩn. Xem phiên bản thực trước khi nâng schema. Không thử migration/restore trên DB thật để kiểm tra.
- Hàng đợi và giới hạn trong process không phải trạng thái dùng chung giữa các replica. Không scale nhiều instance nếu chưa xử lý SQLite/storage/queue/Data Protection và điều phối chấm.

## Điểm cần xử lý sau review

1. SqliteSchemaVersioning.Migrate gọi RecoverMissingRubricKeyPoints; helper có thể capture lại ExamQuestion.SnapshotJson từ ngân hàng. Trước sửa phải phân biệt backfill snapshot trống với ghi đè snapshot đã tồn tại, đặc biệt đề đã có bài nộp.
2. HomeworkAiGradingQueue dùng bounded Channel DropWrite; worker chỉ phục hồi Take(500) một lần khi khởi động. Cần kiểm tra mất việc khi queue đầy/restart và có cơ chế polling/persisted claim trước khi tăng tải.
3. HomeworkAiGrader chọn rubric Approved mới nhất khi chấm. Đổi rubric trong lúc bài chờ có thể làm các bài cùng đợt dùng thang khác nhau. Cần cố định phiên bản và ghi dấu nguồn chấm.
4. Matrix/rubric có nhiều HTTP call tuần tự trong request; timeout từng call không phải deadline tổng. Với AI chậm, request có thể kéo dài vượt thời gian proxy. Hướng xử lý là giới hạn tổng thời gian hoặc job nền có trạng thái và hủy.
5. Contract tuyên bố mọi lỗi có success/code/message, nhưng exception handler Program.cs chỉ có success/message và vẫn có action trả Forbid()/NotFound() không envelope. Cần chuẩn hóa có kiểm thử HTTP thật.
6. Frontend dùng global state và nhiều module cùng thao tác DOM. Khi đổi scope trong lúc fetch, giữ request version/scope guard; không render dữ liệu cũ vào môn/lớp mới.

## Làm việc và xác minh

- Kiểm tra git status trước sửa; giữ nguyên thay đổi đang có. Không sửa code khi người dùng yêu cầu review-only.
- Đọc đường gọi hoàn chỉnh, xác nhận tình huống lỗi rồi sửa nhỏ nhất. Kiểm thử qua interface thực; test controller trực tiếp không chứng minh middleware, cookie hoặc CORS hoạt động.
- Chạy backend smoke theo Tests/README; HTTP smoke publish và dùng DB tạm; browser regression có thể giả lập AI. Phân biệt rõ các tầng bằng chứng.
- Khi sửa snapshot, quyền, deadline, migration hoặc nộp đồng thời: phải có regression cho bất biến liên quan.
- Quick start cho từng mode thuộc README/hướng dẫn vận hành; hướng dẫn tác vụ thuộc Guide; contract route/DTO thuộc Reference. Không sao chép trạng thái nghiệm thu sang nhiều tài liệu.
- Không commit credentials, cookies, client secrets hoặc log nội dung nhạy cảm. Kiểm tra tài nguyên deploy và configuration bằng tên khóa, không in giá trị bí mật.

## Giới hạn review này

Không chạy build, tests, migration hoặc gọi Azure/Render trong lượt review. Đã đọc bản đồ tài liệu, các đoạn trọng yếu snapshot/migration, auth/route/state, queue và AI; chưa đọc toàn bộ từng dòng controller, desktop, mọi script hoặc implementation provider của module3. Các giả định tải là một backend và nhiều sinh viên nộp đồng thời trong phòng máy; chưa có số liệu benchmark production.
