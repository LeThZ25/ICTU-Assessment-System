using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Data;

public static class SqliteSchemaVersioning
{
    public const int CurrentVersion = 4;

    // Defaults match the legacy upgrader so existing attempts and admission rules are unchanged.
    private static readonly (string Table, string Column, string Definition)[] LegacyColumns =
    [
        ("CourseClasses", "DayOfWeek", "TEXT DEFAULT 'Thứ Tư'"),
        ("CourseClasses", "LearningMode", "TEXT DEFAULT 'Thực hành phòng Lab'"),
        ("CourseClasses", "ScheduleDescription", "TEXT DEFAULT 'Thứ Tư • Tiết 1-3 • Lab 302-C1'"),
        ("CourseClasses", "Shift", "TEXT DEFAULT 'Tiết 1-3 (07:00 - 09:25)'"),
        ("Documents", "ExtractStatus", "TEXT DEFAULT 'Pending'"),
        ("Documents", "ExtractedContentText", "TEXT NULL"),
        ("Documents", "FilePath", "TEXT NULL"),
        ("Documents", "FileSize", "INTEGER DEFAULT 0"),
        ("Documents", "FileType", "TEXT DEFAULT 'txt'"),
        ("ExamAnswers", "AiSuggestedScore", "REAL NULL"),
        ("ExamAnswers", "CodeAnswer", "TEXT NULL"),
        ("ExamAnswers", "GradingStatus", "TEXT NOT NULL DEFAULT 'AutoGraded'"),
        ("ExamAnswers", "LecturerComment", "TEXT NULL"),
        ("ExamAnswers", "LecturerScore", "REAL NULL"),
        ("ExamQuestions", "SnapshotJson", "TEXT NULL"),
        ("ExamRoomJoins", "IsAuthorized", "INTEGER NOT NULL DEFAULT 0"),
        ("ExamSessions", "GradingStatus", "TEXT NOT NULL DEFAULT 'AutoGraded'"),
        ("ExamSessions", "LecturerFeedback", "TEXT NULL"),
        ("ExamSessions", "OriginalScore", "REAL NULL"),
        ("ExamSessions", "ReviewedAt", "TEXT NULL"),
        ("ExamSessions", "ReviewedBy", "TEXT NULL"),
        ("Exams", "CourseClassId", "INTEGER NULL"),
        ("Exams", "ExamMode", "TEXT NOT NULL DEFAULT 'kiosk'"),
        ("Exams", "IsFinalExam", "INTEGER NOT NULL DEFAULT 0"),
        ("Exams", "OtpExpiresAtUtc", "TEXT NULL"),
        ("Exams", "OtpIssuedAtUtc", "TEXT NULL"),
        ("Exams", "ParentExamId", "INTEGER NULL"),
        ("Exams", "RequiresOtp", "INTEGER NOT NULL DEFAULT 0"),
        ("Exams", "VariantCode", "TEXT NULL"),
        ("HomeAssignmentQuestions", "SnapshotJson", "TEXT NULL"),
        ("HomeSubmissions", "AnswerText", "TEXT NULL"),
        ("Questions", "BloomLevel", "TEXT DEFAULT 'Thông hiểu'"),
        ("Questions", "CloCode", "TEXT DEFAULT 'CLO1'"),
        ("Questions", "CourseClassId", "INTEGER NULL"),
        ("Questions", "HomeAssignmentId", "INTEGER NULL"),
        ("Questions", "InClassAssessmentId", "INTEGER NULL"),
        ("Questions", "ProgrammingLanguage", "TEXT DEFAULT 'sql'"),
        ("Questions", "RubricCriterionId", "INTEGER NULL"),
        ("Questions", "StarterCode", "TEXT NULL"),
        ("Questions", "TestCasesJson", "TEXT NULL"),
        ("Subjects", "Department", "TEXT DEFAULT 'Bộ môn Hệ thống thông tin'"),
        ("Subjects", "DiscussionHours", "INTEGER DEFAULT 0"),
        ("Subjects", "ExamFormat", "TEXT DEFAULT 'Thực hành'"),
        ("Subjects", "Faculty", "TEXT DEFAULT 'Khoa Công nghệ thông tin'"),
        ("Subjects", "FinalExamType", "TEXT DEFAULT 'Thực hành'"),
        ("Subjects", "HomeFailBanThresholdPercent", "REAL DEFAULT 30.0"),
        ("Subjects", "PeriodicExamHours", "INTEGER DEFAULT 3"),
        ("Subjects", "PracticeCredits", "INTEGER DEFAULT 1"),
        ("Subjects", "PracticeHours", "INTEGER DEFAULT 27"),
        ("Subjects", "SelfStudyHours", "INTEGER DEFAULT 90"),
        ("Subjects", "TheoryHours", "INTEGER DEFAULT 30"),
        ("Subjects", "TotalCredits", "INTEGER DEFAULT 3"),
        ("Subjects", "TotalHours", "INTEGER DEFAULT 150"),
        ("Users", "IsActive", "INTEGER NOT NULL DEFAULT 1"),
        ("Users", "Title", "TEXT DEFAULT 'Giảng viên'"),
    ];

