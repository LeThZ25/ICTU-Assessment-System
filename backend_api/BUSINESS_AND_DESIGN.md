# Đặc tả nghiệp vụ và thiết kế LCMS giảng viên

**Phạm vi:** Proposal H01, PI 1.1–2.3, ngày 21/11/2026. Tài liệu dùng để đối chiếu các chức năng đã có trong `backend_api` và làm cơ sở duyệt với giảng viên. Sơ đồ bên dưới mô tả kiến trúc ở mức logic, một số màn hình là wireframe đề xuất để nghiệm thu UX. Xem trạng thái triển khai thực tế ở `PROPOSAL_ALIGNMENT.md`.

## 1. Vai trò, phạm vi và tác vụ

| Vai trò | Tác vụ nghiệp vụ | Quyền và giới hạn |
| --- | --- | --- |
| **Administrator** | Tạo/cập nhật tài khoản, gán vai trò, phân công giảng viên cho lớp, xem nhật ký quản trị | Dùng API `/api/admin/*`. Chỉ Admin được thao tác. Thao tác thay đổi phân công và tài khoản cần truy vết. |
| **Lecturer** | Quản lý lớp, bài học, phiên bản và tài liệu; chọn câu từ ngân hàng; duyệt câu do AI gợi ý; tạo bài ở nhà và bài kiểm tra; quản lý OTP; chấm/duyệt điểm; xuất báo cáo | Chỉ lớp/bài đánh giá thuộc quyền phụ trách. Chỉ công bố tài liệu/điểm sau khi rà soát. |
| **Student** | Xem bài học đã công bố trong lớp ghi danh, làm bài ở nhà, gia nhập phiên thi, nộp bài, đọc kết quả được phép xem | Không truy cập câu trả lời mẫu, bài chưa công bố hay bài làm của người khác. |
| **AI service** | Đưa ra bản nháp câu hỏi và gợi ý điểm/nhận xét | Không được coi là người phê duyệt kết quả chính thức. Mỗi kết quả cần đủ nguồn, trạng thái và điểm để người dạy kiểm tra. |
| **Student desktop client** | Đăng nhập, nhận nội dung/bài thi, tuân theo điều kiện phiên thi, gửi câu trả lời/bài nộp và hiển thị kết quả | Gọi API LCMS dưới danh tính sinh viên đã xác thực. Điều khiển môi trường kiosk thuộc dự án ứng dụng sinh viên. |

Các yêu cầu **xác nhận từ Proposal** gồm quản trị viên và giảng viên, course/lesson, publication/versioning, ngân hàng **câu tự luận cố định**, rubric, giao bài, chấm thủ công, phê duyệt kết quả AI, giao diện tích hợp AI/desktop, an toàn dữ liệu và bộ kiểm thử giả lập. Các quy tắc **nhóm tự bổ sung** gồm OTP chung 6 chữ số sau khi mở phòng, hạn 5/10/15 phút, kiểm soát các lượt làm lại, ma trận CLO/Bloom, câu lập trình và giám sát chống gian lận. Quy tắc đề xuất chưa xác nhận với người dùng cần được duyệt trước khi coi là tiêu chuẩn nghiệm thu cuối.

## 2. Sơ đồ nghiệp vụ tổng quan

```mermaid
flowchart LR
    A[Admin cấp tài khoản và phân công lớp] --> B[Giảng viên quản lý học phần và bài học]
    B --> C[Giảng viên tải tài liệu và xuất bản revision]
    B --> D[Ngân hàng câu hỏi cố định và rubric]
    C --> E[AI đề xuất câu từ tài liệu]
    E --> F{Giảng viên duyệt?}
    F -- Sửa hoặc loại --> E
    F -- Duyệt --> D
    D --> G{Hình thức đánh giá}
    G --> H[Bài tập ở nhà]
    G --> I[Kiểm tra tại lớp]
    H --> J[Sinh viên làm và nộp]
    I --> K[Giảng viên mở phòng và cấp OTP]
    K --> L[Sinh viên hợp lệ gia nhập]
    L --> J
    J --> M[Chấm tự động hoặc gợi ý AI]
    M --> N{Cần giảng viên duyệt?}
    N -- Có --> O[Giảng viên chấm và xác nhận]
    N -- Không --> P[Kết quả theo chính sách]
    O --> P
    P --> Q[Báo cáo, tiến độ, lịch sử]
```

