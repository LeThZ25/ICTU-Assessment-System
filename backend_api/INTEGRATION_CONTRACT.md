# Hợp đồng tích hợp LCMS – AI – ứng dụng sinh viên

**Phiên bản chính thức:** `v1.0`, cập nhật ngày 14/12/2026 (nâng cấp từ bản dự thảo `v0.1`). **Tình trạng:** Đã rà soát và đồng bộ với mã nguồn `backend_api`, `module3-ai-agent` (AI Service) và `student_desktop_app` (Student Desktop). Bằng chứng chạy kiểm thử được cập nhật trong [biên bản kiểm thử](TEST_EVIDENCE.md).

## 1. Phạm vi và quy tắc chung

- LCMS (`ASP.NET Core`, `EF Core/SQLite`) sở hữu người dùng, lớp học phần, nội dung đã xuất bản, ngân hàng câu hỏi, bài đánh giá, lượt làm bài, kết quả và nhật ký. AI service xử lý tác vụ sinh câu hỏi, gợi ý chấm và hỏi đáp. Ứng dụng sinh viên tiêu thụ API của LCMS.
- Base URL khi chạy demo trên máy phát triển là `http://localhost:5000`. Các route API bắt đầu bằng `/api/`. Đây là HTTP localhost dành cho demo. Khi triển khai Production cần HTTPS, cấu hình SSO và cookie phù hợp.
- Người dùng đăng nhập thông qua `/api/Auth/…`; LCMS dùng cookie phiên đăng nhập và kiểm tra vai trò `Admin`, `Lecturer`, `Student` cùng quyền sở hữu lớp/bài. Client HTTP cần gửi cookie phiên trong các yêu cầu tiếp theo. Không tin dữ liệu `studentCode`, email hoặc vai trò do client tự khai nếu trái với phiên đã đăng nhập.
- Các ID số trong API LCMS như `classId`, `subjectId`, `examId`, `sessionId` là ID của LCMS. `document_id` của AI service là tham chiếu bên ngoài, cần lưu hoặc ánh xạ riêng. Mọi mốc `*Utc` là UTC. Client hiển thị thời gian địa phương nhưng thời hạn thi do máy chủ quyết định.
- **Chuẩn hóa mã lỗi (v1.0):** Mọi phản hồi lỗi nghiệp vụ từ LCMS đều dùng cấu trúc `{ "success": false, "code": "ERROR_CODE", "message": "..." }` với HTTP status chuẩn: `400` (`VALIDATION`), `401` (chưa đăng nhập), `403` (`FORBIDDEN` — sai vai trò hoặc không sở hữu lớp/học phần), `404` (`NOT_FOUND`), `409` (`CONFLICT` / `SESSION_EXPIRED` / `SCORE_LOCKED` — xung đột hoặc nộp trùng), `429` (giới hạn tần suất), `503`/`504` (`AI_UNAVAILABLE` / `AI_TIMEOUT`).
- **Chống nộp trùng & kiểm tra quyền sở hữu lớp (v1.0):**
  - Mọi thao tác `POST` có side-effect (`submit-exam`, `home-assignments/{id}/submit`, `home-submissions/{id}/grade`, `approve-retake`, `code-submissions/{id}/confirm`) đều được bảo vệ bằng transaction + unique index ở tầng SQLite/EF Core và trả `409` nếu gửi trùng. Client chỉ retry `GET`, không tự động retry `POST` khi chưa kiểm tra trạng thái.
  - Mọi endpoint giảng viên/sinh viên đều kiểm tra quyền sở hữu lớp (`CanManageClass`, `CanManageSubject`, `ClassEnrollments`) tại server và trả `403` nếu truy cập trái phạm vi.

## 2. Xác thực và quản trị

