# Glossary — ICTU Assessment & LCMS Domain

## Subject (Học phần)
Đơn vị môn học chính thức trong chương trình đào tạo (ví dụ: *Lập trình cơ bản*, *Cơ sở dữ liệu*). Một Học phần có thể có nhiều Lớp học phần và một kho Tài liệu học phần riêng.

## Course Class (Lớp học phần)
Một lớp học cụ thể của một Học phần trong một học kỳ, do một Giảng viên phụ trách và có danh sách Sinh viên ghi danh.

## Lesson & Lesson Revision (Bài học & Phiên bản bài học)
Nội dung giảng dạy thuộc một Lớp học phần. Mỗi lần Giảng viên lưu sẽ tạo ra một Phiên bản bài học bất biến mới (`Version`); Sinh viên chỉ nhìn thấy phiên bản đang được công bố (`PublishedRevision`).

## Academic Document (Tài liệu học phần)
Tệp học liệu (PDF, DOCX, PPTX, TXT) thuộc một Học phần, dùng để đính kèm vào Bài học hoặc làm ngữ cảnh cho AI sinh câu hỏi và barem.

## Question Bank (Ngân hàng câu hỏi)
Tập hợp các câu hỏi đã được Giảng viên soạn hoặc phê duyệt (trắc nghiệm A–D, tự luận, lập trình/SQL), gắn với Học phần, Chuẩn đầu ra (CLO) và mức độ Bloom.

## Exam & Assessment Snapshot (Đề kiểm tra & Bản chụp đề thi)
Bài đánh giá tại lớp (có thời lượng làm bài, mã OTP mở phòng, chế độ giám sát). Khi đề được tạo, danh sách câu hỏi và đáp án được chụp thành bản sao bất biến (`ExamQuestion` snapshot) để việc chỉnh sửa Ngân hàng câu hỏi sau này không làm thay đổi đề đã giao.

## Home Assignment & Home Submission (Bài tập về nhà & Bài nộp về nhà)
Bài tập tự học có hạn nộp, ngưỡng đạt tối thiểu và giới hạn số lần làm lại. Nội dung câu hỏi cũng được chụp bất biến (`HomeAssignmentQuestion` snapshot) khi giao bài.

## Student Code (Mã sinh viên)
Định danh nghiệp vụ duy nhất (chuẩn hóa chữ in hoa, ví dụ `DTC235340030`) dùng để liên kết Tài khoản người dùng (`UserAccount`), Hồ sơ sinh viên (`Student`), Ghi danh lớp (`ClassEnrollment`) và Phiên làm bài (`ExamSession`).

## AI Rubric, Rubric Criterion & Rubric Draft
- **AI Rubric**: Barem chấm điểm chi tiết (tiêu chí × mức điểm) do AI Module 3 sinh và Giảng viên phê duyệt để làm căn cứ chấm tự động/gợi ý điểm.
- **Rubric Criterion**: Tiêu chí chấm điểm thủ công gắn với bài kiểm tra tại lớp hoặc bài tập về nhà.
- **Rubric Draft**: Bản nháp câu hỏi do AI sinh từ tài liệu dựa trên danh sách tiêu chí, chờ Giảng viên chỉnh sửa và duyệt vào Ngân hàng câu hỏi.

## Exam Session & Audit (Phiên làm bài & Nhật ký kiểm toán)
Một lượt làm bài thực tế của Sinh viên trong một Đề kiểm tra. Mọi thay đổi điểm số, mở lại lượt thi, cấp/hủy OTP hoặc thao tác quản trị đều được ghi vết bất biến (`ExamSessionAudit`, `ExamOtpAudit`, `AdminAudit`).
