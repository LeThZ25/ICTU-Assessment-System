# Handover — Sửa lỗi sinh câu hỏi AI bị rơi về `Câu mẫu LCMS` (`A*`, `Overfitting`)

## Cập nhật xử lý — 14/12/2026

### Bổ sung: tránh trùng với ngân hàng câu hỏi

- Mỗi yêu cầu sinh câu hỏi đọc một lần danh sách nội dung câu hỏi của học phần bằng truy vấn chỉ lấy QuestionText, không tracking. Bao gồm câu chưa duyệt. Không đọc ngân hàng riêng của lớp do giảng viên khác quản lý.
- `Services/QuestionDuplicateIndex.cs` chuẩn hóa Unicode, khoảng trắng và chữ hoa/thường; lập chỉ mục token trong bộ nhớ một lần. Lọc trùng chính xác và gần trùng theo Jaccard >= 0,85; giữ khác biệt điều kiện số. Đây là so khớp từ vựng, không bảo đảm phát hiện mọi cách diễn đạt đồng nghĩa.
- AI nhận tối đa 6 gợi ý câu đã có, theo độ liên quan chủ đề; mỗi gợi ý tối đa 200 ký tự và tổng chapters vẫn tối đa 30 mục. Không gửi toàn bộ ngân hàng vào prompt.
- Backend kiểm tra toàn bộ câu AI trả về với chỉ mục ngân hàng; câu trùng bị loại trước khi tính đủ ma trận, nên các lượt bổ sung hiện có sẽ tìm câu mới. Các giới hạn retry vẫn giữ nguyên.
- Lọc lần cuối áp dụng cả nguồn legacy và mẫu dự phòng; đồng thời loại trùng trong kết quả của cùng yêu cầu. API trả `BankQuestionsChecked` và `DuplicateQuestionsSkipped`; cảnh báo thiếu câu nếu hết lượt.
- Phạm vi là snapshot tại lúc bắt đầu yêu cầu. Câu được người khác thêm trong lúc AI đang chạy sẽ được thấy ở yêu cầu tiếp theo.
- Kiểm thử: trùng chuẩn hóa; gần trùng đảo từ; giữ câu khác chủ đề/khác điều kiện số; ngân hàng 10.000 câu; AI trả câu trùng rồi bổ sung câu mới; không đưa ngân hàng riêng của người khác vào prompt. Log và benchmark: `.test-runtime/ai-bank-dedup.log` tại gốc workspace.
- Xác minh: Release build 0 lỗi/cảnh báo, 410 kiểm tra PASS. Benchmark cục bộ với 10.000 câu tổng hợp: lập chỉ mục 327,3 ms, 100 tra cứu chính xác 0,7 ms, 100 tra cứu gần trùng 360,1 ms. Số liệu không bao gồm truy vấn SQLite hoặc thời gian gọi AI và không thay thế đo tải trên Azure.
- Chưa publish tính năng chống trùng lên Azure.

#### Nếu ngân hàng lớn hoặc cần so trùng theo ý nghĩa

Giải pháp mở rộng đề xuất: lưu hash chuẩn hóa và embedding ngay khi tạo/sửa câu hỏi; khi sinh câu mới, dùng hash kiểm tra trùng chính xác, truy vấn vector theo học phần/quyền truy cập để lấy khoảng 20–50 câu gần nhất rồi so lại. Chỉ tính embedding cho câu mới, không tính lại cả ngân hàng mỗi lượt. Có thể bổ sung cache chỉ mục theo phiên bản ngân hàng nếu chi phí đọc/lập chỉ mục trở nên đáng kể. Chưa triển khai vector/cache trong bản này; cần đo trên Azure và kiểm tra bộ câu đồng nghĩa để chọn ngưỡng phù hợp.

### Bổ sung: lỗi 8/10 câu rồi HTTP 502

Đã sửa backend để nhận biết `502 / QUESTION_GENERATION_INVALID_RESPONSE` là lỗi đầu ra mô hình, không coi đây là lỗi tài liệu/index:

- Giữ các câu hợp lệ đã nhận; tối đa hai lượt thử lại cho mỗi lượt sinh bị lỗi này, chuyển yêu cầu thử lại xuống một câu.
- Giữ nguyên tài liệu, CLO và ngữ cảnh khi thử lại. Không bỏ tài liệu để chuyển sang sinh theo tên môn.
- Chặn tối đa 10 lần gọi matrix trong một yêu cầu; dừng ngay khi người dùng hủy yêu cầu. Backoff ngắn 250 ms, 500 ms giữa các lần thử.
- Lỗi validation 422 không được thử lại. Lỗi index 404/embedding/quota vẫn đi theo nhánh xử lý nguồn tài liệu riêng.
- Nếu hết số lượt mà vẫn thiếu, giữ kết quả hợp lệ và trả cảnh báo thiếu câu; không đảm bảo luôn đủ 10/10 nếu AI tiếp tục lỗi.
- Kiểm thử bổ sung: thành công một phần → 502 → phục hồi bằng một câu; 502 liên tục phải dừng; 422 chỉ được gọi một lần. Log: `.test-runtime/ai-retry-regression.log` tại gốc workspace.
- Xác minh bản retry: Release build 0 lỗi/cảnh báo; BackendApiSmokeTests 403 kiểm tra PASS.
- Chưa publish/kiểm thử bản sửa retry trên Azure.

