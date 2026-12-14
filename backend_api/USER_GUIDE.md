# Hướng dẫn sử dụng LCMS

**Ngày cập nhật:** 21/11/2026. Tài liệu dành cho bản làm việc hiện tại trên nhánh `backend-api`, phục vụ demo và PI 4.1 của Proposal H01. AI service độc lập, SSO của trường và ứng dụng desktop thực vẫn cần kiểm thử tích hợp.

## 1. Khởi động và đăng nhập

Tại thư mục gốc dự án, chạy ứng dụng bằng PowerShell:

```powershell
dotnet restore backend_api/backend_api.csproj
dotnet run --project backend_api/backend_api.csproj --launch-profile http
```

Truy cập `http://localhost:5000/admin.html` cho quản trị viên, `http://localhost:5000/index.html` cho giảng viên và `http://localhost:5000/student_web.html` cho sinh viên. Đăng nhập bằng tài khoản giả lập có sẵn trong môi trường Development. Các tài khoản demo chỉ dành cho thử nghiệm; Production yêu cầu cấu hình SSO và HTTPS. Xem `DEMO_OPERATIONS.md` để biết tài khoản mẫu và cách chạy Release.

### Đăng nhập giảng viên và quản trị bằng mật khẩu

Tại cổng Admin, mở **Tài khoản người dùng**, tạo hoặc chỉnh sửa tài khoản có vai trò Giảng viên hoặc Quản trị viên, nhập **Mật khẩu mới** từ 12 đến 128 ký tự và lưu. Khi chỉnh sửa, để trống ô mật khẩu để giữ giá trị đã đặt. Đăng nhập bằng email và mật khẩu tại cổng tương ứng. Nếu quên mật khẩu, Admin đặt lại trong màn hình chỉnh sửa tài khoản.

Mật khẩu được băm bằng PasswordHasher của ASP.NET Core Identity. API danh sách và nhật ký quản trị chỉ trả thông tin tài khoản và thao tác đặt lại mật khẩu. Đặt lại mật khẩu thu hồi phiên đăng nhập bằng mật khẩu cũ. Nhập sai năm lần khóa đăng nhập bằng mật khẩu trong mười phút; Admin có thể đặt lại để mở khóa. Mỗi IP được gửi tối đa mười yêu cầu đăng nhập bằng mật khẩu trong một phút trên mỗi tiến trình ứng dụng.

Sau khi xác thực mật khẩu, danh sách đăng nhập nhanh lưu email và phương thức đăng nhập. Chọn mục đó sẽ điền email và đưa tiêu điểm vào ô mật khẩu.

### Đăng nhập nhanh cho giảng viên

- Trong Development trên máy cục bộ, mở **Tài khoản trải nghiệm** để chọn tài khoản mẫu. Khi phiên đăng nhập được máy chủ xác nhận, email và phương thức đăng nhập xuất hiện trong **Đăng nhập nhanh** trên cùng trình duyệt.
- Chọn email đã lưu để đăng nhập lại. Tài khoản Google tiếp tục xác thực qua Google. Chọn **Xóa** cạnh email để gỡ khỏi danh sách của trình duyệt. Tài khoản hệ thống và phiên đang dùng vẫn có hiệu lực.

## 2. Quản trị viên

1. Đăng nhập tài khoản **Admin** tại `admin.html`.
2. Mở **Người dùng** để xem, tạo hoặc chỉnh sửa tài khoản, vai trò và trạng thái hoạt động.
3. Mở **Lớp học phần** để phân công giảng viên phụ trách lớp.
4. Mở **Nhật ký quản trị** để kiểm tra người thực hiện và lịch sử điều chỉnh.

API kiểm tra vai trò, email và quy tắc bảo vệ Admin cuối cùng. Giảng viên hoặc sinh viên không được phép thực hiện các thao tác quản trị.

## 3. Giảng viên – học phần và tài liệu

1. Đăng nhập tại `index.html` và mở **Lớp học phần**, chọn lớp được phân công.
2. Vào **Đề cương & Tài liệu**, tải lên tài liệu học tập và kiểm tra danh sách tệp đã tải.
3. Tạo bài học mới, nhập tiêu đề/nội dung và chọn tài liệu phù hợp. Lưu một revision.
4. Xem trước rồi **Xuất bản** revision được chọn để sinh viên thuộc lớp có thể đọc.
5. Khi cập nhật, lưu revision mới dựa trên phiên bản hiện tại. Nếu có xung đột phiên bản, tải lại nội dung và soát thay đổi trước khi tiếp tục.