| Method + route | Vai trò | Mô tả / payload chính |
| --- | --- | --- |
| `GET /api/Auth/session` | Phiên hiện tại | Kiểm tra tình trạng đăng nhập. |
| `POST /api/Auth/logout` | Đã đăng nhập | Kết thúc phiên. |
| `POST /api/Auth/login` | Demo Development localhost | Đăng nhập mô phỏng; Production vô hiệu. |
| `GET /api/Auth/sso/{provider}` | Trình duyệt | Bắt đầu luồng SSO nếu provider được cấu hình. |
| `GET /api/admin/users` | Admin | Danh sách tài khoản. |
| `POST /api/admin/users` | Admin | Thêm tài khoản dùng `AdminUserDto`. |
| `PUT /api/admin/users/{id}` | Admin | Sửa tài khoản/trạng thái/vai trò. |
| `GET /api/admin/classes` | Admin | Danh sách lớp để phân công. |
| `PUT /api/admin/classes/{id}/lecturer` | Admin | `{ "lecturerUserId": 3 }`. |
| `GET /api/admin/audit` | Admin | Nhật ký thay đổi quyền/tài khoản/phân công. |

`AdminUserDto` có các thuộc tính `email`, `fullName`, `role`, `studentCode?`, `department?`, `title?`, `isActive`. API quản trị kiểm tra quyền tại server. Các tài khoản giả lập trong Development không chứng minh đăng nhập SSO của trường đã hoạt động.

## 3. Nội dung học phần và công bố bài học

| Method + route | Vai trò | Hợp đồng |
| --- | --- | --- |
| `GET /api/Lecturer/subjects`, `GET /api/Lecturer/classes` | Lecturer | Học phần và lớp theo phạm vi giảng viên. |
| `GET /api/Lecturer/classes/{classId}/lessons` | Lecturer | Bài học và revision của lớp được phép quản lý. |
| `POST /api/Lecturer/classes/{classId}/lessons` | Lecturer | `SaveLessonDto` để tạo bài học. |
| `POST /api/Lecturer/lessons/{lessonId}/revisions` | Lecturer | `SaveLessonDto` để thêm revision, có `baseVersion` kiểm tra ghi đè phiên bản cũ. |
| `POST /api/Lecturer/lessons/{lessonId}/publish` | Lecturer | `{ "revisionId": 12 }`; chỉ revision hợp lệ được công bố. |
| `GET /api/Lecturer/subjects/{id}/documents` | Lecturer | Xem tài liệu học phần đã tải lên. |
| `GET /api/Lecturer/subjects/{subjectId}/documents/{documentId}/download` | Lecturer | Tải tài liệu trong phạm vi học phần. |
| `POST /api/Lecturer/upload-subject-document` | Lecturer | Tải tài liệu lên học phần. |
| `GET /api/Student/classes/{classId}/lessons` | Student | Chỉ nội dung đã xuất bản thuộc lớp ghi danh. |
| `GET /api/Student/classes/{classId}/lessons/{lessonId}/resource` | Student | Đọc tài nguyên của revision được phép. |

`SaveLessonDto` dùng `title`, `content`, `academicDocumentId?`, `baseVersion`. Khi sửa bài học, client lấy revision hiện tại và chuyển `baseVersion`; trường hợp xung đột cần tải lại bản mới rồi để giảng viên quyết định. Tài liệu chưa xuất bản không được lộ qua endpoint sinh viên.

## 4. Tạo câu hỏi, giao bài và chấm điểm

| Method + route | Vai trò | Ý nghĩa |
| --- | --- | --- |
| `GET /api/Lecturer/questions`, `GET /api/Lecturer/question-bank-grouped` | Lecturer | Ngân hàng câu hỏi theo học phần/lớp. |
| `POST /api/Lecturer/create-question` | Lecturer | Câu thủ công có `type` = `mcq`/`essay`/`code`, `questionText`, A–D, `correctOption`, `keyPoints`… tùy loại. |
| `POST /api/Lecturer/generate-questions` | Lecturer | Sinh bản nháp qua AI service. |
| `POST /api/Lecturer/approve-questions` | Lecturer | Duyệt câu AI trước khi đưa vào ngân hàng. |
| `POST /api/Lecturer/generate-studio-document-questions` | Lecturer | Sinh câu theo tài liệu/tiêu chí trong trình soạn. |
| `POST /api/Lecturer/generate-rubric-questions`, `POST /api/Lecturer/approve-rubric-draft` | Lecturer | Tạo/duyệt câu có rubric. |
| `POST /api/Lecturer/create-exam`, `POST /api/Lecturer/create-exam-from-matrix` | Lecturer | Lưu đề thi từ câu hỏi đã chọn hoặc ma trận CLO. |
| `GET /api/Lecturer/exams/{id}/preview` | Lecturer | Xem trước đề. |
| `POST /api/Lecturer/classes/{classId}/home-assignments` | Lecturer | Tạo bài ở nhà có chính sách và danh sách câu hỏi. |
| `GET /api/Student/classes/{classId}/home-assignments` | Student | Các bài ở nhà của lớp ghi danh. |
| `POST /api/Student/home-assignments/{id}/submit` | Student | Nộp bài ở nhà. |
| `POST /api/Student/home-assignments/{id}/request-retake` | Student | Xin làm lại theo quy tắc bài tập. |
| `GET /api/Lecturer/home-assignments/{id}/submissions` | Lecturer | Bài nộp của lớp. |
| `POST /api/Lecturer/home-submissions/{id}/grade` | Lecturer | Xác nhận điểm và ghi chú. |
| `POST /api/Lecturer/home-submissions/{id}/approve-retake` | Lecturer | Duyệt lượt làm lại. |

