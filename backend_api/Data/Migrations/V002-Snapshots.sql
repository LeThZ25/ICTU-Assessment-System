-- Freeze existing question text and grading guidance for records created before snapshots.
CREATE TEMP VIEW "V002_QuestionSnapshots" AS
SELECT "Id", json_object(
        'Id', "Id",
        'SubjectId', "SubjectId",
        'CourseClassId', "CourseClassId",
        'Type', "Type",
        'QuestionText', "QuestionText",
        'OptionA', "OptionA",
        'OptionB', "OptionB",
        'OptionC', "OptionC",
        'OptionD', "OptionD",
        'CorrectOption', "CorrectOption",
        'Explanation', "Explanation",
        'KeyPoints', "KeyPoints",
        'ProgrammingLanguage', "ProgrammingLanguage",
        'StarterCode', "StarterCode",
        'TestCasesJson', "TestCasesJson",
        'Difficulty', "Difficulty",
        'CloCode', "CloCode",
        'BloomLevel', "BloomLevel"
    ) AS "Content"
FROM "Questions";

UPDATE "ExamQuestions" AS link
SET "SnapshotJson" = snapshot."Content"
FROM "V002_QuestionSnapshots" AS snapshot
WHERE link."QuestionId" = snapshot."Id" AND NULLIF(trim(link."SnapshotJson"), '') IS NULL;

UPDATE "HomeAssignmentQuestions" AS link
SET "SnapshotJson" = snapshot."Content"
FROM "V002_QuestionSnapshots" AS snapshot
WHERE link."QuestionId" = snapshot."Id" AND NULLIF(trim(link."SnapshotJson"), '') IS NULL;

DROP VIEW "V002_QuestionSnapshots";
