# Bảng Đối chiếu Phạm vi Đề tài Cá nhân (Bảo vệ Khóa luận)

> **Sinh viên thực hiện:** Dương Lê Thưởng (`DTC235340030`) — **Module 1: Hệ thống Backend API & LCMS Giảng viên / Quản trị viên**.

| Nhóm chức năng | Phạm vi Đề tài Cá nhân (Proposal H01) | Phạm vi Mở rộng (Nhóm tự bổ sung) | Phạm vi Thành viên khác |
| --- | --- | --- | --- |
| **Quản trị & Xác thực** | Đăng nhập SSO/mật khẩu, phân quyền `Admin` / `Lecturer` / `Student`, quản lý tài khoản & phân công lớp, `AdminAudit`. | Form đăng nhập mật khẩu demo, phân loại tab vai trò ở Admin, import danh sách sinh viên bằng Excel (`.xlsx`/`.csv`). | — |
| **Học liệu & Bài giảng** | Quản lý Học phần, Lớp học phần, upload Tài liệu, soạn Bài học & xuất bản theo phiên bản (`LessonRevision`, `PublishedRevisionId`). | Trích xuất nội dung PDF/DOCX/PPTX tự động để đẩy sang AI. | — |
| **Ngân hàng câu hỏi & Đề thi** | Ngân hàng câu tự luận cố định, Rubric tiêu chí, tạo Đề kiểm tra & Bài tập về nhà với **Snapshot bất biến** (`ExamQuestion`, `HomeAssignmentQuestion`). | Ma trận CLO/Bloom, câu hỏi trắc nghiệm A–D, câu hỏi lập trình/SQL, lọc trùng lặp ngữ nghĩa. | **Module 3 (Toản — AI Service):** Sinh bản nháp câu hỏi, sinh & kiểm tra Rubric AI, RAG hỏi đáp tài liệu. |
| **Tổ chức thi & Giám sát** | Mở/đóng ca thi, quản lý phiên làm bài (`ExamSession`), xử lý hết giờ & nộp bài. | OTP 6 chữ số (5/10/15 phút) + lịch sử OTP, phòng thi lập trình (`ExamRoomSession`), nhật ký chống gian lận SignalR. | **Module 2 (Kiên — Student Desktop):** Ứng dụng Windows/WebView2, chế độ Kiosk khóa màn hình, gửi sự kiện chống gian lận. |
| **Chấm điểm & Báo cáo** | Chấm thủ công, duyệt/chỉnh sửa gợi ý từ AI thành điểm `Final`, lưu vết `ExamSessionAudit`, sổ tiến độ & xuất CSV. | Phê duyệt lượt làm lại (`retake`), xét điều kiện dự thi (`EligibilityOverride`), báo cáo đạt chuẩn CLO. | **Module 3 (Toản — AI Service):** Chấm gợi ý bài tự luận/code theo Rubric AI. |