    public static void Migrate(ApplicationDbContext db, bool seedDevelopment)
    {
        db.Database.OpenConnection();
        try
        {
            var connection = (SqliteConnection)db.Database.GetDbConnection();
            EnsureCurrent(connection, seedDevelopment);
            // WAL is a persistent database setting and SQLite requires it outside a transaction.
            Execute(connection, null, "PRAGMA journal_mode=WAL;");
        }
        finally
        {
            db.Database.CloseConnection();
        }
    }

    public static void EnsureCurrent(SqliteConnection connection, bool seedDevelopment = false)
    {
        // Acquire the write lock before inspecting the ledger so concurrent startups agree
        // on which migration runs and the schema/data changes commit with its version.
        using var transaction = connection.BeginTransaction(deferred: false);
        var tablesSql = LoadSql("V002-Tables.sql");
        var existingTables = TableNames(connection, transaction);
        Execute(connection, transaction, """
            CREATE TABLE IF NOT EXISTS "SchemaMigrations" (
                "Version" INTEGER NOT NULL PRIMARY KEY,
                "Description" TEXT NOT NULL,
                "AppliedAtUtc" TEXT NOT NULL
            );
            """);

        using var read = CreateCommand(connection, transaction, "SELECT COALESCE(MAX(Version), 0) FROM SchemaMigrations");
        var version = Convert.ToInt32(read.ExecuteScalar());
        if (version > CurrentVersion)
            throw new InvalidOperationException("SQLite database schema is newer than this application version.");

        if (version < 2)
        {
            var isEmpty = existingTables.All(name => name == "SchemaMigrations");
            if (!isEmpty && !existingTables.Contains("Subjects"))
                throw new InvalidOperationException("SQLite database is missing the LCMS Subjects table.");

            var orphanedSessions = ReadForeignKeyViolations(connection, transaction)
                .Where(violation => violation.Table == "ExamSessions" && violation.Parent == "Exams")
                .ToHashSet();

            Execute(connection, transaction, tablesSql);
            foreach (var missingColumn in LegacyColumns.GroupBy(c => c.Table))
            {
                var columns = ColumnNames(connection, transaction, missingColumn.Key);
                foreach (var (table, column, definition) in missingColumn)
                    if (!columns.Contains(column))
                        Execute(connection, transaction, $"ALTER TABLE \"{table}\" ADD COLUMN \"{column}\" {definition};");
            }
            ValidateColumns(connection, transaction, tablesSql);
            SqlitePerformanceIndexes.EnsureCreated(connection, transaction);
            Execute(connection, transaction, LoadSql("V002-Indexes.sql"));
            if (isEmpty && seedDevelopment)
                Execute(connection, transaction, LoadSql("DevelopmentSeed.sql"));
            Execute(connection, transaction, LoadSql("V002-Snapshots.sql"));

            var retainedOrphans = 0;
            foreach (var violation in ReadForeignKeyViolations(connection, transaction))
            {
                // Some legacy databases deleted exams while foreign keys were disabled.
                // Preserve the existing attempt records and enforce foreign keys on new writes.
                if (!orphanedSessions.Contains(violation))
                    throw new InvalidOperationException($"SQLite foreign-key violation in {violation.Table} (row {violation.RowId}).");
                retainedOrphans++;
            }
            if (retainedOrphans > 0)
                Console.Error.WriteLine($"SQLite migration preserved {retainedOrphans} legacy exam sessions whose exams are missing.");

            using var record = CreateCommand(connection, transaction, """
                INSERT INTO SchemaMigrations (Version, Description, AppliedAtUtc)
                VALUES (2, 'Transactional LCMS schema and legacy upgrade', $appliedAt);
                """);
            record.Parameters.AddWithValue("$appliedAt", DateTime.UtcNow.ToString("O"));
            record.ExecuteNonQuery();
        }

        if (version < 3)
        {
            if (!ColumnNames(connection, transaction, "ExamRoomSessions").Contains("SubmissionDeadlineUtc"))
                Execute(connection, transaction, "ALTER TABLE \"ExamRoomSessions\" ADD COLUMN \"SubmissionDeadlineUtc\" TEXT NULL;");

            using var record = CreateCommand(connection, transaction, """
                INSERT INTO SchemaMigrations (Version, Description, AppliedAtUtc)
                VALUES (3, 'Exam room server submission deadline', $appliedAt);
                """);
            record.Parameters.AddWithValue("$appliedAt", DateTime.UtcNow.ToString("O"));
            record.ExecuteNonQuery();
        }

        if (version < 4)
        {
            foreach (var (column, definition) in new[]
            {
                ("PasswordHash", "TEXT NULL"), ("PasswordVersion", "TEXT NULL"),
                ("PasswordFailedAttempts", "INTEGER NOT NULL DEFAULT 0"), ("PasswordLockedUntilUtc", "TEXT NULL")
            })
                if (!ColumnNames(connection, transaction, "Users").Contains(column))
                    Execute(connection, transaction, $"ALTER TABLE \"Users\" ADD COLUMN \"{column}\" {definition};");
            using var record = CreateCommand(connection, transaction,
                "INSERT INTO SchemaMigrations (Version, Description, AppliedAtUtc) VALUES (4, 'Local password authentication', $at)");
            record.Parameters.AddWithValue("$at", DateTime.UtcNow.ToString("O"));
            record.ExecuteNonQuery();
        }

        transaction.Commit();
    }