### 2.1. Phân biệt hai hình thức giao bài

| | Bài tập ở nhà | Bài kiểm tra tại lớp |
| --- | --- | --- |
| Mục tiêu trong Proposal | Đánh giá Knowing/Understanding bằng câu tự luận cố định và các dạng phù hợp | Đánh giá có kiểm soát về thời gian, truy cập, phiên và nội dung đề |
| Cấu hình | Lớp, tiêu đề, mô tả, hạn nộp UTC, ngưỡng đạt, lần làm lại, bộ câu hỏi | Lớp, đề/ma trận câu hỏi, thời lượng, phạm vi sinh viên, chế độ thi, trạng thái mở phòng |
| Quyền tiếp cận | Sinh viên thuộc lớp, bài đang cho phép nộp và còn điều kiện nộp | Sinh viên thuộc lớp, phòng mở, OTP còn hạn cho lượt mới và đủ điều kiện dự thi |
| Bài làm | `HomeSubmission` gắn `HomeAssignment` | `ExamSession` và `ExamAnswer`; phòng `ExamRoomSession` là luồng riêng cho bài/file code |
| Chấm và xem lại | Giảng viên chấm, nhận xét, xét lượt làm lại | Trắc nghiệm chấm xác định, tự luận/code chờ giảng viên khi cần; lưu vết điểm và phiên thi |
| Trải nghiệm giảng viên | Xem danh sách bài đã giao, bài nộp và tiến độ | Xem đề, OTP/hạn OTP, giám sát, bài nộp và điểm |

**Quyết định UI đề xuất:** dùng một lối vào **Trình soạn bài đánh giá** để tạo câu và cấu hình hai chế độ. **Đề cương & Tài liệu** hiển thị các tệp đã tải và cho phép chọn tệp làm nguồn khi sinh câu. **Sổ tiến độ** tập trung theo dõi kết quả, điều hướng đến bài đã giao. Một bài yêu cầu sinh viên trả lời phải có ít nhất một câu hợp lệ khi tạo. API `CreateHomeAssignment` từ chối cả trường hợp thiếu danh sách câu và danh sách rỗng với HTTP 400/`VALIDATION`; smoke test đã xác minh không có dữ liệu dở dang.

## 3. Đặc tả use case chính và ngoại lệ

Sơ đồ liên kết tác nhân với các use case trong bảng bên dưới.

```mermaid
flowchart LR
    Admin([Quản trị viên]) --> UC01([UC-01 Quản lý người dùng và phân công])
    Lecturer([Giảng viên]) --> UC02([UC-02 Soạn bài học])
    Lecturer --> UC03([UC-03 Công bố học liệu])
    Lecturer --> UC04([UC-04 Chuẩn bị câu hỏi và barem])
    Lecturer --> UC05([UC-05 Giao bài về nhà])
    Lecturer --> UC06([UC-06 Mở bài kiểm tra tại lớp])
    Student([Sinh viên]) --> UC07([UC-07 Làm và nộp bài])
    Lecturer --> UC08([UC-08 Duyệt gợi ý và công bố điểm])
    Lecturer --> UC09([UC-09 Phúc khảo và mở lại])
    Lecturer --> UC10([UC-10 Xem kết quả])
    Student --> UC10
    AI([Dịch vụ AI]) --- UC04
    AI --- UC08
```