### Kết luận đã xác minh

- Lỗi nhánh dự phòng nằm ở việc chỉ dùng `AiDocId` để nhận biết yêu cầu theo tài liệu, trong khi giao diện gửi `DocumentIds`. Khi Module 3 không tạo được câu hợp lệ, yêu cầu vẫn rơi xuống ngân hàng mẫu cứng.
- Hàm mẫu mặc định coi mọi môn ngoài CSDL là môn AI. Vì vậy môn lập trình C có thể nhận A*/Overfitting. Đã giới hạn mẫu theo đúng nhóm môn được hỗ trợ; môn khác không dùng mẫu AI.
- Đã đọc OpenAPI công khai của Render. Schema triển khai khớp cấu trúc course_context và items đang dùng; chưa tái hiện HTTP 422.
- Gửi trực tiếp một yêu cầu sinh một câu trắc nghiệm với đoạn nội dung C tổng hợp: HTTP 200, câu hỏi về do-while, đủ bốn lựa chọn và đáp án đúng. Đây là kiểm thử API Render thực, không phải kiểm thử PDF gốc hoặc luồng Azure.

### Bản sửa cục bộ

- Kiểm tra toàn bộ DocumentIds thuộc đúng học phần; từ chối ID thiếu/sai và danh sách quá 5 tài liệu.
- Yêu cầu DocumentIds không còn gọi AI dự phòng/mẫu nội bộ khi Module 3 thất bại. Trả HTTP 503, mã `DOCUMENT_AI_FAILED`, kèm `aiWarning` chứa trạng thái/mã lỗi upstream.
- Khi tài liệu đã index lỗi: chỉ chuyển sang trích đoạn chuyên môn thực sự từ tài liệu. Không chuyển sang sinh theo tên môn nếu không có nội dung sử dụng được.
- Chuẩn hóa mọi chapter gửi đi tối đa 200 ký tự, tối đa 30 mục; hỗ trợ yêu cầu 30 câu MCQ thay vì cắt xuống 20.
- Chỉ nhận đúng kiểu essay với đáp án/barem không rỗng. Tính nguồn từ các câu thực sự được giữ lại; cảnh báo nếu sinh thiếu. Không bù câu lập trình bằng mẫu không liên quan khi đang dùng tài liệu.
- Giữ tương thích đường legacy dùng AiDocId khi không có Module 3; đường này vốn lọc mẫu và chỉ nhận nguồn AI hợp lệ.

### Bằng chứng và giới hạn

- Release build: 0 lỗi, 0 cảnh báo.
- BackendApiSmokeTests: 400 kiểm tra PASS, gồm bốn kiểm tra mới về lỗi quota, trích đoạn tài liệu, ID sai phạm vi và câu hợp lệ từ Module 3.
- Log kiểm thử: `.test-runtime/ai-questions-regression.log` tại gốc workspace.
- Kết quả Render: `.test-runtime/module3-live-probe.json` tại gốc workspace.
- Chưa publish lên Azure; chưa xác minh bản Azure hiện tại chứa bản sửa. Chưa xác nhận sinh đủ 10/10 câu từ `Giao_Trinh_C_Can_Ban (1).pdf` trên giao diện thật.

### Nghiệm thu còn lại

1. Publish backend mới lên Azure.
2. Với PDF gốc, yêu cầu 10 câu và lưu phản hồi API: requested, total, source, aiWarning và nguồn từng câu.
3. Kỳ vọng: câu hỏi bám nội dung C; không có A*/Overfitting. Nếu AI lỗi/quota hoặc tài liệu không có nội dung: báo lỗi cụ thể, không thay bằng câu mẫu.
4. Kiểm tra thiếu câu và câu lập trình: hiện cảnh báo để giảng viên bổ sung, không khẳng định đã đủ ma trận.

Các phần dưới là lịch sử bàn giao trước cập nhật này.

