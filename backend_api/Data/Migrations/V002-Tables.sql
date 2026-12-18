CREATE TABLE IF NOT EXISTS "AdminAudits" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_AdminAudits" PRIMARY KEY AUTOINCREMENT,
    "ActorEmail" TEXT NOT NULL,
    "Action" TEXT NOT NULL,
    "TargetType" TEXT NOT NULL,
    "TargetId" INTEGER NOT NULL,
    "BeforeJson" TEXT NOT NULL,
    "AfterJson" TEXT NOT NULL,
    "ChangedAtUtc" TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS "ExamOtpAttempts" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamOtpAttempts" PRIMARY KEY AUTOINCREMENT,
    "ExamId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "FailedCount" INTEGER NOT NULL,
    "LockedUntilUtc" TEXT NULL
);


CREATE TABLE IF NOT EXISTS "ExamOtpAudits" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamOtpAudits" PRIMARY KEY AUTOINCREMENT,
    "ExamId" INTEGER NOT NULL,
    "Actor" TEXT NOT NULL,
    "Action" TEXT NOT NULL,
    "OccurredAtUtc" TEXT NOT NULL,
    "OtpExpiresAtUtc" TEXT NULL
);


CREATE TABLE IF NOT EXISTS "ExamSessionAudits" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamSessionAudits" PRIMARY KEY AUTOINCREMENT,
    "ExamSessionId" INTEGER NOT NULL,
    "Action" TEXT NOT NULL,
    "ActorEmail" TEXT NOT NULL,
    "ChangedAtUtc" TEXT NOT NULL,
    "BeforeJson" TEXT NOT NULL,
    "AfterJson" TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS "Lessons" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Lessons" PRIMARY KEY AUTOINCREMENT,
    "CourseClassId" INTEGER NOT NULL,
    "SubjectId" INTEGER NOT NULL,
    "CreatedByEmail" TEXT NOT NULL,
    "CreatedAtUtc" TEXT NOT NULL,
    "PublishedRevisionId" INTEGER NULL
);


CREATE TABLE IF NOT EXISTS "RubricDrafts" (
    "Id" TEXT NOT NULL CONSTRAINT "PK_RubricDrafts" PRIMARY KEY,
    "OwnerEmail" TEXT NOT NULL,
    "SubjectId" INTEGER NOT NULL,
    "InClassAssessmentId" INTEGER NULL,
    "HomeAssignmentId" INTEGER NULL,
    "ExamId" INTEGER NULL,
    "CriteriaJson" TEXT NOT NULL,
    "QuestionsJson" TEXT NOT NULL,
    "CreatedAtUtc" TEXT NOT NULL,
    "ConsumedAtUtc" TEXT NULL
);


CREATE TABLE IF NOT EXISTS "Students" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Students" PRIMARY KEY AUTOINCREMENT,
    "StudentCode" TEXT NOT NULL,
    "FullName" TEXT NOT NULL,
    "ClassCode" TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS "Subjects" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Subjects" PRIMARY KEY AUTOINCREMENT,
    "Code" TEXT NOT NULL,
    "Name" TEXT NOT NULL,
    "Description" TEXT NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    "TotalCredits" INTEGER NOT NULL,
    "PracticeCredits" INTEGER NOT NULL,
    "Department" TEXT NOT NULL,
    "Faculty" TEXT NOT NULL,
    "ExamFormat" TEXT NOT NULL,
    "TotalHours" INTEGER NOT NULL,
    "TheoryHours" INTEGER NOT NULL,
    "DiscussionHours" INTEGER NOT NULL,
    "PracticeHours" INTEGER NOT NULL,
    "PeriodicExamHours" INTEGER NOT NULL,
    "SelfStudyHours" INTEGER NOT NULL,
    "FinalExamType" TEXT NOT NULL,
    "HomeFailBanThresholdPercent" REAL NOT NULL
);


