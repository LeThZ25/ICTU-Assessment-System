using Microsoft.Data.Sqlite;

namespace backend_api.Data;

/// <summary>
/// Online-consistent SQLite snapshots and offline restores. A restore must run
/// with the web application stopped to avoid conflicting database writers.
/// </summary>
public static class SqliteDatabaseMaintenance
{
    public static void Backup(string databasePath, string backupPath)
    {
        CopySnapshot(databasePath, backupPath, replaceExisting: false);
    }

    /// <returns>Path to the preserved pre-restore database, or null for a new destination.</returns>
    public static string? Restore(string backupPath, string databasePath, bool replaceExisting)
    {
        return CopySnapshot(backupPath, databasePath, replaceExisting);
    }

    private static string? CopySnapshot(string sourcePath, string destinationPath, bool replaceExisting)
    {
        var source = Path.GetFullPath(sourcePath);
        var destination = Path.GetFullPath(destinationPath);
        if (string.Equals(source, destination, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Source and destination must be different SQLite files.");
        if (!File.Exists(source))
            throw new FileNotFoundException("SQLite source file does not exist.", source);

        var hasExistingDestination = File.Exists(destination);
        if (hasExistingDestination && !replaceExisting)
            throw new IOException("Destination exists. Restore requires explicit --overwrite.");
        if (File.Exists(destination + "-wal") || File.Exists(destination + "-shm"))
            throw new IOException("Destination has SQLite WAL sidecars. Stop the app and checkpoint the database before restoring.");

        var destinationDirectory = Path.GetDirectoryName(destination)!;
        if (!Directory.Exists(destinationDirectory))
            throw new DirectoryNotFoundException($"Destination directory does not exist: {destinationDirectory}");

        Verify(source);
        var pendingPath = destination + ".pending-" + Guid.NewGuid().ToString("N");
        try
        {
            using (var sourceConnection = Open(source, SqliteOpenMode.ReadOnly))
            using (var destinationConnection = Open(pendingPath, SqliteOpenMode.ReadWriteCreate))
                sourceConnection.BackupDatabase(destinationConnection);

            Verify(pendingPath);
            if (!hasExistingDestination)
            {
                File.Move(pendingPath, destination);
                return null;
            }

            // Atomic replacement keeps the previous database for recovery.
            var preservedPath = destination + ".before-restore-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss")
                + "-" + Guid.NewGuid().ToString("N") + ".db";
            File.Replace(pendingPath, destination, preservedPath);
            return preservedPath;
        }
        finally
        {
            if (File.Exists(pendingPath)) File.Delete(pendingPath);
        }
    }

    public static void Verify(string databasePath)
    {
        using var connection = Open(Path.GetFullPath(databasePath), SqliteOpenMode.ReadOnly);
        using var check = connection.CreateCommand();
        check.CommandText = "PRAGMA integrity_check;";
        if (!string.Equals(check.ExecuteScalar()?.ToString(), "ok", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("SQLite integrity_check did not pass.");
    }

    private static SqliteConnection Open(string path, SqliteOpenMode mode)
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = path,
            Mode = mode,
            Pooling = false,
            DefaultTimeout = 10
        }.ToString());
        connection.Open();
        return connection;
    }
}
