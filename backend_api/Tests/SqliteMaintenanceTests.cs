using backend_api.Data;
using Microsoft.Data.Sqlite;

internal static class SqliteMaintenanceTests
{
    public static void Run(Action<bool, string> check)
    {
        using var schema = new SqliteConnection("Data Source=:memory:");
        schema.Open();
        using (var partial = schema.CreateCommand())
        {
            partial.CommandText = "CREATE TABLE Subjects (Id INTEGER PRIMARY KEY); INSERT INTO Subjects VALUES (1);";
            partial.ExecuteNonQuery();
        }
        try
        {
            SqliteSchemaVersioning.EnsureCurrent(schema);
            throw new InvalidOperationException("Incomplete schema unexpectedly accepted.");
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("is missing"))
        {
            using var table = schema.CreateCommand();
            table.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE name IN ('SchemaMigrations', 'Users')";
            check(Convert.ToInt32(table.ExecuteScalar()) == 0,
                "incomplete SQLite schema rolls back the version ledger");
            table.CommandText = "SELECT COUNT(*) FROM pragma_table_info('Subjects')";
            check(Convert.ToInt32(table.ExecuteScalar()) == 1, "failed SQLite migration rolls back added legacy columns");
        }

        using var newVersion = new SqliteConnection("Data Source=:memory:");
        newVersion.Open();
        using (var command = newVersion.CreateCommand())
        {
            command.CommandText = "CREATE TABLE SchemaMigrations (Version INTEGER PRIMARY KEY, Description TEXT, AppliedAtUtc TEXT); INSERT INTO SchemaMigrations VALUES (99, 'future', '2026-11-21');";
            command.ExecuteNonQuery();
        }
        try
        {
            SqliteSchemaVersioning.EnsureCurrent(newVersion);
            throw new InvalidOperationException("Future schema version unexpectedly accepted.");
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("newer"))
        {
            check(true, "SQLite prevents older code from opening a future schema");
        }

        using var legacy = new SqliteConnection("Data Source=:memory:;Foreign Keys=True");
        legacy.Open();
        SqliteSchemaVersioning.EnsureCurrent(legacy);
        using var legacySql = legacy.CreateCommand();
        legacySql.CommandText = """
            DELETE FROM SchemaMigrations WHERE Version > 1;
            PRAGMA foreign_keys=OFF;
            INSERT INTO ExamSessions (Id, ExamId, StudentCode, StudentName, StartTime, Score, Status)
            VALUES (38, 83, 'TEST', 'Fixture student', '2026-11-21', 7, 'Submitted');
            PRAGMA foreign_keys=ON;
            """;
        legacySql.ExecuteNonQuery();
        SqliteSchemaVersioning.EnsureCurrent(legacy);
        legacySql.CommandText = "SELECT Score FROM ExamSessions WHERE Id = 38 AND ExamId = 83";
        check(Convert.ToDouble(legacySql.ExecuteScalar()) == 7, "SQLite v2 preserves historical sessions whose exams were deleted");
        legacySql.CommandText = """
            INSERT INTO ExamSessions (ExamId, StudentCode, StudentName, StartTime, Score, Status)
            VALUES (999, 'TEST', 'Fixture student', '2026-11-21', 0, 'InExam');
            """;
        try
        {
            legacySql.ExecuteNonQuery();
            throw new InvalidOperationException("New orphaned session unexpectedly accepted.");
        }
        catch (SqliteException ex) when (ex.SqliteExtendedErrorCode == 787)
        {
            check(true, "SQLite still rejects new exam sessions with missing parent exams");
        }

        var directory = Path.Combine(AppContext.BaseDirectory, "ictu-sqlite-maintenance-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var database = Path.Combine(directory, "sample.db");
            var backup = Path.Combine(directory, "backup.db");
            using (var connection = new SqliteConnection($"Data Source={database};Pooling=False"))
            {
                connection.Open();
                using var create = connection.CreateCommand();
                create.CommandText = "CREATE TABLE Entries (Id INTEGER PRIMARY KEY, Title TEXT NOT NULL); INSERT INTO Entries VALUES (1, 'before');";
                create.ExecuteNonQuery();
                SqliteDatabaseMaintenance.Backup(database, backup);
            }
            check(File.Exists(backup), "SQLite online snapshot is created while source connection is open");
            using (var connection = new SqliteConnection($"Data Source={database};Pooling=False"))
            {
                connection.Open();
                using var change = connection.CreateCommand();
                change.CommandText = "UPDATE Entries SET Title = 'after' WHERE Id = 1";
                change.ExecuteNonQuery();
            }

            try
            {
                SqliteDatabaseMaintenance.Restore(backup, database, replaceExisting: false);
                throw new InvalidOperationException("Restore unexpectedly replaced existing database.");
            }
            catch (IOException)
            {
                check(true, "SQLite restore requires explicit permission to replace a database");
            }

            var preserved = SqliteDatabaseMaintenance.Restore(backup, database, replaceExisting: true);
            check(preserved != null && File.Exists(preserved), "SQLite restore preserves its previous database");
            using (var restored = new SqliteConnection($"Data Source={database};Pooling=False"))
            {
                restored.Open();
                using var query = restored.CreateCommand();
                query.CommandText = "SELECT Title FROM Entries WHERE Id = 1";
                check(query.ExecuteScalar()?.ToString() == "before", "SQLite restore reproduces the backed up data");
            }
            using (var original = new SqliteConnection($"Data Source={preserved};Pooling=False"))
            {
                original.Open();
                using var query = original.CreateCommand();
                query.CommandText = "SELECT Title FROM Entries WHERE Id = 1";
                check(query.ExecuteScalar()?.ToString() == "after", "pre-restore backup keeps the overwritten data");
            }

            // T02: full LCMS schema, exam question snapshot and both audit histories.
            var populated = Path.Combine(directory, "populated-lcms.db");
            var populatedBackup = Path.Combine(directory, "populated-lcms-backup.db");
            using (var connection = new SqliteConnection($"Data Source={populated};Pooling=False;Foreign Keys=True"))
            {
                connection.Open();
                SqliteSchemaVersioning.EnsureCurrent(connection, seedDevelopment: true);
                using var insert = connection.CreateCommand();
                insert.CommandText = """
                    INSERT INTO Exams (Id, SubjectId, CourseClassId, Title, DurationMinutes, AccessCode,
                        RequiresOtp, ExamMode, IsActive, IsFinalExam, CreatedAt)
                    VALUES (9001, 1, 1, 'Restorable assessment', 30, '', 1, 'monitoring', 1, 0, '2026-11-21');
                    INSERT INTO ExamQuestions (ExamId, QuestionId, SnapshotJson)
                    VALUES (9001, 1, '{"questionText":"Original snapshot","correctOption":"C"}');
                    INSERT INTO ExamSessions (Id, ExamId, StudentCode, StudentName, StartTime,
                        Score, GradingStatus, Status)
                    VALUES (9001, 9001, 'DTC205122001', 'Synthetic student', '2026-11-21',
                        7.5, 'Final', 'Submitted');
                    INSERT INTO ExamSessionAudits (ExamSessionId, Action, ActorEmail, ChangedAtUtc,
                        BeforeJson, AfterJson)
                    VALUES (9001, 'OverrideScore', 'gv_nguyenvana@ictu.edu.vn', '2026-11-21',
                        '{"score":5}', '{"score":7.5}');
                    INSERT INTO AdminAudits (ActorEmail, Action, TargetType, TargetId,
                        BeforeJson, AfterJson, ChangedAtUtc)
                    VALUES ('admin_lcms@ictu.edu.vn', 'UpdateAccount', 'UserAccount', 1,
                        '{"active":false}', '{"active":true}', '2026-11-21');
                    """;
                insert.ExecuteNonQuery();
                SqliteDatabaseMaintenance.Backup(populated, populatedBackup);
            }
            check(File.Exists(populatedBackup), "populated LCMS SQLite online backup exists");
            var expectedState = ReadLcmsState(populated);
            check(expectedState["SchemaVersion"] == SqliteSchemaVersioning.CurrentVersion.ToString(),
                "populated LCMS database has expected migration version");
            check(expectedState["ExamQuestionsSnapshot"].Contains("Original snapshot") &&
                expectedState["ExamSessionAudits"] == "1" && expectedState["AdminAudits"] == "1",
                "LCMS backup fixture includes immutable question snapshot and both audit histories");

            using (var connection = new SqliteConnection($"Data Source={populated};Pooling=False;Foreign Keys=True"))
            {
                connection.Open();
                using var modify = connection.CreateCommand();
                modify.CommandText = "UPDATE ExamSessions SET Score = 1 WHERE Id = 9001;";
                modify.ExecuteNonQuery();
            }
            var beforeRestore = SqliteDatabaseMaintenance.Restore(populatedBackup, populated, replaceExisting: true);
            check(beforeRestore != null && File.Exists(beforeRestore),
                "populated restore preserves pre-restore SQLite database");
            check(ReadLcmsState(beforeRestore!)["Score"] == "1",
                "pre-restore copy retains subsequent score adjustment");

            var restoredState = ReadLcmsState(populated);
            check(expectedState.Count == restoredState.Count &&
                expectedState.All(entry => restoredState.TryGetValue(entry.Key, out var value) && value == entry.Value),
                "restored LCMS preserves table counts, migration, snapshots, scores and both audits");
            check(restoredState["ForeignKeyViolations"] == "0" && restoredState["Integrity"] == "ok",
                "populated LCMS restore passes foreign-key and SQLite integrity checks");
            Console.WriteLine("LCMS_RESTORE_COUNTS=" + string.Join(",", new[]
            {
                "Subjects", "CourseClasses", "Users", "Questions", "Exams", "ExamQuestions",
                "ExamSessions", "ExamSessionAudits", "AdminAudits", "SchemaMigrations"
            }.Select(name => $"{name}:{restoredState[name]}")));
            using (var connection = new SqliteConnection($"Data Source={populated};Pooling=False;Foreign Keys=True"))
            {
                connection.Open();
                SqliteSchemaVersioning.EnsureCurrent(connection);
                SqliteSchemaVersioning.EnsureCurrent(connection);
            }
            var restartedState = ReadLcmsState(populated);
            check(expectedState.All(entry => restartedState.TryGetValue(entry.Key, out var value) && value == entry.Value),
                "LCMS migration is idempotent and survives reopen after restore");
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    private static Dictionary<string, string> ReadLcmsState(string path)
    {
        using var connection = new SqliteConnection($"Data Source={path};Pooling=False;Foreign Keys=True");
        connection.Open();
        var state = new Dictionary<string, string>();
        foreach (var table in new[]
        {
            "Subjects", "CourseClasses", "Users", "Questions", "Exams", "ExamQuestions",
            "ExamSessions", "ExamSessionAudits", "AdminAudits", "SchemaMigrations"
        })
        {
            using var count = connection.CreateCommand();
            count.CommandText = $"SELECT COUNT(*) FROM \"{table}\"";
            state[table] = count.ExecuteScalar()!.ToString()!;
        }
        foreach (var (name, sql) in new (string Name, string Sql)[]
        {
            ("SchemaVersion", "SELECT MAX(Version) FROM SchemaMigrations"),
            ("ExamQuestionsSnapshot", "SELECT SnapshotJson FROM ExamQuestions WHERE ExamId = 9001"),
            ("Score", "SELECT Score FROM ExamSessions WHERE Id = 9001"),
            ("ExamAuditHistory", "SELECT BeforeJson || ' -> ' || AfterJson FROM ExamSessionAudits WHERE ExamSessionId = 9001"),
            ("AdminAuditHistory", "SELECT BeforeJson || ' -> ' || AfterJson FROM AdminAudits WHERE TargetId = 1"),
            ("ForeignKeyViolations", "SELECT COUNT(*) FROM pragma_foreign_key_check"),
            ("Integrity", "PRAGMA integrity_check")
        })
        {
            using var query = connection.CreateCommand();
            query.CommandText = sql;
            state[name] = query.ExecuteScalar()?.ToString() ?? "";
        }
        return state;
    }
}