Tạo đề (`CreateExamDto`) có `subjectId`, `courseClassId?`, `title`, `durationMinutes`, `examMode`, `isFinalExam`, `questionIds?`, `newQuestions?`, `questionOrder?`. Tạo bài ở nhà (`CreateHomeAssignmentDto`) có `title`, `description?`, `format` (`Quiz`, `ShortAnswer`, `AIOralInterview`), `deadlineUtc`, `passThreshold`, `maxRetakeCount`, `isActive`, `questionIds?`, `newQuestions?`, `questionOrder?`. Backend yêu cầu ít nhất một câu hỏi hợp lệ để tạo bài ở nhà và trả HTTP 400/`VALIDATION` nếu thiếu câu hỏi.

**Dạng câu hỏi:** trắc nghiệm cần 4 lựa chọn `optionA`–`optionD` và `correctOption`; tự luận có `keyPoints`/rubric để giảng viên đối chiếu khi chấm. Đề và bài tập lưu snapshot nội dung câu hỏi ở thời điểm giao. Các trường AI là gợi ý để giảng viên duyệt, không tự động thành quyết định công bố điểm.

## 5. Thi tại lớp và OTP

### 5.1. Luồng đề thi (`Exam`) hiện tại

| Method + route | Vai trò | Payload, trạng thái và quy tắc |
| --- | --- | --- |
| `POST /api/Lecturer/exams/{id}/toggle-status?otpMinutes=15` | Lecturer | Mở/đóng đề. Khi mở đề mới yêu cầu OTP, server tạo mã 6 chữ số; chọn 5, 10 hoặc 15 phút. Phản hồi chứa `isActive`, `requiresOtp`, `accessCode` (giảng viên), `otpExpiresAtUtc`. |
| `POST /api/Lecturer/exams/{id}/reissue-otp?otpMinutes=15` | Lecturer | Cấp lại OTP cho phòng đang mở. Mã trước bị vô hiệu hóa ngay. |
| `GET /api/Lecturer/exams/{id}/otp-history` | Lecturer | Nhật ký mở, đóng, cấp lại OTP, không trả mã cũ. |
| `GET /api/Student/active-exams` | Student | Danh sách đề thi được phép xem và lượt của chính sinh viên có `canResume`, kể cả sau khi phòng đóng. OTP được phát cho giảng viên qua luồng quản lý đề. |
| `POST /api/Student/start-exam` | Student | `{ "examId": 8, "studentCode": "DTC…", "studentName": "…", "accessCode": "123456" }`. Server so khớp danh tính phiên, quyền ghi danh, trạng thái đề và OTP. |
| `POST /api/Student/submit-exam` | Student | `{ "sessionId": 17, "force": false, "answers": [{ "questionId": 5, "selectedOption": "B" }] }`. `essayAnswer` hoặc `codeAnswer` dùng theo loại câu. |
| `GET /api/Student/history/{studentCode}` | Student | Lịch sử của chính người đăng nhập. |
| `GET /api/Lecturer/submissions/{sessionId}/detail` | Lecturer | Câu trả lời, trạng thái chấm và nhận xét. |
| `POST /api/Lecturer/override-score` | Lecturer | Chấm lại/xác nhận điểm chính thức. |
| `GET /api/Lecturer/report/{examId}` | Lecturer | Báo cáo bài thi và trạng thái chấm. |
| `POST /api/Lecturer/sessions/{id}/reopen`, `GET /api/Lecturer/sessions/{id}/history` | Lecturer | Mở lại có lưu dấu vết, đọc lịch sử. |

