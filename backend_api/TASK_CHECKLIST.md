# Checklist hoàn thiện và nghiệm thu LCMS

**Lập ngày:** 21/11/2026  
**Nhánh:** `backend-api`  
**Phạm vi:** phần việc còn mở theo [PLAN.md](PLAN.md), [LCMS_HANDOVER.md](LCMS_HANDOVER.md) và [Proposal H01](Proposal_H01_DTC235340030_Duong_Le_Thuong_en.md).

**Phạm vi nghiệm thu hiện tại — demo học thuật:** ưu tiên đủ chức năng quản trị, giảng viên, sinh viên, bài thi/bài tập, AI, desktop, phân quyền và dữ liệu an toàn. Sử dụng luồng đăng nhập demo đã có và bản Release localhost độc lập. **SSO tài khoản trường, HTTPS/staging trường và kiểm thử tải quy mô thực tế được hoãn** sang giai đoạn triển khai thực tiễn. Các hạn chế này phải được nêu trong báo cáo; không được ghi là đã tích hợp SSO thật. Proposal PI 4.1 cho phép bản triển khai độc lập trên localhost.

Đây là **nơi duy nhất đánh dấu hoàn thành từng task**. `PLAN.md` giữ phạm vi/yêu cầu gốc; `LCMS_HANDOVER.md` là ảnh chụp trạng thái bàn giao; `TEST_EVIDENCE.md` lưu kết quả chạy và bằng chứng. Mỗi task có mã cố định để không xử lý hai lần. Các task có thể thực hiện song song nếu không có phụ thuộc được nêu.

## Quy tắc cập nhật

1. `[ ]` là chưa nghiệm thu, `[x]` là đã hoàn thành đúng điều kiện ghi tại task. Không tích chỉ vì đã viết mã hoặc một phần smoke test PASS.
2. Khi tích `[x]`, ghi vào `TEST_EVIDENCE.md` một mục cùng mã task, **ngày, mã commit/build, môi trường, vai trò, dữ liệu thử, kết quả mong đợi/thực tế, lệnh hoặc bước tái hiện, người xác nhận**. Nếu lỗi đã sửa, ghi thêm kết quả kiểm thử hồi quy.
3. Khi bị chặn bởi hạ tầng hoặc module thành viên khác, giữ `[ ]`, ghi `BLOCKED`, nguyên nhân và đầu mối ngay bên dưới task. Khi được mở chặn, tiếp tục cùng mã task. Những mục đã hoãn theo phạm vi demo không được tính là điều kiện chặn.
4. Trước khi sửa mã, đối chiếu bằng chứng hiện có tại `TEST_EVIDENCE.md` và kiểm tra lỗi còn tái hiện trên build mục tiêu hay không. Chỉ thay đổi phạm vi liên quan đến task đang thực hiện.
5. Chỉ cập nhật tỷ lệ trong `LCMS_HANDOVER.md` sau một mốc nghiệm thu, dựa trên **13 hạng mục PLAN**. Số task được tích ở đây không phải tỷ lệ hoàn thành Proposal.
6. Giữ nguyên thay đổi chưa commit và cơ sở dữ liệu thật. Các lần thử migration, restore và tải đồng thời dùng bản sao hoặc dữ liệu tổng hợp.

## Bằng chứng cục bộ đã có — chỉ tái kiểm tra nếu mã liên quan thay đổi

- [x] **BASE-01** · Controller/SQLite, phân quyền, OTP, migration, chấm điểm và audit đã PASS trên working tree ngày 21/11/2026. **Nguồn:** `TEST_EVIDENCE.md`, `LCMS_HANDOVER.md`; bộ Controller/SQLite đã được chạy lại khi rà soát Proposal.
- [x] **BASE-02** · Bộ HTTP Development 155/155, Production 13/13, browser headless 23/23 và cú pháp JS 15/15 được **ghi nhận** trong hồ sơ kiểm thử localhost. **Nguồn:** `TEST_EVIDENCE.md` phần hồi quy đăng nhập. Đây là bằng chứng lịch sử theo working tree, cần chốt mã build tại task `T00`.
- [x] **BASE-03** · Có bản Release localhost, backup/restore SQLite, fixture tổng hợp và các bài thử AI/Windows Monitoring được **ghi nhận** trong Handover. **Nguồn:** `TEST_EVIDENCE.md`, `LCMS_HANDOVER.md`. Các môi trường và chế độ còn thiếu được theo dõi bên dưới.

