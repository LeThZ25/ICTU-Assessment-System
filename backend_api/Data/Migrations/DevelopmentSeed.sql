INSERT INTO "Students" ("Id", "ClassCode", "FullName", "StudentCode")
VALUES (1, 'K20-CNTT', 'Nguyễn Văn An', 'DTC205122001');

INSERT INTO "Students" ("Id", "ClassCode", "FullName", "StudentCode")
VALUES (2, 'K20-CNTT', 'Trần Thị Bình', 'DTC205122002');

INSERT INTO "Students" ("Id", "ClassCode", "FullName", "StudentCode")
VALUES (3, 'K20-CNTT', 'Lê Hoàng Cường', 'DTC205122003');

INSERT INTO "Subjects" ("Id", "Code", "CreatedAt", "Department", "Description", "DiscussionHours", "ExamFormat", "Faculty", "FinalExamType", "HomeFailBanThresholdPercent", "Name", "PeriodicExamHours", "PracticeCredits", "PracticeHours", "SelfStudyHours", "TheoryHours", "TotalCredits", "TotalHours")
VALUES (1, 'CS301', '2026-11-21 07:58:58.6185965', 'Bộ môn Hệ thống thông tin', 'Môn học nghiên cứu nguyên lý CSDL, chuẩn hóa quan hệ và kiến trúc phân tán.', 0, 'Thực hành', 'Khoa Công nghệ thông tin', 'Thực hành', 30.0, 'Cơ sở dữ liệu & Hệ phân tán', 3, 1, 27, 90, 30, 3, 150);

INSERT INTO "Subjects" ("Id", "Code", "CreatedAt", "Department", "Description", "DiscussionHours", "ExamFormat", "Faculty", "FinalExamType", "HomeFailBanThresholdPercent", "Name", "PeriodicExamHours", "PracticeCredits", "PracticeHours", "SelfStudyHours", "TheoryHours", "TotalCredits", "TotalHours")
VALUES (2, 'AI402', '2026-11-21 07:58:58.619124', 'Bộ môn Khoa học dữ liệu', 'Nghiên cứu về RAG, Large Language Models và các tác tử AI Agent thông minh.', 0, 'Thực hành', 'Khoa Công nghệ thông tin', 'Thực hành', 30.0, 'Trí tuệ nhân tạo và Ứng dụng', 3, 1, 27, 90, 30, 3, 150);

INSERT INTO "Users" ("Id", "AuthProvider", "CreatedAt", "Department", "Email", "FullName", "IsActive", "Role", "StudentCode", "Title")
VALUES (1, 'Google', '2026-11-21 07:58:58.6238233', 'Khoa Công nghệ Thông tin - ICTU', 'gv_nguyenvana@ictu.edu.vn', 'TS. Nguyễn Văn A (Giảng viên)', 1, 'Lecturer', NULL, 'Giảng viên');

INSERT INTO "Users" ("Id", "AuthProvider", "CreatedAt", "Department", "Email", "FullName", "IsActive", "Role", "StudentCode", "Title")
VALUES (2, 'Google', '2026-11-21 07:58:58.6239544', 'Lớp K20-CNTT', 'dtc205122001@ictu.edu.vn', 'Nguyễn Văn An', 1, 'Student', 'DTC205122001', 'Giảng viên');

INSERT INTO "Users" ("Id", "AuthProvider", "CreatedAt", "Department", "Email", "FullName", "IsActive", "Role", "StudentCode", "Title")
VALUES (3, 'Microsoft', '2026-11-21 07:58:58.6239845', 'Lớp K20-CNTT', 'dtc205122002@ms.ictu.edu.vn', 'Trần Thị Bình', 1, 'Student', 'DTC205122002', 'Giảng viên');

INSERT INTO "CourseClasses" ("Id", "AcademicYear", "ClassCode", "ClassName", "CreatedAt", "DayOfWeek", "LearningMode", "LecturerEmail", "LecturerName", "Room", "ScheduleDescription", "Semester", "Shift", "SubjectId")
VALUES (1, '2026-2027', 'CS301.01', 'Cơ sở dữ liệu & Hệ phân tán - Nhóm 01', '2026-11-21 07:58:58.6219906', 'Thứ Tư', 'Thực hành phòng Lab', 'gv_nguyenvana@ictu.edu.vn', 'TS. Nguyễn Văn A', 'Lab 302 - Tòa C1', 'Thứ Tư • Tiết 1-3 • Lab 302-C1', 'Học kỳ 1', 'Tiết 1-3 (07:00 - 09:25)', 1);