## 1. Bối cảnh & Triệu chứng hiện tại
- **Triệu chứng**: Khi giảng viên chọn tài liệu `Giao_Trinh_C_Can_Ban (1).pdf` và bấm **Tạo bản nháp câu hỏi**, hệ thống trả về **2 câu `Câu mẫu LCMS`** (`Thuật toán tìm kiếm A*`, `Hiện tượng Overfitting`) thay vì câu hỏi từ AI Module 3 bám sát nội dung giáo trình.
- **Môi trường**:
  - Web `backend_api` chạy trên Azure: `https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/`
  - Tài khoản test giảng viên: `nguyentoanthang@ictu.edu.vn` / `ictu@12345678`
  - Dịch vụ AI Module 3 chạy trên Render: `https://ictu-ai-module3.onrender.com`

## 2. Những gì đã làm (ở máy cục bộ, đã build `Release` 0 Error / 0 Warning & `BackendApiSmokeTests` PASS)
1. `backend_api/Services/Module3Client.cs`:
   - `SelectSubstantiveBodyText(...)`: Lọc bỏ trang bìa, mục lục (`MỤC LỤC`, dòng `....`), số mục (`4.2.1`, `Bài 8`) và lấy mẫu các đoạn văn giải thích thực tế trải đều toàn giáo trình.
   - `TryUploadAcademicDocumentAsync(...)`: Đóng gói tối đa `12.000` ký tự (retry `6.000` ký tự nếu gặp `429`) thành `.docx` nhẹ để gửi lên Render `/api/documents/upload`.
2. `backend_api/Controllers/LecturerAiController.cs`:
   - `TryGenerateWithModule3Async(...)`:
     - Truyền `AssessmentTitle`, `AssessmentDescription`, `TopicFocus`, `CloDistribution` vào `course_context`.
     - Chia batch `<= 5` câu/lượt + vòng bù tối đa 5 lượt để sinh đủ `10/10` câu.
     - Lọc bỏ câu hỏi dạng mục lục (`IsMetaOrTocQuestion`) và khử trùng lặp ngữ nghĩa/đáp án (`IsNearDuplicateQuestion`).
     - Fallback `BuildDirectDocumentExcerpts(...)` đưa trích đoạn PDF vào `course_context.chapters` nếu Embedding API trả `429`.

## 3. Nguyên nhân cần kiểm tra tiếp (vì sao vẫn rơi về `Câu mẫu LCMS`)
Khi `TryGenerateWithModule3Async` trả về `0` câu hỏi hợp lệ, `LecturerController.GenerateQuestions` (`backend_api/Controllers/LecturerController.cs`) sẽ rơi xuống `GenerateAcademicQuestions(...)` (chứa các câu mẫu cứng `A*`, `Overfitting`).
Các điểm cần kiểm tra ngay:
1. **Kiểm tra xem bản sửa cục bộ đã được publish lên Azure chưa**, hoặc kiểm tra log/response thực tế từ `POST /api/lecturer/generate-questions` trên Azure.
2. **Kiểm tra trong `LecturerAiController.TryGenerateWithModule3Async`**:
   - Ở vòng `for (int round = 0; round < 5; round++)`, nếu `BuildDirectDocumentExcerpts` hoặc `res` từ Module 3 bị `422 VALIDATION_ERROR` / `429` / `504` (hoặc tất cả câu trả về bị `IsMetaOrTocQuestion` lọc hết) thì `finalQuestions` rỗng -> rơi về `GenerateAcademicQuestions`.
   - Đặc biệt: kiểm tra xem `module3-ai-agent` trên Render (`POST /api/questions/generate-matrix`) có từ chối `chapters` chứa câu dài/ký tự đặc biệt hoặc trả `422` khi có `quy tắc bắt buộc` trong `baseChapters` hay không.
3. **Kiểm tra `GenerateAcademicQuestions` trong `LecturerController.cs`**:
   - Nếu là môn `Lập trình cơ bản` (C / C#), không nên rơi về câu mẫu `A*` / `Overfitting` (vốn là mẫu môn AI).

## 4. Hướng xử lý đề xuất cho model tiếp theo
1. Gọi test trực tiếp `POST /api/lecturer/generate-questions` (trên Azure hoặc local với `Module3Client` trỏ Render) để xem `aiWarning` / `source` / status code thực tế từ Module 3.
2. Nếu Module 3 trả `422` hoặc `0` câu khi có `BuildDirectDocumentExcerpts` / `baseChapters`, điều chỉnh payload `course_context` cho khớp schema Pydantic của `module3-ai-agent/app/schemas/course.py` (`chapters` tối đa 30 item, mỗi item <= 200 ký tự, không chứa ký tự gây lỗi).
3. Build `Release` (`dotnet build backend_api\backend_api.csproj -c Release`), chạy `BackendApiSmokeTests`, rồi publish lên Azure để xác nhận trên giao diện thật.