## Đợt 0 — Khóa mốc kỹ thuật và dữ liệu nghiệm thu

- [x] **T00 · P0 · Chốt build và bằng chứng hiện tại.** **Đầu mối:** Dev LCMS + Test. Ghi commit hoặc ID bản build, các tệp thay đổi chưa commit, cấu hình môi trường và tập dữ liệu mẫu. Đối chiếu con số mới nhất 155/13/23 với các số cũ 153/12/20 trong PLAN/PROPOSAL_ALIGNMENT. **Đạt khi:** có mốc build tái hiện được và một bảng kết quả hiện hành duy nhất trong `TEST_EVIDENCE.md`. **Nghiệm thu kỹ thuật ngày 21/11/2026:** PASS, xem mục `T00 — Mốc kiểm thử hiện hành` trong `TEST_EVIDENCE.md`, manifest SHA-256 và danh sách working tree tại `Tests/Baselines/`.

## Đợt 1 — Môi trường chạy demo và xác thực theo vai trò

- [x] **T01 · P0 · Chốt bản Release localhost phục vụ demo.** **Đầu mối:** Dev triển khai. **Phụ thuộc:** T00. Chạy lại bản build đã chốt ngoài IDE với SQLite và endpoint cấu hình độc lập. **Đạt khi:** người khác làm theo hướng dẫn có thể khởi động lặp, đăng nhập và thực hiện luồng demo; log cấu hình không lộ bí mật. **PLAN:** P0-04; **PI:** 4.1. **Nghiệm thu kỹ thuật 21/11/2026:** PASS trên bản Release chạy độc lập, Production 13/13, Development 185/185, browser 23/23. Xem `TEST_EVIDENCE.md` mục T01 và `DEMO_OPERATIONS.md`; thao tác UAT trên máy khác được ghi rõ là chưa thực hiện.
- [x] **T02 · P1 · Kiểm chứng migration, backup và restore trên bản sao dữ liệu demo.** **Đầu mối:** Dev DB + Test. **Phụ thuộc:** T01. So sánh số bản ghi, phiên bản, snapshot và khóa ngoại trước/sau. **Đạt khi:** phục hồi và khởi động lại thành công trên bản sao SQLite, dữ liệu lịch sử không mất. **PLAN:** P0-04, P1-03; **PI:** 2.1, 3.1, 4.1. **Nghiệm thu kỹ thuật 21/11/2026:** PASS trên SQLite tổng hợp schema v2, 10 bảng khớp trước/sau, integrity/foreign keys và lịch sử đều hợp lệ. Xem `TEST_EVIDENCE.md` mục T02.
- [x] **T03 · P0 · Nghiệm thu đăng nhập demo và phân quyền.** **Đầu mối:** Dev xác thực + Test. **Phụ thuộc:** T01. Thử các tài khoản demo Admin/Lecturer/Student, sai vai trò, tài khoản vô hiệu hóa, đăng xuất/đăng nhập lại và truy cập vượt quyền; xác nhận bản Production chặn endpoint đăng nhập demo theo thiết kế. **Đạt khi:** toàn bộ tác vụ demo chạy đúng phiên và vai trò với tài khoản mẫu trên môi trường phù hợp, có biên bản và bằng chứng. **PLAN:** P0-01, P1-04; **PI:** 3.4. **SSO trường được hoãn**, xem cuối file. **Nghiệm thu kỹ thuật 21/11/2026:** PASS qua HTTP xác thực và browser, gồm thu hồi phiên khi khóa tài khoản. Xem `TEST_EVIDENCE.md` mục T03; UAT quản trị viên theo dõi ở T13.

## Đợt 2 — AI, ngân hàng câu hỏi và điểm chính thức

