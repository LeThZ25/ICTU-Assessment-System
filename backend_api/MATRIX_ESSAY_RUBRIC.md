# Tích hợp rubric vào tự luận ma trận CLO — 14/12/2026

## Hành vi mới

Trong môi trường chạy có AI Module 3, mỗi câu tự luận của `generate-questions` đi qua bộ tạo đáp án/rubric dùng chung với chức năng tự luận từ tài liệu:

1. Sinh câu hỏi theo tài liệu hoặc học phần, chủ đề, CLO và Bloom; lọc mục lục và câu trùng ngân hàng như trước.
2. Tạo rubric riêng từ câu hỏi và đáp án tham khảo; mỗi câu dùng thang 10 điểm.
3. Yêu cầu có ý chấm cụ thể, tổng điểm đúng và kết quả kiểm tra rubric hợp lệ trước khi thêm vào bản nháp.
4. Hiển thị đáp án tham khảo, từng ý chấm, thành phần điểm và các mức đánh giá trong ô barem có thể chỉnh sửa.

Chọn ba câu tự luận sẽ yêu cầu ba rubric riêng. Thang 10 là thang của từng câu, không tự đổi tổng điểm bài đánh giá thành 30. Việc đóng gói bài đánh giá vẫn theo cơ chế hiện có.

## Xử lý lỗi

- Câu tự luận có rubric lỗi bị loại. Câu trắc nghiệm và câu tự luận hoàn chỉnh khác vẫn được giữ; API cảnh báo số câu còn thiếu.
- Nếu không còn câu hoàn chỉnh: HTTP 503, mã `ESSAY_RUBRIC_FAILED`.
- Không dùng lại đáp án ngắn làm barem để che lỗi tạo rubric.
- API bổ sung `EssayRubricsCreated` và `EssayRubricsFailed`. UI thông báo thời gian xử lý bổ sung, số rubric hoàn tất và thang điểm.
- Giữ nguyên chống trùng và giới hạn retry của bước sinh câu hỏi. Tạo rubric được gọi tuần tự; chưa bổ sung retry cho bước rubric.
- Đường gọi controller trực tiếp không truyền Module 3 (các bài kiểm thử legacy) giữ tương thích hành vi cũ; ứng dụng thực dùng dịch vụ được DI cấp.

## Thay đổi mã

- `Controllers/LecturerEssayRubrics.cs`: helper dùng chung tạo/kiểm tra/định dạng rubric.
- `Controllers/LecturerController.cs`: tích hợp vào ma trận; giữ toàn bộ rubric khi duyệt/lưu câu vào ngân hàng.
- `Controllers/LecturerLcmsController.cs`: chức năng tự luận từ tài liệu dùng chung helper.
- `wwwroot/js/studio-creator.js`, `wwwroot/index.html`: trạng thái xử lý, mô tả thang điểm, chống gửi lặp; phiên bản JS `matrix-essay-rubric-9`.
- Các kiểm thử trong `Tests/Program.cs`, `Module3QuestionStub.cs`, `LecturerUiRegression.mjs`.

## Giới hạn bản thử

- Cần thêm hai bước mạng cho mỗi câu: sinh rubric và kiểm tra rubric. Chưa có job nền hoặc tiến độ từng câu; giao diện thông báo đang xử lý đến khi nhận kết quả cuối. Với nhiều câu và AI chậm, phương án tiếp theo là job nền có tiến độ, thay vì tăng timeout tùy ý.
- Ma trận dùng rubric AI tự đề xuất theo CLO/Bloom và thang 10; chưa có cấu hình tiêu chí nâng cao riêng trong khung ma trận. Khung tự luận từ tài liệu vẫn nhận tiêu chí và điểm do giảng viên nhập.
- Giảng viên vẫn phải kiểm duyệt nội dung. Kiểm tra cấu trúc không chứng minh toàn bộ đáp án AI chính xác.
- Chưa publish hoặc nghiệm thu với PDF gốc trên Azure.

## Kiểm thử

Release build: 0 lỗi, 0 cảnh báo. BackendApiSmokeTests: 418 kiểm tra PASS.

Log backend: `.test-runtime/matrix-essay-rubric.log` tại gốc workspace. Kiểm tra rubric riêng cho nhiều câu, thang điểm, giữ barem khi lưu ngân hàng, giữ MCQ khi rubric lỗi và từ chối toàn bộ nếu không còn câu hợp lệ.

Chrome headless với API giả lập: ba nhóm PASS, gồm tải tài liệu/soạn câu hỏi, Rubric riêng và ma trận nhận kết quả một phần. Kiểm tra cú pháp studio-creator.js PASS. Thông báo trạng thái theo Modern Web Guidance; không hiển thị phần trăm tiến độ ước lượng.