Ví dụ payload chấm điểm chính thức cho `/override-score`:

```json
{
  "sessionId": 17,
  "newScore": 8.5,
  "lecturerFeedback": "Đã đối chiếu rubric và điều chỉnh điểm.",
  "questionScores": [
    { "questionId": 5, "score": 9, "comment": "Đạt yêu cầu" },
    { "questionId": 6, "score": 8, "comment": "Thiếu ví dụ" }
  ]
}
```

Đây là **ví dụ cấu trúc**, không phải điểm của bài thật. Giá trị `newScore` bắt buộc bằng trung bình điểm toàn bộ câu được giao sau khi tính các điều chỉnh, theo thang 0–10 và làm tròn theo server. Cần chấm hết các câu `PendingReview` trước khi xác nhận. Điểm gợi ý AI, điểm giảng viên và điểm chính thức được ghi nhận riêng; trạng thái chính là `AutoGraded`, `PendingReview`, `Final`. API nộp lại lượt đã `Submitted` trả lỗi (hiện là HTTP 400), không trả thành công lần thứ hai. Thời gian nộp được tính theo giờ server và có 60 giây đệm; quá hạn trả `409` kèm `SESSION_EXPIRED`.

### 5.2. Luồng phòng thi LCMS (`ExamRoomSession`) riêng

`ExamRoomSession` dành cho bài thực hành nộp tệp trong phòng kiểm tra trên lớp. `Exam`/`ExamSession` ở mục 5.1 dành cho đề thi có câu hỏi/đáp án; **ID của hai loại phiên không hoán đổi cho nhau**. Hai luồng dùng chung đăng nhập cookie theo vai trò nhưng có endpoint, hạn nộp và trạng thái riêng.

| Method + route | Vai trò | Hợp đồng đã kiểm thử |
| --- | --- | --- |
| `POST /api/Lecturer/in-class-assessments/{id}/sessions` | Lecturer | JSON `{ "courseClassId": 1, "ipPolicy": "any" }`. Tạo phòng `Published`, trả `session.id`, `session.sessionOtp` gồm 6 chữ số và `session.submissionDeadlineUtc`. Từ chối mở trùng bằng `409 SESSION_ALREADY_OPEN`. |
| `GET /api/Lecturer/exam-room-sessions/{id}` | Lecturer | Xem phiên thuộc phạm vi phụ trách. |
| `POST /api/Lecturer/exam-room-sessions/{id}/reissue-otp` | Lecturer | Cấp OTP mới hạn 15 phút, vô hiệu hóa mã cũ và giữ nguyên `submissionDeadlineUtc`. |
| `POST /api/Lecturer/exam-room-sessions/{id}/close` | Lecturer | Đóng phòng, ngăn gia nhập và nộp tệp mới. |
| `GET /api/Student/exam-room-sessions` | Student | Liệt kê các phòng sinh viên được ghi danh, kèm `serverNowUtc` và hạn nộp của phòng. |
| `GET /api/Student/exam-room-sessions/{id}/status` | Student | Trả `sessionId`, `status`, `joined`, `submission` (có thể `null`), `canSubmit`, `serverNowUtc`, `submissionDeadlineUtc`. Bài nộp có `status`, `originalFileName`, `score` và `feedbackReport`. |
| `POST /api/Student/join-exam-room` | Student | JSON `{ "sessionId": 2, "otp": "123456", "studentCode": "DTC…" }`; `studentCode` tùy chọn. Xác minh phiên đăng nhập, ghi danh, chính sách IP và OTP. Sinh viên đã tham gia hợp lệ có thể tiếp tục trước hạn với `resumed=true` khi tải lại/cấp lại OTP. |
| `POST /api/Student/submit-code-file` | Student | `multipart/form-data` có `sessionId` và `file` (cũng chấp nhận `sessionId` trong query). Chỉ nộp sau khi tham gia và trước hạn máy chủ; thành công trả `submission.status=PendingGrading`, chưa công bố điểm 0. Nộp lần hai trả `409 ALREADY_SUBMITTED`. |
| `GET /api/Lecturer/exam-room-sessions/{id}/code-submissions` | Lecturer | Danh sách bài nộp thuộc phòng mình phụ trách, gồm trạng thái và lịch sử nộp lại sau khi được mở. |
| `GET /api/Lecturer/code-submissions/{id}/file` | Lecturer | Tải đúng nội dung tệp đã lưu; giảng viên ngoài phạm vi bị từ chối `403 FORBIDDEN`. |
| `POST /api/Lecturer/code-submissions/{id}/confirm` | Lecturer | JSON `{ "score": 8.5, "feedback": "Đã đối chiếu yêu cầu" }`, chốt `LecturerConfirmed`; điểm này xuất hiện trên API trạng thái sinh viên. Xác nhận lại khi đã khóa trả `409 SCORE_LOCKED`. |
| `POST /api/Lecturer/code-submissions/{id}/reopen` | Lecturer | Mở quyền nộp lại có lưu bản ghi cũ và điểm đã chấm trong lịch sử. |