- [ ] **T04 · P0 · Chốt hợp đồng API với chủ module AI.** **Đầu mối:** Dev LCMS + Dev AI. **Phụ thuộc:** T00. Chốt version, URL, payload, ID tài liệu, timeout, phân loại lỗi và quyền. **Đạt khi:** hai phía xác nhận hợp đồng và có contract test cùng một bản AI mục tiêu. **PLAN:** P0-03, P1-05; **PI:** 2.2, 3.2.
  - **Tiến độ kỹ thuật 21/11/2026:** adapter đã kiểm tra schema điểm, nguồn AI, HTTP 429/timeout và đặt timeout 15 giây cho cả hai nhánh chấm điểm. Mock contract tests PASS; thêm 8/8 kiểm thử endpoint FastAPI qua ASGI với mô hình giả lập. **BLOCKED nghiệm thu:** Dev AI cần xác nhận version/endpoint/payload và cùng chạy contract test với bản AI thật mục tiêu; xem `TEST_EVIDENCE.md` và `INTEGRATION_CONTRACT.md`.
- [ ] **T05 · P0 · Thử sinh câu hỏi thực từ tài liệu và Ma trận CLO.** **Đầu mối:** Dev AI + Test + giảng viên. **Phụ thuộc:** T04. Tải tài liệu, tạo câu, kiểm tra MCQ đủ A–D và đáp án, tự luận có barem, nguồn AI/mẫu rõ ràng, giảng viên sửa và duyệt vào ngân hàng. **Đạt khi:** tạo được bài đánh giá từ câu hỏi đã duyệt, lưu và xem lại đúng sau restart. **PLAN:** P0-03, P1-02; **PI:** 3.3.
  - **Tiến độ kỹ thuật 21/11/2026:** fixture mô phỏng hoàn tất indexing → Ma trận CLO → A–D/đáp án/barem → duyệt ngân hàng → tạo đề và đọc lại ở `DbContext` mới. FastAPI ASGI xác nhận route tải `.txt`/sinh CLO2 và phục hồi chỉ mục với LLM stub. **BLOCKED nghiệm thu:** cần chạy AI thật với tài liệu học phần, xác minh nội dung do AI tạo, khởi động lại tiến trình dịch vụ và UAT giảng viên trên trình duyệt.
- [ ] **T06 · P0 · Nghiệm thu AI gợi ý điểm → giảng viên xác nhận → sinh viên xem.** **Đầu mối:** Dev LCMS + Dev AI + giảng viên. **Phụ thuộc:** T04, T05. Thử điểm hợp lệ, ngoài thang, thiếu điểm, HTTP 429 và timeout. **Đạt khi:** thất bại giữ `PendingReview`, điểm chính thức chỉ công bố sau xác nhận, lịch sử chỉnh điểm tra được. **PLAN:** P0-02, P0-03; **PI:** 3.3, 3.4.
  - **Tiến độ kỹ thuật 21/11/2026:** mock tests PASS cho điểm 0/10, thiếu/ngoài thang, nguồn heuristic, HTTP 429, timeout; luồng chấm code giữ điểm AI ở dạng gợi ý và từ chối ghi kết quả lỗi. HTTP Development 185/185 PASS; FastAPI ASGI xác nhận chấm 8.5 và điểm ngoài thang bị hạ xuống heuristic. **BLOCKED nghiệm thu:** cần thử cùng AI thật và giảng viên xác nhận → sinh viên xem điểm → tra audit trên một luồng người dùng cuối hoàn chỉnh.

## Đợt 3 — Desktop và phòng thi

- [ ] **T07 · P0 · Chốt hợp đồng LCMS ↔ ứng dụng desktop.** **Đầu mối:** Dev LCMS + chủ module desktop. **Phụ thuộc:** T00. Thống nhất bản desktop, đăng nhập, session, deadline, cấu trúc bài nộp và phân biệt `Exam`/`ExamRoomSession`. **Đạt khi:** hai phía xác nhận payload và contract test trên build mục tiêu. **PLAN:** P0-03, P1-05; **PI:** 2.2, 3.2.
  - **Tiến độ kỹ thuật 21/11/2026:** PASS contract HTTP/SQLite tách biệt và WinForms/WebView2 thật trên localhost, bao gồm cookie, phân quyền, ID phiên, OTP và deadline. **Chờ nghiệm thu:** chủ module desktop xác nhận API/schema và bản build mục tiêu, ghi biên bản UAT. Xem `INTEGRATION_CONTRACT.md` mục 5.2 và `TEST_EVIDENCE.md` mục T07–T09.