CREATE TABLE IF NOT EXISTS "Users" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Users" PRIMARY KEY AUTOINCREMENT,
    "Email" TEXT COLLATE NOCASE NOT NULL,
    "FullName" TEXT NOT NULL,
    "Role" TEXT NOT NULL,
    "StudentCode" TEXT NULL,
    "AuthProvider" TEXT NOT NULL,
    "Department" TEXT NOT NULL,
    "Title" TEXT NOT NULL,
    "IsActive" INTEGER NOT NULL,
    "CreatedAt" TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS "LessonRevisions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_LessonRevisions" PRIMARY KEY AUTOINCREMENT,
    "LessonId" INTEGER NOT NULL,
    "Version" INTEGER NOT NULL,
    "Title" TEXT NOT NULL,
    "Content" TEXT NOT NULL,
    "AcademicDocumentId" INTEGER NULL,
    "CreatedAtUtc" TEXT NOT NULL,
    CONSTRAINT "FK_LessonRevisions_Lessons_LessonId" FOREIGN KEY ("LessonId") REFERENCES "Lessons" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "CourseClasses" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_CourseClasses" PRIMARY KEY AUTOINCREMENT,
    "ClassCode" TEXT NOT NULL,
    "ClassName" TEXT NOT NULL,
    "SubjectId" INTEGER NOT NULL,
    "LecturerName" TEXT NOT NULL,
    "LecturerEmail" TEXT COLLATE NOCASE NOT NULL,
    "Semester" TEXT NOT NULL,
    "AcademicYear" TEXT NOT NULL,
    "Room" TEXT NOT NULL,
    "DayOfWeek" TEXT NOT NULL,
    "Shift" TEXT NOT NULL,
    "ScheduleDescription" TEXT NOT NULL,
    "LearningMode" TEXT NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    CONSTRAINT "FK_CourseClasses_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "Documents" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Documents" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "Filename" TEXT NOT NULL,
    "AiDocId" TEXT NOT NULL,
    "ChunksCount" INTEGER NOT NULL,
    "WordCount" INTEGER NOT NULL,
    "UploadedAt" TEXT NOT NULL,
    "FilePath" TEXT NULL,
    "FileType" TEXT NOT NULL,
    "FileSize" INTEGER NOT NULL,
    "ExtractedContentText" TEXT NULL,
    "ExtractStatus" TEXT NOT NULL,
    CONSTRAINT "FK_Documents_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "InClassAssessments" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_InClassAssessments" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "AssessmentOrder" INTEGER NOT NULL,
    "Title" TEXT NOT NULL,
    "AssessmentType" TEXT NOT NULL,
    "DurationMinutes" INTEGER NOT NULL,
    "MaxScore" REAL NOT NULL,
    "WeightPercentage" REAL NOT NULL,
    "IsActive" INTEGER NOT NULL,
    CONSTRAINT "FK_InClassAssessments_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "ClassEnrollments" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ClassEnrollments" PRIMARY KEY AUTOINCREMENT,
    "CourseClassId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "StudentName" TEXT NOT NULL,
    "AdministrativeClass" TEXT NOT NULL,
    "StudentEmail" TEXT NOT NULL,
    "EnrolledAt" TEXT NOT NULL,
    CONSTRAINT "FK_ClassEnrollments_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "EligibilityOverrides" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_EligibilityOverrides" PRIMARY KEY AUTOINCREMENT,
    "CourseClassId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "Decision" TEXT NOT NULL,
    "Reason" TEXT NOT NULL,
    "DecidedByEmail" TEXT NOT NULL,
    "DecidedAtUtc" TEXT NOT NULL,
    CONSTRAINT "FK_EligibilityOverrides_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "Exams" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Exams" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "CourseClassId" INTEGER NULL,
    "Title" TEXT NOT NULL,
    "DurationMinutes" INTEGER NOT NULL,
    "AccessCode" TEXT NOT NULL,
    "RequiresOtp" INTEGER NOT NULL,
    "OtpIssuedAtUtc" TEXT NULL,
    "OtpExpiresAtUtc" TEXT NULL,
    "ParentExamId" INTEGER NULL,
    "VariantCode" TEXT NULL,
    "ExamMode" TEXT NOT NULL,
    "IsActive" INTEGER NOT NULL,
    "IsFinalExam" INTEGER NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    CONSTRAINT "FK_Exams_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id"),
    CONSTRAINT "FK_Exams_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "HomeAssignments" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_HomeAssignments" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "CourseClassId" INTEGER NOT NULL,
    "Title" TEXT NOT NULL,
    "Description" TEXT NULL,
    "Format" TEXT NOT NULL,
    "DeadlineUtc" TEXT NOT NULL,
    "PassThreshold" REAL NOT NULL,
    "MaxRetakeCount" INTEGER NOT NULL,
    "IsActive" INTEGER NOT NULL,
    CONSTRAINT "FK_HomeAssignments_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_HomeAssignments_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "Questions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Questions" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "CourseClassId" INTEGER NULL,
    "RubricCriterionId" INTEGER NULL,
    "InClassAssessmentId" INTEGER NULL,
    "HomeAssignmentId" INTEGER NULL,
    "Type" TEXT NOT NULL,
    "QuestionText" TEXT NOT NULL,
    "OptionA" TEXT NULL,
    "OptionB" TEXT NULL,
    "OptionC" TEXT NULL,
    "OptionD" TEXT NULL,
    "CorrectOption" TEXT NULL,
    "Explanation" TEXT NULL,
    "KeyPoints" TEXT NULL,
    "ProgrammingLanguage" TEXT NULL,
    "StarterCode" TEXT NULL,
    "TestCasesJson" TEXT NULL,
    "Difficulty" TEXT NOT NULL,
    "CloCode" TEXT NOT NULL,
    "BloomLevel" TEXT NOT NULL,
    "IsApproved" INTEGER NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    CONSTRAINT "FK_Questions_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id"),
    CONSTRAINT "FK_Questions_Subjects_SubjectId" FOREIGN KEY ("SubjectId") REFERENCES "Subjects" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "ExamRoomSessions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamRoomSessions" PRIMARY KEY AUTOINCREMENT,
    "InClassAssessmentId" INTEGER NOT NULL,
    "CourseClassId" INTEGER NOT NULL,
    "SessionOtp" TEXT NOT NULL,
    "OtpExpiresAtUtc" TEXT NOT NULL,
    "AllowedIpSubnet" TEXT NOT NULL,
    "Status" TEXT NOT NULL,
    "PublishedAtUtc" TEXT NULL,
    "ClosedAtUtc" TEXT NULL,
    CONSTRAINT "FK_ExamRoomSessions_CourseClasses_CourseClassId" FOREIGN KEY ("CourseClassId") REFERENCES "CourseClasses" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_ExamRoomSessions_InClassAssessments_InClassAssessmentId" FOREIGN KEY ("InClassAssessmentId") REFERENCES "InClassAssessments" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "ExamSessions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamSessions" PRIMARY KEY AUTOINCREMENT,
    "ExamId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "StudentName" TEXT NOT NULL,
    "StartTime" TEXT NOT NULL,
    "EndTime" TEXT NULL,
    "Score" REAL NOT NULL,
    "OriginalScore" REAL NULL,
    "GradingStatus" TEXT NOT NULL DEFAULT 'AutoGraded',
    "Status" TEXT NOT NULL,
    "AiFeedback" TEXT NULL,
    "LecturerFeedback" TEXT NULL,
    "ReviewedBy" TEXT NULL,
    "ReviewedAt" TEXT NULL,
    CONSTRAINT "FK_ExamSessions_Exams_ExamId" FOREIGN KEY ("ExamId") REFERENCES "Exams" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "HomeSubmissions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_HomeSubmissions" PRIMARY KEY AUTOINCREMENT,
    "HomeAssignmentId" INTEGER NOT NULL,
    "StudentCode" TEXT COLLATE NOCASE NOT NULL,
    "AttemptNumber" INTEGER NOT NULL,
    "Result" TEXT NOT NULL,
    "RawPercent" REAL NOT NULL,
    "AnswerText" TEXT NULL,
    "FailReason" TEXT NULL,
    "Status" TEXT NOT NULL,
    "SubmittedAtUtc" TEXT NOT NULL,
    "LecturerNote" TEXT NULL,
    "GradedBy" TEXT NULL,
    "AiFeedback" TEXT NULL,
    "AiCriteriaJson" TEXT NULL,
    "AiError" TEXT NULL,
    "AiSuggestedResult" TEXT NULL,
    "AiFlags" TEXT NULL,
    CONSTRAINT "FK_HomeSubmissions_HomeAssignments_HomeAssignmentId" FOREIGN KEY ("HomeAssignmentId") REFERENCES "HomeAssignments" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "RubricCriteria" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_RubricCriteria" PRIMARY KEY AUTOINCREMENT,
    "InClassAssessmentId" INTEGER NULL,
    "HomeAssignmentId" INTEGER NULL,
    "Title" TEXT NOT NULL,
    "Points" REAL NOT NULL,
    "SortOrder" INTEGER NOT NULL,
    CONSTRAINT "FK_RubricCriteria_HomeAssignments_HomeAssignmentId" FOREIGN KEY ("HomeAssignmentId") REFERENCES "HomeAssignments" ("Id"),
    CONSTRAINT "FK_RubricCriteria_InClassAssessments_InClassAssessmentId" FOREIGN KEY ("InClassAssessmentId") REFERENCES "InClassAssessments" ("Id")
);