Tệp được chấp nhận gồm `.cs`, `.py`, `.java`, `.sql`, `.cpp`, `.h`, `.zip`; mỗi tệp tối đa **2.097.152 byte (2 MiB)**. ZIP giới hạn 80 mục và 8 MiB dữ liệu giải nén; chặn đường dẫn thoát thư mục, tên trùng và gói thiếu mã nguồn. Thời hạn nộp lấy từ server, không cộng khoảng đệm 60 giây của luồng `submit-exam`. OTP chỉ phục vụ gia nhập mới; cấp lại OTP không thay đổi hạn nộp của phòng.

Trình duyệt trong ứng dụng Windows WinForms/WebView2 sử dụng `examRoomStarted` và `examRoomEnded` để đồng bộ trạng thái với lớp native; màn hình dùng thời gian server để đếm ngược và truy vấn `/status` để tiếp tục sau tải lại. Kiểm thử tích hợp thực trên Windows với SQLite tách biệt đã PASS ngày 21/11/2026. Ký xác nhận hợp đồng với chủ module desktop, thao tác Kiosk thủ công và video/log UAT vẫn chờ nghiệm thu T07–T09.

### 5.3. Mã lỗi và xử lý phía client

| Luồng | Trạng thái/mã đã có trong code | Xử lý phía client |
| --- | --- | --- |
| `start-exam` | `400 INVALID_OTP`, `410 OTP_EXPIRED`, `429 OTP_LOCKED`, `409 EXAM_CLOSED`, `409 SESSION_EXPIRED` | Hiển thị nội dung ngắn theo mã, cập nhật OTP từ giảng viên, không tự mở lượt mới khi hết hạn. |
| `start-exam` | `409 EXAM_ELIGIBILITY_PENDING`, `403 EXAM_NOT_ELIGIBLE` | Chỉ dẫn sinh viên liên hệ giảng viên để xác nhận điều kiện dự thi. |
| `join-exam-room` | `409 SESSION_NOT_OPEN`, `401 OTP_EXPIRED`/`OTP_INVALID`, `429 OTP_LOCKED`, `403 NOT_ENROLLED`/`IP_NOT_ALLOWED` | Báo rõ loại lỗi, không tiếp tục gửi tệp khi chưa gia nhập hợp lệ. |
| `join-exam-room` | `409 SESSION_EXPIRED` | Thông báo phòng đã quá hạn theo server, khóa thao tác gia nhập mới. Sinh viên đã tham gia có thể tiếp tục khi phòng còn hạn. |
| `submit-code-file` | `403 NOT_JOINED`, `400 VALIDATION`, `413 FILE_TOO_LARGE`, `400 ZIP_PATH_TRAVERSAL`/`ZIP_NO_SOURCE` | Khóa nút nộp khi chưa vào phòng, chọn lại tệp hợp lệ; tránh gửi lại tệp không đạt kiểm tra. |
| `submit-code-file` | `409 ALREADY_SUBMITTED`, `409 SESSION_NOT_OPEN`/`SESSION_EXPIRED` | Lấy `/status` để xác định bài đã được nhận; không tự thử gửi lại khi đã nộp hoặc hết hạn. |
| `code-submissions/{id}/confirm` | `403 FORBIDDEN`, `409 SCORE_LOCKED` | Chỉ giảng viên có quyền xác nhận và chỉ xác nhận một lần cho mỗi bản nộp chưa mở lại. |
| `submit-exam` | `409 SESSION_EXPIRED`, `400` đã nộp / trạng thái không hợp lệ | Gọi API lịch sử/chi tiết để phân biệt đã nộp và chưa nộp trước khi cho người dùng thao tác tiếp. |
| Nội dung/bài học | `401`/`403`/`404` theo quyền và trạng thái | Đăng nhập lại hoặc thông báo không có quyền/tài liệu chưa công bố. |