| ID | Tác nhân / tiền điều kiện | Luồng thành công | Hậu điều kiện | Ngoại lệ phải xử lý |
| --- | --- | --- | --- | --- |
| **UC-01** Quản trị người dùng | Admin đã đăng nhập | Tạo/sửa tài khoản, gán vai trò và giảng viên cho lớp | Người dùng/lớp được cập nhật, có audit | Sai quyền, email không hợp lệ, thay đổi Admin cuối cùng bị từ chối |
| **UC-02** Soạn bài học | Lecturer có quyền lớp | Tạo bài, chọn tài liệu, lưu revision dựa trên `baseVersion` | Revision mới được lưu | Thay đổi từ trình duyệt khác làm `baseVersion` cũ, trả xung đột và yêu cầu tải lại |
| **UC-03** Công bố học liệu | Lecturer có revision hợp lệ | Chọn revision, kiểm tra, nhấn Xuất bản | `PublishedRevisionId` trỏ revision được phép đọc | Sai chủ sở hữu, revision sai bài học, tài liệu chưa công bố |
| **UC-04** Chuẩn bị câu và rubric | Lecturer chọn học phần/lớp | Soạn câu tự luận cố định và rubric, chọn lại từ ngân hàng, hoặc lấy bản nháp AI rồi rà soát | Câu đã duyệt có thể đưa vào bài đánh giá | AI timeout, thiếu A–D/đáp án, rubric thiếu căn cứ, câu thuộc lớp khác |
| **UC-05** Giao bài ở nhà | Lecturer có lớp và câu được chọn | Chọn câu, hạn nộp, ngưỡng đạt, số lần làm lại, xem trước và giao | `HomeAssignment` và snapshot câu được lưu | Lớp sai quyền, hạn nộp không hợp lệ, danh sách câu thiếu/sai thứ tự |
| **UC-06** Mở kiểm tra tại lớp | Lecturer đã chuẩn bị đề | Lưu đề, mở phòng, chọn thời hạn OTP, đọc thời gian hết hạn | Đề hoạt động, OTP được cấp và ghi audit | Đề chưa được phép mở, OTP không hợp lệ, cấp lại khiến mã cũ hết hiệu lực |
| **UC-07** Sinh viên nộp bài | Student ghi danh và có phiên | Bắt đầu/khôi phục phiên, trả lời, nộp trong thời hạn | Bài lưu một lần, điểm/trạng thái được xác lập | Sai quyền, trùng câu, nộp lại, nộp quá hạn, mất kết nối, lệch phiên bản đề |
| **UC-08** Duyệt AI và chấm thủ công | Lecturer có bài đã nộp | Xem câu trả lời/rubric/điểm gợi ý, chấm từng câu, xác nhận điểm tổng | `Final`, người chấm, thời gian, lịch sử lưu | AI thất bại → `PendingReview`; điểm tổng sai công thức; còn câu chưa chấm |
| **UC-09** Phúc khảo và mở lại | Lecturer quản lý đề | Xem lịch sử, thay đổi điểm hoặc mở lại lượt theo quyền | Bài cũ và audit được lưu, trạng thái mới rõ ràng | Phiên chưa nộp, quyền khác lớp, yêu cầu không nhất quán |
| **UC-10** Đọc kết quả và tiến độ | Student/Lecturer theo quyền | Xem lịch sử, kết quả cuối và báo cáo lớp | Kết quả chính thức và trạng thái chờ được phân biệt | Truy cập khác người học, điểm chưa Final, tài liệu chưa công bố |

### 3.1. Trình tự xuất bản bài học

```mermaid
sequenceDiagram
    actor GV as Giảng viên
    participant Web as Teacher Web
    participant API as LCMS API
    participant DB as SQLite
    actor SV as Sinh viên
    GV->>Web: Lưu nội dung bài học (baseVersion)
    Web->>API: POST /api/Lecturer/lessons/{id}/revisions
    API->>DB: Kiểm quyền và baseVersion
    alt Revision hiện tại đã thay đổi
      DB-->>API: Xung đột phiên bản
      API-->>Web: Yêu cầu tải lại nội dung
    else Revision hợp lệ
      DB-->>API: Revision mới
      API-->>Web: Trả revisionId
      GV->>Web: Duyệt và Xuất bản
      Web->>API: POST /api/Lecturer/lessons/{id}/publish
      API->>DB: Ghi PublishedRevisionId
      SV->>API: GET /api/Student/classes/{classId}/lessons
      API->>DB: Kiểm lớp ghi danh và revision công bố
      API-->>SV: Bài học đã xuất bản
    end
```

### 3.2. Trình tự chấm tự luận và giải quyết lỗi AI

```mermaid
sequenceDiagram
    actor SV as Sinh viên
    participant API as LCMS API
    participant AI as AI adapter
    participant DB as SQLite
    actor GV as Giảng viên
    SV->>API: Nộp câu trả lời tự luận
    API->>AI: Yêu cầu gợi ý điểm và nhận xét
    alt AI có phản hồi dùng được
      AI-->>API: Điểm đề xuất / feedback
      API->>DB: Lưu gợi ý và trạng thái chờ duyệt
    else AI lỗi / không trả kết quả
      AI-->>API: Không có kết quả
      API->>DB: Lưu PendingReview
    end
    GV->>API: Xem chi tiết bài, rubric và điểm gợi ý
    GV->>API: override-score với điểm từng câu và tổng
    API->>DB: Kiểm tính nhất quán; giao dịch lưu Final và audit
    API-->>GV: Điểm chính thức
```