Chỉ nội dung đã được công bố mới được cung cấp qua API bài học sinh viên. Tài liệu chưa xuất bản và lớp không thuộc quyền phải bị chặn ở backend.

## 4. Giảng viên – soạn câu hỏi và rubric

1. Vào **Trình soạn bài đánh giá** và chọn học phần/lớp.
2. Chọn câu từ **Ngân hàng câu hỏi** hoặc tạo câu mới.
3. Đối với trắc nghiệm, kiểm tra đủ lựa chọn **A–D** và đáp án đúng. Đối với tự luận, kiểm tra đáp án tham chiếu, ý chính, **barem chấm** và hướng dẫn đánh giá. Đối với bài code, kiểm tra hướng dẫn chấm đáng tin cậy.
4. Nếu dùng **Sinh bằng AI (Ma trận CLO)** hoặc sinh từ tài liệu, đọc kỹ bản nháp. Chỉnh sửa những câu thiếu đáp án/rubric và chỉ phê duyệt câu đã hợp lệ.
5. Chọn **Xem trước** để soát nội dung, thứ tự câu và các quy tắc của bài trước khi giao.

Khi AI không phản hồi, giảng viên vẫn có thể tạo câu thủ công. Điểm và nhận xét AI là gợi ý để giảng viên đối chiếu.

## 5. Giảng viên – giao bài tập ở nhà

1. Trong trình soạn, chọn **Bài tập ở nhà**, học phần và lớp nhận bài.
2. Chọn câu hỏi từ ngân hàng hoặc nhập câu mới, kiểm tra tiêu đề và yêu cầu thực hiện.
3. Cấu hình hạn nộp, ngưỡng đạt, số lần làm lại, trạng thái bài và thứ tự câu.
4. Xem trước rồi giao bài, sau đó tìm bài trong danh sách bài ở nhà của lớp.
5. Xem các bài sinh viên đã nộp, chấm và nhận xét nếu cần. Xử lý yêu cầu làm lại theo chính sách bài tập.

Backend yêu cầu mỗi bài tập ở nhà mới có ít nhất một câu hỏi hợp lệ, kể cả khi yêu cầu tạo bài không gửi danh sách câu hỏi. Bài tập cũ chưa có câu hỏi vẫn có thể được xem và xử lý theo dữ liệu đã lưu.

## 6. Giảng viên – kiểm tra trên lớp và OTP

1. Chọn **Kiểm tra trên lớp**, soạn đề, thời lượng, lớp nhận đề và điều kiện dự thi.
2. Kiểm tra bản xem trước và chỉ mở phòng khi đã rà soát nội dung.
3. Nhấn **Mở bài thi**, chọn thời hạn OTP 5, 10 hoặc 15 phút. Backend tạo mã **6 chữ số** và thời điểm hết hạn theo giờ máy chủ.
4. Chuyển OTP cho sinh viên thuộc phòng thi bằng kênh phù hợp. OTP là mã chung có hạn dùng, được kiểm tra khi **bắt đầu lượt mới**.
5. Khi cần, chọn **Cấp lại OTP**. Mã cũ hết hiệu lực ngay lập tức. Những sinh viên đã có lượt thi hợp lệ vẫn có thể tiếp tục theo thời hạn bài làm.
6. Dùng phần giám sát để theo dõi bài thi và đóng phòng sau khi hoàn tất quy trình. Xem nhật ký OTP khi cần.

Nếu sinh viên nhận `INVALID_OTP`, `OTP_EXPIRED`, `OTP_LOCKED`, `EXAM_CLOSED` hoặc lỗi điều kiện dự thi, kiểm tra mã mới nhất, thời hạn, trạng thái phòng, ghi danh và điều kiện dự thi. Dự án còn sử dụng mô hình `ExamRoomSession` riêng cho một số bài thi/phòng lập trình; API của hai mô hình được phân biệt trong `INTEGRATION_CONTRACT.md`.

## 7. Giảng viên – chấm bài, duyệt AI và phúc khảo

1. Mở danh sách bài nộp, chọn lượt làm bài của sinh viên được phép xem.
2. Đọc câu hỏi, câu trả lời, rubric/đáp án tham chiếu và điểm AI đề xuất nếu có.
3. Chấm từng câu `PendingReview` theo thang 0–10, nhập nhận xét; hoàn thành các câu chưa chấm.
4. Kiểm tra điểm tổng hệ thống tính trên **toàn bộ câu được giao**. Điểm tổng khi xác nhận phải khớp công thức server.
5. Xác nhận kết quả `Final`, xem báo cáo và lịch sử. Khi cần phúc khảo/mở lại, dùng chức năng tương ứng để lưu vết thay đổi.