Giảng viên chỉ cấp OTP khi phòng được mở. OTP mới là mã dùng chung cho người thuộc phòng thi, không phải mã duy nhất theo từng sinh viên. Người đã có lượt hợp lệ có thể tiếp tục theo thời hạn làm bài. Luồng WebView2 đã được kiểm chứng tự động trên desktop Windows; nghiệm thu Kiosk thao tác thực với chủ module desktop vẫn đang mở.

## 6. Hợp đồng adapter AI đang triển khai

`IAiServiceClient` dùng `AiService:PrimaryUrl` (bật khi cấu hình) và `AiService:LocalFallbackUrl` (mặc định `http://127.0.0.1:8000`). AI service chính và service cục bộ dùng các mã tài liệu do mỗi dịch vụ cấp. Adapter kiểm tra mã và dữ liệu phản hồi.

| Tác vụ | Dịch vụ chính | Dịch vụ cục bộ |
| --- | --- | --- |
| Upload và lập chỉ mục | `POST /api/documents/upload` với PDF/DOCX, lấy `document_id` dạng UUID từ phản hồi | `POST /api/ai/upload-document` multipart `file`, lấy `document_id` từ phản hồi |
| Sinh câu hỏi | `POST /api/questions/generate` với `document_id`, `number_of_questions` và `question_type=multiple_choice` | `POST /api/ai/generate-questions` với `subject`, `document_id` nếu có, `num_mcq`, `num_essay`, `difficulty`, `topic_focus` và `clo_distribution` |
| Gợi ý chấm | `POST /api/evaluations/evaluate` với `document_id` đã cấu hình tại `AiService:PrimaryEvaluationDocumentId`, `question`, `student_answer`, `expected_answer`, `max_score=10` | `POST /api/ai/grade-submission` với `question_text`, `key_points`, `student_answer`, `subject` |
| Hỏi đáp |  | `POST /api/ai/chat-oral-exam`. Trình duyệt và WebView2 dùng LCMS `/api/Student/oral-chat` cho lượt thi có quyền và `/api/Student/study-chat` cho học tập. |

`POST /api/Lecturer/generate-questions` kiểm tra học phần, lớp và phạm vi của `aiDocId` nếu có. Câu hỏi hợp lệ có A–D phân biệt và đáp án chính xác theo định dạng, hoặc có barem nếu tự luận. API ghi `source` từng câu gồm `primary`, `local_ai`, `local_service`, `local_template` và `lcms_template`. Giảng viên đối chiếu phần nội dung trước khi duyệt. Khi một loại câu thiếu mẫu phù hợp, API thông báo số câu tạo được để giảng viên bổ sung từ ngân hàng. MCQ theo tài liệu của dịch vụ chính dùng hợp đồng đã biết với UUID và không có ràng buộc chủ đề/CLO. Khi mẫu địa phương bổ sung, giao diện ghi nguồn của từng mẫu.

Adapter yêu cầu trường điểm hiện diện và hợp lệ trong khoảng 0–10. Phản hồi cục bộ gắn nguồn `heuristic` được xử lý như trường hợp không có điểm gợi ý. Tự luận giữ trạng thái `PendingReview` cho đến khi giảng viên xác nhận. API chi tiết bài nộp trả riêng `aiSuggestedScore`, `keyPoints` và điểm chính thức.