## 4. Cấu trúc dữ liệu và ràng buộc

Sơ đồ ER ở **mức khái niệm** dựa trên các entity đang tồn tại. Quan hệ/khóa cần kiểm lại bằng migration thực tế khi chốt PI 3.1. Các nhánh AI và lớp thi cũ được giữ như những thực thể riêng để tránh suy luận rằng mọi bảng chia sẻ cùng một ID phiên.

```mermaid
erDiagram
    SUBJECT ||--o{ COURSE_CLASS : contains
    COURSE_CLASS ||--o{ CLASS_ENROLLMENT : enrolls
    USER_ACCOUNT ||--o{ ADMIN_AUDIT : changes
    SUBJECT ||--o{ ACADEMIC_DOCUMENT : has
    COURSE_CLASS ||--o{ LESSON : has
    LESSON ||--o{ LESSON_REVISION : versions
    SUBJECT ||--o{ QUESTION : banks
    COURSE_CLASS ||--o{ HOME_ASSIGNMENT : receives
    HOME_ASSIGNMENT ||--o{ HOME_ASSIGNMENT_QUESTION : snapshots
    QUESTION ||--o{ HOME_ASSIGNMENT_QUESTION : chosen
    HOME_ASSIGNMENT ||--o{ HOME_SUBMISSION : receives
    COURSE_CLASS ||--o{ EXAM : schedules
    EXAM ||--o{ EXAM_QUESTION : snapshots
    QUESTION ||--o{ EXAM_QUESTION : selected
    EXAM ||--o{ EXAM_SESSION : attempts
    EXAM_SESSION ||--o{ EXAM_ANSWER : contains
    EXAM_SESSION ||--o{ EXAM_SESSION_AUDIT : audits
    EXAM ||--o{ EXAM_OTP_AUDIT : audits
    COURSE_CLASS ||--o{ EXAM_ROOM_SESSION : hosts
    EXAM_ROOM_SESSION ||--o{ EXAM_ROOM_JOIN : admits
    EXAM_ROOM_SESSION ||--o{ CODE_SUBMISSION : receives
```

Các trường và chính sách cần kiểm tra khi lưu dữ liệu:

- **Định danh ổn định:** `UserAccount.Id`, `CourseClass.Id`, `Lesson.Id`, `LessonRevision.Id`, `Question.Id`, `Exam.Id`, `ExamSession.Id` là định danh LCMS. Liên kết đến tài liệu của AI sử dụng ID tham chiếu riêng.
- **Quyền ghi danh:** `ClassEnrollment` xác định sinh viên thuộc lớp. `Lecturer` kiểm tra sở hữu/phân công lớp trước khi sửa đề, bài, chấm điểm hay tài liệu.
- **Phiên bản bài học:** `LessonRevision.Version` tăng theo lần lưu; `PublishedRevisionId` chỉ bản sinh viên được đọc. `baseVersion` tránh ghi đè các thay đổi vừa được người khác thực hiện.
- **Snapshot câu hỏi:** `ExamQuestion.SnapshotJson` và `HomeAssignmentQuestion.SnapshotJson` giữ nội dung câu tại thời điểm giao. Đáp án của bài đã nộp phải được diễn giải theo snapshot đó. Cần kiểm tra thêm phiên bản rubric cố định trong toàn bộ loại bài để đáp ứng hoàn toàn PI 2.1/3.1.
- **Trạng thái chấm:** `ExamAnswer` và `ExamSession` có `AutoGraded`, `PendingReview`, `Final`. `ExamAnswer.AiSuggestedScore` lưu đề xuất tự luận nếu dịch vụ trả điểm hợp lệ. Điểm chính thức chỉ hiện khi xác nhận. Kết quả code có trạng thái gợi ý `AiSuggested` và xác nhận `LecturerConfirmed`. `ExamSessionAudit` lưu các thay đổi điểm/phiên, `AdminAudit` lưu quản trị và `ExamOtpAudit` lưu các lần phát OTP.
- **Bảo toàn và phục hồi:** Migration SQLite v2 khởi tạo schema hoặc nâng cấp database cũ và ghi phiên bản trong cùng một transaction. Với một bài cũ chưa có snapshot, migration ghi nội dung câu hiện có, gồm barem. Dữ liệu trước thời điểm nâng cấp chỉ có thể đối chiếu từ bản sao lưu có sẵn. Quy trình backup và restore nằm trong [hướng dẫn vận hành](DEMO_OPERATIONS.md).

