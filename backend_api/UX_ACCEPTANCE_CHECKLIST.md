# Checklist Nghiệm thu UX Giảng viên (PI 2.3)

> Căn cứ 4 wireframe tại `BUSINESS_AND_DESIGN.md` §6. Đánh dấu `[x]` khi giảng viên thực nghiệm trực tiếp trên trình duyệt (Desktop 1440px & Mobile 390px) đạt yêu cầu.

## 1. Wireframe 1 — Trình soạn Bài đánh giá (Exam & Homework Studio)
- [ ] Chọn **Học phần** và **Lớp học phần áp dụng**; chuyển đổi mượt giữa `Kiểm tra trên lớp` và `Bài tập về nhà`.
- [ ] Nhập **Tiêu đề**, **Hướng dẫn**, **Thời lượng / Hạn nộp** và **Ngưỡng đạt tối thiểu** không bị lỗi hiển thị.
- [ ] Soạn câu hỏi mới (MCQ A–D đủ đáp án đúng, Tự luận có barem/rubric) và chọn câu từ Ngân hàng câu hỏi.
- [ ] Sinh bản nháp câu hỏi từ AI (có hoặc không đính kèm tài liệu), chỉnh sửa và **Duyệt** trước khi lưu đề.
- [ ] Mở **Xem trước đề** kiểm tra bố cục, lưu đề thành công mà không mất dữ liệu đang soạn.

## 2. Wireframe 2 — Đề cương, Tài liệu & Bài giảng theo Phiên bản
- [ ] Tải lên tệp học liệu (`.pdf`, `.docx`, `.pptx`, `.txt`), thấy trạng thái trích xuất (`Đã trích xuất nội dung`) và nút **Tải xuống** / **Xóa**.
- [ ] Tạo bài học mới hoặc chọn bài học cũ, lưu phiên bản nháp (`LessonRevision`) không ghi đè bản đã xuất bản.
- [ ] Nhấn **Xuất bản cho sinh viên** và xác nhận sinh viên chỉ thấy phiên bản vừa xuất bản.

## 3. Wireframe 3 — Quản lý Ca thi, Phòng thi & OTP
- [ ] Mở phòng thi, chọn thời hạn OTP (5 / 10 / 15 phút) và nhận mã OTP 6 chữ số kèm đồng hồ đếm ngược.
- [ ] Cấp lại OTP mới khi phòng đang mở (mã cũ bị vô hiệu hóa ngay) và đóng phòng khi kết thúc.
- [ ] Kiểm tra danh sách sinh viên đang thi, cảnh báo gian lận và nhật ký cấp/đóng OTP.

## 4. Wireframe 4 — Chấm bài, Duyệt gợi ý AI & Sổ tiến độ
- [ ] Xem danh sách bài nộp theo lớp/ca thi; phân biệt rõ trạng thái `Chờ chấm`, `AI gợi ý`, và `Đã chốt (Final)`.
- [ ] Xem gợi ý điểm/rubric từ AI, chỉnh sửa điểm/nhận xét và bấm **Xác nhận điểm chính thức**.
- [ ] Duyệt yêu cầu làm lại bài tập về nhà (`approve-retake`) và xuất bảng điểm CSV / báo cáo CLO.