- [ ] **T08 · P1 · Nghiệm thu Kiosk/OTP/tiếp tục lượt trên Windows thật.** **Đầu mối:** chủ module desktop + Test. **Phụ thuộc:** T07. Thử OTP hết hạn, cấp lại, mã cũ bị hủy, mở/đóng phòng, tải lại ứng dụng, giữ đáp án, thời hạn máy chủ và nộp trùng. **Đạt khi:** không có lượt thi bị nhân đôi hoặc mất bản nháp và có video/log kịch bản. **PLAN:** P1-07; **PI:** 3.3, 3.4.
  - **Tiến độ kỹ thuật 21/11/2026:** PASS tự động trên WebView2 WinForms chế độ Monitoring, OTP cũ/mới, expired, resume, reload, đồng hồ server, đóng phòng; luồng `Exam` hiện hữu tiếp tục PASS. **Chờ nghiệm thu:** kiểm tra thao tác Kiosk thực trên Windows mục tiêu, tình huống mất kết nối, lưu video/log và ký xác nhận.
- [ ] **T09 · P1 · Nghiệm thu nộp file qua `ExamRoomSession`.** **Đầu mối:** chủ module desktop + Dev LCMS + Test. **Phụ thuộc:** T07. Thử file hợp lệ, không hợp lệ, nộp lại, quá hạn, dữ liệu nhận và quyền đọc. **Đạt khi:** file/metadata truy xuất được đúng phiên và giảng viên chấm được. **PLAN:** P0-03, P1-07; **PI:** 3.3, 3.4.
  - **Tiến độ kỹ thuật 21/11/2026:** PASS nộp `.py` trên desktop thật, từ chối file/ZIP sai, nộp trùng và quá hạn, lưu đúng bytes, giới hạn quyền đọc, `PendingGrading` → giảng viên xác nhận **8.5/10** → sinh viên xem trên WebView2, mở lại và giữ lịch sử. **Chờ nghiệm thu:** chủ desktop và giảng viên thử toàn luồng, ghi nhận video/log trên build bàn giao.

## Đợt 4 — Tính nhất quán và an toàn của bản demo

- [x] **T10 · P1 · Kiểm chứng SignalR và phân quyền trên localhost.** **Đầu mối:** Dev backend + Test. **Phụ thuộc:** T01, T03. Thử hub với người đã/chưa xác thực, sai vai trò, lớp/học phần khác và ngắt kết nối. **Đạt khi:** không lộ dữ liệu ngoài phạm vi; kết nối lại và sự kiện phòng thi đúng quyền. **PLAN:** P1-04; **PI:** 3.4. **Nghiệm thu kỹ thuật 21/11/2026:** PASS WebSocket SignalR thực, xác thực/cô lập giảng viên–sinh viên, sự kiện theo chủ lớp và kết nối lại; xem `TEST_EVIDENCE.md` mục T10–T11.
- [x] **T11 · P1 · Thử nộp đồng thời và khôi phục dữ liệu demo.** **Đầu mối:** Test + Dev backend. **Phụ thuộc:** T01, T02. Thử nhiều sinh viên giả lập cùng vào/nộp, request lặp, sửa điểm đồng thời và backup khi có tải trên SQLite tạm. **Đạt khi:** ghi được số người thử, độ trễ, lỗi và số bản ghi trước/sau; không có lượt trùng hoặc sai điểm trong mức tải đã thử. Không suy diễn kết quả thành khả năng chịu tải thực tế. **PLAN:** P1-04, P1-06; **PI:** 3.4, 4.2. **Nghiệm thu kỹ thuật 21/11/2026:** PASS 2 lượt HTTP đồng thời 12 sinh viên/14 yêu cầu nộp, 2 lần sửa điểm, audit nối tiếp và SQLite backup/restore; xem `TEST_EVIDENCE.md` mục T10–T11.

## Đợt 5 — Nghiệm thu nghiệp vụ, UX và tài liệu