`AutoGraded` là trạng thái chấm tự động; `PendingReview` cần giảng viên xử lý; `Final` thể hiện kết quả chính thức đã xác nhận. Trạng thái chờ chấm phải được hiển thị rõ để tránh diễn giải thành điểm 0 chính thức. Bài code cần kết quả giảng viên xác nhận hoặc bộ kiểm thử đáng tin cậy.

## 8. Sinh viên web và ứng dụng desktop

1. Đăng nhập bằng tài khoản **Student** và mở lớp mình đã ghi danh.
2. Đọc bài học được xuất bản. Với bài tập ở nhà, chọn bài và nộp câu trả lời trong hạn, theo dõi yêu cầu làm lại nếu có.
3. Khi làm kiểm tra tại lớp, chọn bài đã mở, nhập OTP giảng viên cung cấp và bắt đầu lượt thi. Danh sách bài thi không cung cấp mã OTP cho sinh viên.
4. Theo dõi thời gian từ phiên do máy chủ cấp. Khi tải lại trang hoặc mất kết nối, tiếp tục phiên đang hợp lệ theo chính sách bài thi.
5. Nộp bài một lần, đọc thông báo server và kiểm tra lịch sử để xác nhận kết quả. Bài tự luận/code có thể cần giảng viên chấm trước khi có điểm chính thức.

## 9. Xử lý lỗi thường gặp

| Hiện tượng | Hướng kiểm tra |
| --- | --- |
| Không tải được cổng web | Kiểm tra backend đang chạy trên `localhost:5000`, URL và trình duyệt. |
| Báo không kết nối được khi đăng nhập | Mở cổng từ địa chỉ của backend, ví dụ `http://localhost:5000/`, sau đó chọn **Kiểm tra kết nối**. Nếu tiến trình backend đã dừng, xem lỗi khởi động trong cửa sổ chạy ứng dụng. |
| Không thấy lớp hoặc tài liệu | Kiểm tra phân công, ghi danh, quyền xem và revision đã xuất bản. |
| Câu AI thiếu A–D, đáp án, barem | Chỉnh bản nháp trước khi duyệt hoặc tạo câu thủ công. Ghi lại ví dụ để làm việc với nhóm AI. |
| Bài ở nhà không có câu | Xem bước chọn câu từ ngân hàng và bản xem trước trước khi giao. |
| OTP hết hạn hoặc đã cấp lại | Yêu cầu mã mới nhất và xác minh phòng đang mở, lớp ghi danh, chính sách IP/điều kiện dự thi. |
| Điểm tổng bị từ chối | Chấm hết câu `PendingReview`, kiểm tra điểm từng câu và điểm trung bình đúng với toàn bộ câu đã giao. |
| AI chấm bị lỗi | Dùng đường chấm thủ công, xác nhận `Final` và xem nhật ký điểm. |

## 10. Vận hành, kiểm thử và bàn giao

`DEMO_OPERATIONS.md` hướng dẫn cấu hình Release, chạy bộ kiểm thử và **quy trình backup/restore SQLite bằng CLI**. Chỉ kiểm tra restore trên dữ liệu giả lập hoặc bản sao trước khi thao tác ở môi trường chính thức. `TEST_EVIDENCE.md` ghi các kiểm tra đã chạy, giới hạn và kịch bản cần nghiệm thu thêm. `INTEGRATION_CONTRACT.md` mô tả route, DTO, lỗi, cơ chế OTP và ranh giới trách nhiệm AI/desktop. Khi nghiệm thu, lưu ảnh minh chứng, phiên bản các module, kết quả mong đợi và kết quả quan sát trên môi trường chạy thực.


## Duyệt câu hỏi AI và tiếp tục lượt thi

- Trong **Sinh bằng AI (Ma trận CLO)**, chọn số câu, mức độ, chủ đề và CLO. Sau khi sinh, đọc nguồn từng câu và thông báo số câu thêm. Bổ sung từ ngân hàng nếu còn thiếu. Kiểm tra đủ A–D và đáp án cho trắc nghiệm, barem cho tự luận trước khi giao.
- Trong **Báo cáo**, mở chi tiết bài nộp để đối chiếu câu trả lời, rubric và điểm gợi ý. Nếu AI gián đoạn, ô điểm đề xuất hiển thị **Chưa có**. Nhập điểm từng câu đang chờ và xác nhận để sinh viên thấy điểm chính thức.
- Sinh viên chọn **Tiếp tục làm bài** nếu đã có lượt còn hạn. Cổng web và ứng dụng Windows khôi phục lượt theo thời gian máy chủ. Lượt mới vẫn dùng mã do giảng viên cung cấp.
