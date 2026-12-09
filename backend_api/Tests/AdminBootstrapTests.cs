using backend_api.Data;
using backend_api.Models;
using backend_api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class AdminBootstrapTests
{
    public static void Run(Action<bool, string> check)
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        connection.Open();
        using var db = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection).Options);
        db.Database.EnsureCreated();
        db.Users.AddRange(
            new UserAccount { Email = "demo_admin@ictu.edu.vn", Role = "Admin" },
            new UserAccount { Email = "dtc235340030@ictu.edu.vn", Role = "Student", StudentCode = "DTC235340030", IsActive = false, AuthProvider = "Microsoft" });
        db.SaveChanges();
        AdminBootstrap.EnsureConfiguredAccount(db, " DTC235340030@ictu.edu.vn ");
        var account = db.Users.Single(user => user.Email == "dtc235340030@ictu.edu.vn");
        check(account.Role == "Admin" && account.IsActive && account.AuthProvider == "Google" && account.StudentCode == null,
            "Configured administrator is provisioned even when a demo admin already exists");
        AdminBootstrap.EnsureConfiguredAccount(db, "dtc235340030@ictu.edu.vn");
        check(db.Users.Count(user => user.Email == account.Email) == 1 &&
            db.Users.Single(user => user.Email == "demo_admin@ictu.edu.vn").Role == "Admin",
            "Administrator provisioning is repeatable and preserves other administrators");
        AdminBootstrap.EnsureConfiguredAccount(db, "new_admin@ictu.edu.vn");
        check(db.Users.Single(user => user.Email == "new_admin@ictu.edu.vn").Role == "Admin",
            "Configured administrator is created when the account is absent");
    }
}