CREATE TABLE IF NOT EXISTS "AiRubrics" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_AiRubrics" PRIMARY KEY AUTOINCREMENT,
    "SubjectId" INTEGER NOT NULL,
    "InClassAssessmentId" INTEGER NULL,
    "HomeAssignmentId" INTEGER NULL,
    "ExamId" INTEGER NULL,
    "AssessmentContext" TEXT NOT NULL,
    "QuestionText" TEXT NOT NULL,
    "ExpectedAnswer" TEXT NOT NULL,
    "RubricJson" TEXT NOT NULL,
    "Status" TEXT NOT NULL,
    "Grounded" INTEGER NOT NULL,
    "DocumentIdsJson" TEXT NULL,
    "CreatedByEmail" TEXT NOT NULL,
    "CreatedAtUtc" TEXT NOT NULL,
    "ApprovedByEmail" TEXT NULL,
    "ApprovedAtUtc" TEXT NULL,
    "UpdatedAtUtc" TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS "ExamQuestions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamQuestions" PRIMARY KEY AUTOINCREMENT,
    "ExamId" INTEGER NOT NULL,
    "QuestionId" INTEGER NOT NULL,
    "SnapshotJson" TEXT NULL,
    CONSTRAINT "FK_ExamQuestions_Exams_ExamId" FOREIGN KEY ("ExamId") REFERENCES "Exams" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_ExamQuestions_Questions_QuestionId" FOREIGN KEY ("QuestionId") REFERENCES "Questions" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "HomeAssignmentQuestions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_HomeAssignmentQuestions" PRIMARY KEY AUTOINCREMENT,
    "HomeAssignmentId" INTEGER NOT NULL,
    "QuestionId" INTEGER NOT NULL,
    "SortOrder" INTEGER NOT NULL,
    "SnapshotJson" TEXT NULL,
    CONSTRAINT "FK_HomeAssignmentQuestions_HomeAssignments_HomeAssignmentId" FOREIGN KEY ("HomeAssignmentId") REFERENCES "HomeAssignments" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_HomeAssignmentQuestions_Questions_QuestionId" FOREIGN KEY ("QuestionId") REFERENCES "Questions" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "CodeSubmissions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_CodeSubmissions" PRIMARY KEY AUTOINCREMENT,
    "ExamRoomSessionId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "StoredPath" TEXT NOT NULL,
    "OriginalFileName" TEXT NOT NULL,
    "FileSize" INTEGER NOT NULL,
    "Language" TEXT NOT NULL,
    "Status" TEXT NOT NULL,
    "AiSuggestedScore" REAL NULL,
    "AiFeedback" TEXT NULL,
    "Score" REAL NULL,
    "FeedbackReport" TEXT NULL,
    "GradedAtUtc" TEXT NULL,
    CONSTRAINT "FK_CodeSubmissions_ExamRoomSessions_ExamRoomSessionId" FOREIGN KEY ("ExamRoomSessionId") REFERENCES "ExamRoomSessions" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "ExamRoomJoins" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamRoomJoins" PRIMARY KEY AUTOINCREMENT,
    "ExamRoomSessionId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "JoinedAtUtc" TEXT NOT NULL,
    "ClientIp" TEXT NOT NULL,
    "FailedOtpCount" INTEGER NOT NULL,
    "LockedUntilUtc" TEXT NULL,
    "IsAuthorized" INTEGER NOT NULL,
    CONSTRAINT "FK_ExamRoomJoins_ExamRoomSessions_ExamRoomSessionId" FOREIGN KEY ("ExamRoomSessionId") REFERENCES "ExamRoomSessions" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "CheatingLogs" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_CheatingLogs" PRIMARY KEY AUTOINCREMENT,
    "ExamSessionId" INTEGER NOT NULL,
    "StudentCode" TEXT NOT NULL,
    "ViolationType" TEXT NOT NULL,
    "Details" TEXT NOT NULL,
    "Timestamp" TEXT NOT NULL,
    CONSTRAINT "FK_CheatingLogs_ExamSessions_ExamSessionId" FOREIGN KEY ("ExamSessionId") REFERENCES "ExamSessions" ("Id") ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS "ExamAnswers" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ExamAnswers" PRIMARY KEY AUTOINCREMENT,
    "ExamSessionId" INTEGER NOT NULL,
    "QuestionId" INTEGER NOT NULL,
    "SelectedOption" TEXT NULL,
    "EssayAnswer" TEXT NULL,
    "CodeAnswer" TEXT NULL,
    "AiSuggestedScore" REAL NULL,
    "Score" REAL NOT NULL,
    "GradingStatus" TEXT NOT NULL DEFAULT 'AutoGraded',
    "LecturerScore" REAL NULL,
    "LecturerComment" TEXT NULL,
    "AiFeedback" TEXT NULL,
    CONSTRAINT "FK_ExamAnswers_ExamSessions_ExamSessionId" FOREIGN KEY ("ExamSessionId") REFERENCES "ExamSessions" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_ExamAnswers_Questions_QuestionId" FOREIGN KEY ("QuestionId") REFERENCES "Questions" ("Id") ON DELETE CASCADE
);