### 6.1. Quy tắc đã xác minh bằng contract test mock (21/11/2026)

- **ID tài liệu:** LCMS dùng `AcademicDocument.Id` là số nội bộ và lưu `AcademicDocument.AiDocId` do AI trả về. Primary dùng UUID; dịch vụ local hiện phát mã 8 ký tự hex. Local phục hồi chỉ mục từ tệp `.txt` đã lưu sau khi tiến trình AI khởi động lại. Khi index đã tồn tại, LCMS tái sử dụng ID được lưu.
- **Hợp lệ của câu hỏi:** MCQ phải có bốn đáp án A–D khác nhau và `correct_option` thuộc A–D. Tự luận cần `key_points` để hướng dẫn chấm. Nội dung thiếu bị loại khỏi bản nháp. Với yêu cầu dựa trên tài liệu cụ thể, các câu `local_template` không được dùng bù; AI trả không đủ nội dung thì LCMS báo lỗi để giảng viên xử lý.
- **Chấm điểm:** Điểm AI phải là số hữu hạn từ 0 đến 10. Điểm thiếu, `NaN`, âm, lớn hơn 10, phản hồi `success=false` hoặc nguồn `heuristic`/`unavailable` không được ghi làm gợi ý hợp lệ. API chấm code trả HTTP 503 với `AI_UNAVAILABLE` hoặc `AI_INVALID_RESULT` tùy nguyên nhân và giữ trạng thái chờ chấm. Kết quả hợp lệ chỉ ghi `AiSuggested` và `aiSuggestedScore`, giảng viên phải xác nhận riêng mới thành điểm chính thức.
- **Giới hạn thời gian/lỗi dịch vụ:** nhánh chấm điểm primary và local fallback đều giới hạn chờ **15 giây** mỗi request. HTTP 429 hoặc timeout ở primary chuyển sang local fallback khi đã cấu hình. Nếu cả hai thất bại, adapter trả không có điểm gợi ý để giữ bài chờ giảng viên. Không tự động gửi lại tác vụ tạo đề, nộp bài hoặc xác nhận điểm có side effect.

Các quy tắc trên đã qua kiểm thử mock HTTP handler/SQLite controller. **Chưa chốt `v1.0`:** chủ module AI cần xác nhận URL, auth, schema phiên bản và đối chiếu request/response trên cùng build AI thật; giảng viên cần kiểm thử nội dung câu hỏi và công bố điểm trên giao diện thật. Xem bằng chứng T04–T06 trong `TEST_EVIDENCE.md`.

## 7. Kiểm thử hợp đồng và tiêu chí chốt `v1.0`

1. Dùng cùng bộ người dùng/lớp/bài đánh giá **giả lập**, đăng nhập thật qua API của LCMS từ ứng dụng desktop, nhận bài học đã xuất bản, tạo lượt thi và nộp thành công. Chạy thêm các lỗi OTP hết hạn, nhập sai nhiều lần, khác lớp, mất kết nối, nộp trùng và nộp quá giờ.
2. Gọi AI primary với dữ liệu thử tách biệt, ghi request/response đã ẩn thông tin cá nhân, xác nhận `document_id`, MCQ A–D, câu tự luận/rubric và điểm gợi ý. Lặp lại khi primary tắt, fallback bật và khi cả hai tắt.
3. So sánh điểm/trạng thái từ API sinh viên, chi tiết giảng viên và báo cáo. `PendingReview` không được hiển thị thành điểm chính thức 0. Kiểm tra nhật ký sửa điểm, mở lại và snapshot câu hỏi.
4. Chốt mã lỗi, schema DTO, phiên bản API, hình thức xác thực, quy tắc retry và quản lý thời gian với chủ sở hữu hai module. Đánh dấu rõ test dùng mock và test dùng dịch vụ thật.

**Nguồn đối chiếu:** `Controllers/{Auth,Admin,Lecturer,Student,LecturerLcms,StudentLcms,LecturerLessons,StudentLessons}Controller.cs`, `Services/AiServiceClient.cs`, `Models/AppModels.cs`, `Tests/README.md`, `Proposal_H01_DTC235340030_Duong_Le_Thuong_en.md` (PI 2.2, 3.2, 3.3).