    private static List<(string Table, long? RowId, string Parent, int ForeignKey)> ReadForeignKeyViolations(
        SqliteConnection connection, SqliteTransaction transaction)
    {
        using var command = CreateCommand(connection, transaction, "PRAGMA foreign_key_check;");
        using var reader = command.ExecuteReader();
        var violations = new List<(string, long?, string, int)>();
        while (reader.Read())
            violations.Add((reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetInt64(1), reader.GetString(2), reader.GetInt32(3)));
        return violations;
    }

    private static void ValidateColumns(SqliteConnection connection, SqliteTransaction transaction, string tablesSql)
    {
        foreach (Match table in Regex.Matches(tablesSql, """CREATE TABLE IF NOT EXISTS "([^"]+)" \(([\s\S]*?)\n\);"""))
        {
            var name = table.Groups[1].Value;
            var columns = ColumnNames(connection, transaction, name);
            foreach (Match column in Regex.Matches(table.Groups[2].Value, "^    \"([^\"]+)\"", RegexOptions.Multiline))
                if (!columns.Contains(column.Groups[1].Value))
                    throw new InvalidOperationException($"SQLite schema upgrade is incomplete: {name}.{column.Groups[1].Value} is missing.");
        }
    }

    private static HashSet<string> ColumnNames(SqliteConnection connection, SqliteTransaction transaction, string table) =>
        ReadNames(connection, transaction, $"PRAGMA table_info(\"{table}\");", 1);

    private static HashSet<string> TableNames(SqliteConnection connection, SqliteTransaction transaction) =>
        ReadNames(connection, transaction,
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';", 0);

    private static HashSet<string> ReadNames(SqliteConnection connection, SqliteTransaction transaction, string sql, int ordinal)
    {
        using var query = CreateCommand(connection, transaction, sql);
        using var rows = query.ExecuteReader();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (rows.Read())
            names.Add(rows.GetString(ordinal));
        return names;
    }

    private static string LoadSql(string filename)
    {
        using var stream = typeof(SqliteSchemaVersioning).Assembly
            .GetManifestResourceStream($"backend_api.Data.Migrations.{filename}")
            ?? throw new InvalidOperationException($"Missing SQLite migration resource {filename}.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd().ReplaceLineEndings("\n");
    }

    private static void Execute(SqliteConnection connection, SqliteTransaction? transaction, string sql)
    {
        using var command = CreateCommand(connection, transaction, sql);
        command.ExecuteNonQuery();
    }

    private static SqliteCommand CreateCommand(SqliteConnection connection, SqliteTransaction? transaction, string sql)
    {
        var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        return command;
    }
}