INSERT INTO "CourseClasses" ("Id", "AcademicYear", "ClassCode", "ClassName", "CreatedAt", "DayOfWeek", "LearningMode", "LecturerEmail", "LecturerName", "Room", "ScheduleDescription", "Semester", "Shift", "SubjectId")
VALUES (2, '2026-2027', 'AI402.01', 'Trí tuệ nhân tạo và Ứng dụng - Nhóm 01', '2026-11-21 07:58:58.6228238', 'Thứ Tư', 'Thực hành phòng Lab', 'gv_lethib@ictu.edu.vn', 'ThS. Lê Thị B', 'Lab 405 - Tòa C2', 'Thứ Tư • Tiết 1-3 • Lab 302-C1', 'Học kỳ 1', 'Tiết 1-3 (07:00 - 09:25)', 2);

INSERT INTO "Questions" ("Id", "BloomLevel", "CloCode", "CorrectOption", "CourseClassId", "CreatedAt", "Difficulty", "Explanation", "HomeAssignmentId", "InClassAssessmentId", "IsApproved", "KeyPoints", "OptionA", "OptionB", "OptionC", "OptionD", "ProgrammingLanguage", "QuestionText", "RubricCriterionId", "StarterCode", "SubjectId", "TestCasesJson", "Type")
VALUES (1, 'Thông hiểu', 'CLO1', 'C', NULL, '2026-11-21 07:58:58.6203695', 'Medium', '3NF yêu cầu quan hệ đạt 2NF và không có thuộc tính không khóa nào phụ thuộc bắc cầu vào khóa chính.', NULL, NULL, 1, NULL, '1NF', '2NF', '3NF', 'BCNF', 'sql', 'Dạng chuẩn nào loại bỏ phụ thuộc hàm bắc cầu (transitive dependency)?', NULL, NULL, 1, NULL, 'mcq');

INSERT INTO "Questions" ("Id", "BloomLevel", "CloCode", "CorrectOption", "CourseClassId", "CreatedAt", "Difficulty", "Explanation", "HomeAssignmentId", "InClassAssessmentId", "IsApproved", "KeyPoints", "OptionA", "OptionB", "OptionC", "OptionD", "ProgrammingLanguage", "QuestionText", "RubricCriterionId", "StarterCode", "SubjectId", "TestCasesJson", "Type")
VALUES (2, 'Thông hiểu', 'CLO1', 'A', NULL, '2026-11-21 07:58:58.6212455', 'Medium', 'Giao thức khóa 2 pha (2PL) chia thành pha phát triển (Growing) và pha co lại (Shrinking) bảo đảm tính khả tuần tự.', NULL, NULL, 1, NULL, 'Two-Phase Locking (2PL)', 'Round Robin', 'FIFO', 'Greedy Search', 'sql', 'Giao thức kiểm soát tương thời nào đảm bảo tính khả tuần tự (serializability)?', NULL, NULL, 1, NULL, 'mcq');

INSERT INTO "Questions" ("Id", "BloomLevel", "CloCode", "CorrectOption", "CourseClassId", "CreatedAt", "Difficulty", "Explanation", "HomeAssignmentId", "InClassAssessmentId", "IsApproved", "KeyPoints", "OptionA", "OptionB", "OptionC", "OptionD", "ProgrammingLanguage", "QuestionText", "RubricCriterionId", "StarterCode", "SubjectId", "TestCasesJson", "Type")
VALUES (3, 'Thông hiểu', 'CLO1', 'A', NULL, '2026-11-21 07:58:58.6212462', 'Easy', 'RAG tìm kiếm văn bản liên quan từ kho dữ liệu riêng rồi nạp vào prompt ngữ cảnh của LLM, giúp trả lời chính xác và kiểm chứng được.', NULL, NULL, 1, NULL, 'Giảm thiểu hiện tượng ảo giác (hallucination) và cập nhật tri thức mới', 'Tăng kích thước mô hình mạng nơ-ron', 'Tự động tắt nguồn máy tính khi quá tải', 'Xóa bỏ bộ nhớ đệm RAM', 'sql', 'Phương pháp RAG (Retrieval-Augmented Generation) giải quyết nhược điểm nào của LLM?', NULL, NULL, 2, NULL, 'mcq');

