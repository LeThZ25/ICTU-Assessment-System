# Sửa tạo bản nháp tự luận từ tài liệu — 14/12/2026

## Cập nhật chất lượng: dùng AI soạn câu hỏi và barem thật

Cập nhật này thay thế cơ chế DocumentExcerpt mô tả trong phần lịch sử bên dưới.

- Endpoint `generate-studio-document-questions` dùng Module 3 sinh một câu tự luận chuyên môn và đáp án cho mỗi tiêu chí người dùng nhập. Tên tiêu chí được truyền vào ngữ cảnh yêu cầu; nguồn là tài liệu đã chọn. Áp dụng lọc mục lục, chống trùng ngân hàng và retry có giới hạn đã có.
- Sau đó gọi AI tạo rubric phân tích từ câu hỏi và đáp án, với tổng điểm bằng đúng số điểm người dùng nhập. Trích đoạn chuyên môn của tài liệu được gửi làm ngữ cảnh.
- Chỉ nhận barem có ý chấm cụ thể, đúng tổng điểm và vượt kiểm tra cấu trúc/phân bổ điểm của Module 3. Hiển thị đáp án tham khảo, từng thành phần điểm, các ý cần đạt và mô tả các mức chấm.
- Nếu câu hỏi còn chung chung, AI lỗi hoặc barem chưa đạt: trả lỗi cụ thể; không quay lại mẫu ghép trích đoạn. Toàn bộ câu của yêu cầu chỉ được thêm vào giao diện sau khi API thành công.
- Phản hồi dùng `generationMethod: Module3DocumentRubric`. Cập nhật trạng thái UI và phiên bản lcms-flows.js thành `ai-essay-rubric-8`.

### Bằng chứng

- Release build 0 lỗi, 0 cảnh báo. Bộ backend có 413 kiểm tra PASS (gồm câu hỏi/đáp án/barem AI, giữ thang điểm 4 và 6, từ chối barem sai, không fallback mẫu khi thiếu AI). Log: `.test-runtime/ai-essay-rubric.log` tại gốc workspace.
- Chrome headless với API giả lập: hai nhóm kiểm tra UI PASS. Cú pháp lcms-flows.js PASS.
- Kiểm tra trực tiếp Render bằng nội dung C# tổng hợp: tạo câu hỏi HTTP 200, tạo rubric HTTP 200, validate HTTP 200 với `valid: true`, không có violations. Kết quả: phân tích kiểu giá trị/tham chiếu khi gán biến, ví dụ int/struct/class; hai tiêu chí 5 + 5 điểm, mỗi tiêu chí có bốn ý chính và ba mức chấm. File: `.test-runtime/live-essay-rubric.json` tại gốc workspace.
- Bài thử Render không sử dụng PDF gốc hoặc tài khoản Azure. Chưa publish bản sửa lên Azure.

### Lưu ý nghiệm thu

Giảng viên vẫn cần duyệt tính đúng đắn chuyên môn; kiểm tra cấu trúc không chứng minh mọi nhận định AI đều chính xác. Luồng mới cần gọi AI cho câu hỏi, rubric và kiểm tra rubric nên chậm hơn mẫu cục bộ; với nhiều tiêu chí có thể cân nhắc job nền có tiến độ thay vì tăng timeout đồng bộ. Sau publish cần thử lại PDF C# gốc, tiêu chí Kiến thức cơ bản | 10, xác nhận câu hỏi độc lập và barem có ý chấm cụ thể.

## Lịch sử sửa lựa chọn tài liệu

## Nguyên nhân

Giao diện Ma trận CLO dùng checkbox tài liệu. Hàm `generateStudioDocumentQuestions` vẫn đọc `studioDocumentSelect`, nhưng select bị ẩn và không được tải dữ liệu khi đổi học phần. Vì vậy tiêu chí hợp lệ như `Kiến thức cơ bản | 10` vẫn bị từ chối vì documentId rỗng.

## Thay đổi

- Chuyển select tài liệu vào khung Rubric, hiển thị rõ nhãn và tải tài liệu đã trích xuất khi chọn học phần.
- Nếu select chưa chọn và có đúng một checkbox tài liệu của học phần hiện tại được đánh dấu, dùng tài liệu đó.
- Bảo vệ danh sách checkbox trước phản hồi tải tài liệu cũ của học phần khác; chờ tải xong khi mở từ nút dùng tài liệu.
- Phân biệt lỗi chưa chọn học phần, thiếu tài liệu và sai tiêu chí. Chấp nhận số thập phân dùng dấu phẩy; kiểm tra 1–20 tiêu chí, tên tối đa 150 ký tự, 0 < điểm <= 100 theo backend.
- Chặn bấm lặp khi yêu cầu đang chạy, mở lại nút trong finally. Không thêm phản hồi vào bản nháp nếu đã chuyển học phần/tài liệu. Báo lỗi khi API không trả câu hỏi.
- Đổi phiên bản URL JS thành `rubric-documents-7` để tải bản mới sau publish.
- Áp dụng Modern Web Guidance cho nhãn, kiểm tra đầu vào, thông báo trạng thái và xử lý gửi biểu mẫu.

## Kiểm thử

`node backend_api/Tests/LecturerUiRegression.mjs unused "C:\Program Files\Google\Chrome\Application\chrome.exe" 123456`: Chrome headless PASS. Kiểm tra tải tài liệu đã trích xuất, select nằm ngoài vùng Ma trận ẩn, thiếu tài liệu, tiêu chí 10 điểm, checkbox Ma trận, chặn bấm lặp và tiêu chí có thừa dấu phân cách. API trong bài kiểm thử UI được giả lập cục bộ.

Kiểm tra cú pháp lcms-flows.js và studio-creator.js PASS. Không sửa endpoint backend trong lượt này. Endpoint hiện tạo bản nháp theo trích đoạn tài liệu (`generationMethod: DocumentExcerpt`), không gọi AI Module 3; giảng viên vẫn cần kiểm duyệt nội dung và barem.

Chưa publish lên Azure. Sau publish cần kiểm tra lại với PDF thực có trạng thái Extracted; PDF scan chưa đọc được chữ sẽ bị backend từ chối với thông báo trích xuất.