## 5. Kiến trúc logic và ranh giới tích hợp

```mermaid
flowchart TB
    subgraph Clients[Ứng dụng người dùng]
      A[Admin Web]
      L[Lecturer Web]
      S[Student Web / Student Desktop]
    end
    subgraph LCMS[ASP.NET Core backend_api]
      Auth[Xác thực cookie / SSO và phân quyền]
      API[Controllers: Admin, Lecturer, Student]
      Domain[Dịch vụ LCMS / chấm điểm / kiểm soát phiên]
      Adpt[IAiServiceClient]
      DB[(EF Core / SQLite)]
    end
    subgraph AI[AI service do module khác sở hữu]
      Primary[Primary HTTP API]
      Fallback[Local fallback HTTP API]
    end
    A --> Auth
    L --> Auth
    S --> Auth
    Auth --> API
    API --> Domain
    Domain --> DB
    Domain --> Adpt
    Adpt --> Primary
    Adpt -. Fallback khi cần .-> Fallback
```

LCMS chịu trách nhiệm xác thực/ủy quyền, tính điểm chính thức, timestamp và dữ liệu nguồn. AI service chịu trách nhiệm đầu ra suy luận, còn ứng dụng desktop chịu trách nhiệm màn hình/kiosk. Các adapter cần có hợp đồng phiên bản hóa, lỗi rõ ràng và mock có nhãn để từng thành viên chạy độc lập. Route và payload triển khai hiện tại ghi tại `INTEGRATION_CONTRACT.md`; chưa có kết quả contract test với hai module thật.

## 6. Wireframe nghiệp vụ PI 2.3

Các wireframe dưới đây là **đề xuất bố cục để giảng viên đánh giá**, không phải ảnh chụp giao diện đã hoàn thiện. Tên tác vụ được đối chiếu với `wwwroot/index.html`, `wwwroot/admin.html` và trình soạn hiện tại.

### 6.1. Soạn bài học và xuất bản tài liệu

```text
┌─ Lớp học phần > Bài học ───────────────────────────────────────┐
│ Lớp [K22B ▼]  Học phần [AI ▼]   [Tải tài liệu] [Bài học mới] │
│ Bài học [Tên]                   Revision 3 (bản nháp)         │
│ Nội dung / tài nguyên [Tệp nguồn ▼]                            │
│ Lịch sử: v1 đã công bố · v2 · v3 đang chỉnh sửa                │
│ [Xem trước sinh viên] [Lưu revision] [Xuất bản revision]      │
└────────────────────────────────────────────────────────────────┘
```

### 6.2. Soạn câu hỏi và rubric, duyệt AI

```text
┌─ Trình soạn bài đánh giá ──────────────────────────────────────┐
│ Lớp [▼]  Loại [Bài ở nhà | Kiểm tra tại lớp]  [Lấy từ ngân hàng]│
│ Nguồn [Tài liệu đã tải ▼] [Sinh bằng AI (Ma trận CLO)]         │
│ Câu 1 · Trắc nghiệm  [A][B][C][D]  Đáp án đúng [B ▼]           │
│ Câu 2 · Tự luận      [Nội dung câu hỏi]                         │
│ Barem/rubric          [Tiêu chí | mức điểm | hướng dẫn]       │
│ AI đề xuất [Nguồn][Mức tin cậy nếu có] [Sửa][Duyệt][Loại]     │
│ [Xem trước đề] [Lưu nháp] [Tiếp tục cấu hình giao bài]         │
└────────────────────────────────────────────────────────────────┘
```

### 6.3. Cấu hình bài ở nhà và bài thi

```text
┌─ Cấu hình giao bài ────────────────────────────────────────────┐
│ [Bài ở nhà] [Kiểm tra trên lớp]                               │
│ Ở nhà: Hạn nộp [UTC→giờ địa phương] Ngưỡng đạt [ ] Lần làm lại│
│ Tại lớp: Thời lượng [ ] Chế độ [ ] Điều kiện dự thi [ ]        │
│          Khi mở: OTP 6 số | Hết hạn [5 / 10 / 15 phút]        │
│ [Kiểm tra danh sách câu hỏi] [Xem trước] [Giao / Mở phòng]     │
└────────────────────────────────────────────────────────────────┘
```