- [ ] **T12 · P1 · Giảng viên nghiệm thu trọn luồng tạo và giao bài.** **Đầu mối:** giảng viên + BA + Test. **Phụ thuộc:** T05, T06. Từ lớp/học phần → tài liệu công bố → ngân hàng/rubric → bài tập ở nhà và kiểm tra trên lớp → nộp/chấm/báo cáo. Kiểm tra dữ liệu dài và thông báo lỗi. **Đạt khi:** giảng viên thực hiện được hai chế độ và ký xác nhận các ca đạt/lỗi. **PLAN:** P1-01, P1-02, P2-01; **PI:** 1.1, 2.3, 3.3.
- [ ] **T13 · P1 · Nghiệm thu luồng quản trị bằng tài khoản demo Admin.** **Đầu mối:** BA + Test + người đóng vai Admin. **Phụ thuộc:** T03. Tạo/sửa/khóa người dùng, gán giảng viên, kiểm tra tác vụ trái quyền và audit. **Đạt khi:** trọn luồng quản trị hoạt động bằng tài khoản mẫu, có biên bản UAT. **PLAN:** P0-01; **PI:** 1.1, 3.3.
- [ ] **T14 · P2 · Chốt hồ sơ phân tích và thiết kế.** **Đầu mối:** BA + Dev LCMS + chủ module AI/desktop. **Phụ thuộc:** T04, T07. Xác nhận use case và ngoại lệ, ERD/snapshot, kiến trúc, API contract, mockup và ranh giới đề tài. **Đạt khi:** các PI 1.1–2.3 có liên kết yêu cầu → thiết kế → kiểm thử, người phụ trách xác nhận. **PLAN:** P1-05.
- [ ] **T15 · P2 · Hoàn thiện báo cáo và hướng dẫn theo mẫu trường.** **Đầu mối:** chủ đồ án + BA. **Phụ thuộc:** T12, T13, T14. Rà Chương 1–4, hình minh họa, kết quả thử demo, hướng dẫn cài đặt/sử dụng và giới hạn hệ thống (SSO trường và staging chưa triển khai). **Đạt khi:** bộ báo cáo đúng mẫu trường và số liệu khớp bằng chứng nghiệm thu. **PLAN:** P2-02; **PI:** 4.1 và mục 8 Proposal.

## Đợt 6 — Khóa bản bàn giao

- [ ] **T16 · P0 · Hồi quy tổng và chốt phiên bản demo.** **Đầu mối:** Test + Dev LCMS. **Phụ thuộc:** T01–T15. Chạy lại build, Controller/SQLite, JS, HTTP Development/Production, browser, AI/desktop và ca lỗi đã sửa trên bản build được chốt. **Đạt khi:** có biên bản PASS/FAIL/BLOCKED theo từng PI, mã commit/build, lỗi còn mở và xác nhận bàn giao bản demo; cập nhật `LCMS_HANDOVER.md` theo bằng chứng. **Các mục triển khai thực tiễn được hoãn bên dưới không chặn T16.** **PLAN:** toàn bộ 13 hạng mục.

## Sau demo — Hạng mục hoãn, không chặn checklist T00–T16

- **D01 · SSO trường:** tích hợp Google/đơn vị danh tính với tài khoản trường thật, quản lý cấu hình phía trường và nghiệm thu đăng nhập, thu hồi quyền. **Trạng thái:** HOÃN theo phạm vi demo, chưa xác nhận hoàn thành.
- **D02 · Staging HTTPS của trường:** cài đặt, cấu hình HTTPS, kết nối dịch vụ và kiểm thử sao lưu/khôi phục tại hạ tầng dự kiến sử dụng thực tế. **Trạng thái:** HOÃN theo phạm vi demo, chưa xác nhận hoàn thành.
- **D03 · Đo tải trên hạ tầng thật:** chạy tải đồng thời, theo dõi độ trễ, lỗi, SignalR và khả năng phục hồi ở quy mô sử dụng thực tế. **Trạng thái:** HOÃN theo phạm vi demo, chưa xác nhận hoàn thành.

## Tiến độ theo checklist này

**Bằng chứng cục bộ đã ghi nhận:** 3/3 mục `BASE` (`[x]`).  
**Task nghiệm thu đã hoàn tất:** 6/17 task `T00`–`T16` được tích (`[x]`), còn 11 task (`[ ]`).  
**Trạng thái:** đã chốt nghiệm thu kỹ thuật T00–T03 và T10–T11. T04–T06 đã bổ sung kiểm thử/phòng vệ, còn chờ hợp đồng AI thật và UAT. T07–T09 đã PASS kỹ thuật trên Windows WinForms/WebView2 và SQLite tạm; còn chờ chủ module desktop xác nhận hợp đồng, Kiosk thao tác thực và biên bản UAT. Working tree chưa commit ngày 21/11/2026. Các mục `BASE` chỉ là bằng chứng đã có; tỷ lệ 78,8% trong Handover vẫn là ước tính riêng theo 13 hạng mục PLAN.