INSERT INTO "Questions" ("Id", "BloomLevel", "CloCode", "CorrectOption", "CourseClassId", "CreatedAt", "Difficulty", "Explanation", "HomeAssignmentId", "InClassAssessmentId", "IsApproved", "KeyPoints", "OptionA", "OptionB", "OptionC", "OptionD", "ProgrammingLanguage", "QuestionText", "RubricCriterionId", "StarterCode", "SubjectId", "TestCasesJson", "Type")
VALUES (4, 'Thông hiểu', 'CLO1', NULL, NULL, '2026-11-21 07:58:58.6212524', 'Hard', NULL, NULL, NULL, 1, 'Atomicity (nguyên tử), Consistency (nhất quán), Isolation (cô lập), Durability (bền vững); đảm bảo tính toàn vẹn khi có lỗi hệ thống hoặc tranh chấp đồng thời.', NULL, NULL, NULL, NULL, 'sql', 'Phân tích vai trò của Transaction và thuộc tính ACID trong các hệ quản trị cơ sở dữ liệu quan hệ.', NULL, NULL, 1, NULL, 'essay');

INSERT INTO "ClassEnrollments" ("Id", "AdministrativeClass", "CourseClassId", "EnrolledAt", "StudentCode", "StudentEmail", "StudentName")
VALUES (1, 'K20-CNTT01', 1, '2026-11-21 07:58:58.6229967', 'DTC205122001', 'dtc205122001@ictu.edu.vn', 'Nguyễn Văn An');

INSERT INTO "ClassEnrollments" ("Id", "AdministrativeClass", "CourseClassId", "EnrolledAt", "StudentCode", "StudentEmail", "StudentName")
VALUES (2, 'K20-CNTT01', 1, '2026-11-21 07:58:58.6231238', 'DTC205122002', 'dtc205122002@ms.ictu.edu.vn', 'Trần Thị Bình');

INSERT INTO "ClassEnrollments" ("Id", "AdministrativeClass", "CourseClassId", "EnrolledAt", "StudentCode", "StudentEmail", "StudentName")
VALUES (3, 'K20-CNTT02', 1, '2026-11-21 07:58:58.6231241', 'DTC205122003', 'dtc205122003@ictu.edu.vn', 'Lê Hoàng Cường');

INSERT INTO "ClassEnrollments" ("Id", "AdministrativeClass", "CourseClassId", "EnrolledAt", "StudentCode", "StudentEmail", "StudentName")
VALUES (4, 'K20-CNTT01', 2, '2026-11-21 07:58:58.6231242', 'DTC205122001', 'dtc205122001@ictu.edu.vn', 'Nguyễn Văn An');

INSERT INTO "ClassEnrollments" ("Id", "AdministrativeClass", "CourseClassId", "EnrolledAt", "StudentCode", "StudentEmail", "StudentName")
VALUES (5, 'K21-KTPM01', 2, '2026-11-21 07:58:58.6231244', 'DTC215122010', 'dtc215122010@ictu.edu.vn', 'Phạm Minh Đức');

INSERT INTO "Exams" ("Id", "AccessCode", "CourseClassId", "CreatedAt", "DurationMinutes", "ExamMode", "IsActive", "IsFinalExam", "OtpExpiresAtUtc", "OtpIssuedAtUtc", "ParentExamId", "RequiresOtp", "SubjectId", "Title", "VariantCode")
VALUES (1, 'ICTU2026', 1, '2026-11-21 07:58:58.6232916', 20, 'kiosk', 1, 0, NULL, NULL, NULL, 0, 1, 'Đánh giá Kiểm tra Chuẩn đầu ra CSDL - ICTU 2026', NULL);

INSERT INTO "ExamQuestions" ("Id", "ExamId", "QuestionId", "SnapshotJson")
VALUES (1, 1, 1, NULL);

INSERT INTO "ExamQuestions" ("Id", "ExamId", "QuestionId", "SnapshotJson")
VALUES (2, 1, 2, NULL);

INSERT INTO "ExamQuestions" ("Id", "ExamId", "QuestionId", "SnapshotJson")
VALUES (3, 1, 3, NULL);

INSERT INTO "ExamQuestions" ("Id", "ExamId", "QuestionId", "SnapshotJson")
VALUES (4, 1, 4, NULL);