### 6.4. Duyệt bài nộp và chấm điểm

```text
┌─ Chấm bài và công bố kết quả ─────────────────────────────────┐
│ Sinh viên [▼]  Trạng thái [PendingReview]                     │
│ Câu hỏi | Trả lời sinh viên | Rubric / đáp án tham chiếu       │
│ AI đề xuất: điểm [ ] nhận xét [ ]                              │
│ Giảng viên: điểm từng câu [ ] nhận xét [ ]                     │
│ Tổng hệ thống tính [ ]  Còn [ ] câu chưa chấm                 │
│ [Lưu chấm] [Xác nhận điểm chính thức] [Xem lịch sử]           │
└────────────────────────────────────────────────────────────────┘
```

## 7. Yêu cầu phi chức năng và điều kiện nghiệm thu

| Nhóm | Yêu cầu xác định trong Proposal | Kiểm tra hoặc bằng chứng cần có |
| --- | --- | --- |
| Quyền truy cập | Vai trò và sở hữu học phần/lớp; tài liệu chưa công bố | Kiểm thử Admin/Lecturer/Student, người ngoài lớp, URL truy cập trực tiếp |
| Nhất quán dữ liệu | Phiên bản tài nguyên, snapshot đề, nộp trùng, điểm tổng | Kiểm thử thay đổi revision, gọi song song, `PendingReview`, phúc khảo và audit |
| Bảo mật | Bảo vệ đề/đáp án theo trạng thái phát hành, xử lý cookie/SSO | Kiểm tra HTTP Production, sau đó kiểm tra TLS/SSO/SignalR trên staging |
| Khôi phục | Có quy trình sao lưu, kiểm tra tính toàn vẹn và khôi phục | Thử với bản sao SQLite trước, đối chiếu trạng thái sau restore |
| Khả dụng và UX | Giảng viên tạo được bài hoàn chỉnh; trạng thái lỗi rõ ràng | Nghiệm thu tay trên trình duyệt/màn hình thật, bàn phím, dữ liệu dài và AI mất kết nối |

## 8. Những quyết định còn cần được chốt

1. Quy tắc tối thiểu một câu khi tạo bài tập ở nhà đã được áp dụng. Cần chốt cách xử lý các bài cũ trống câu (nếu có), tài liệu chưa công bố và rubric được sửa sau khi giao bài.
2. Chốt giao diện luồng **Exam** và **ExamRoomSession** trong ứng dụng sinh viên, ID trao đổi, OTP, cách tiếp tục phiên và xử lý nộp lặp.
3. Chốt payload AI, đặc biệt `document_id`, cấu trúc câu tự luận/rubric, điểm đề xuất và khả năng chạy fallback.
4. Thu thập nghiệm thu giảng viên cho 4 wireframe và giao diện đang chạy, kể cả responsive, animation và keyboard.
5. Hoàn tất chuỗi migration được phiên bản hóa, mở rộng fixture hiện có cho nhiều lớp/vai trò và bổ sung kết quả staging để kết luận PI 3.1–4.2.

**Tài liệu liên quan:** `PLAN.md`, `PROPOSAL_ALIGNMENT.md`, `INTEGRATION_CONTRACT.md`, `USER_GUIDE.md`, `TEST_EVIDENCE.md`, `DEMO_OPERATIONS.md`.


## Đối chiếu nội dung báo cáo H01

| Chương | Nội dung cần trình bày | Tư liệu dự án |
| --- | --- | --- |
| 1. Cơ sở lý thuyết | Công nghệ, LCMS, SQLite, revision, phân quyền và vai trò của AI | Kiến trúc §5, ràng buộc §7 |
| 2. Khảo sát và phân tích | Tác nhân, quy trình hiện hành, yêu cầu chức năng/phi chức năng, ngoại lệ | §1–3 và `PROPOSAL_ALIGNMENT.md` |
| 3. Thiết kế hệ thống | ERD, sơ đồ trình tự, giao diện, hợp đồng và điểm giao với module thành viên | §3–6, `INTEGRATION_CONTRACT.md` |
| 4. Triển khai | Cài đặt, bảo vệ, thử vận hành, phục hồi, hướng dẫn và số liệu nghiệm thu | `DEMO_OPERATIONS.md`, `USER_GUIDE.md`, `TEST_EVIDENCE.md` |

Khi có bản báo cáo cuối, đối chiếu nội dung và định dạng với mẫu chính thức của trường.
