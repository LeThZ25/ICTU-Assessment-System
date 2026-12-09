using System.Text.RegularExpressions;
using backend_api.Data;
using backend_api.Models;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Services;

public static class AdminBootstrap
{
    public static void EnsureConfiguredAccount(ApplicationDbContext db, string? configuredEmail, string? initialPassword = null)
    {
        if (string.IsNullOrWhiteSpace(configuredEmail)) return;
        var email = configuredEmail.Trim().ToLowerInvariant();
        if (!Regex.IsMatch(email, @"^[^@\s]+@ictu\.edu\.vn$"))
            throw new InvalidOperationException("Admin:BootstrapEmail must be an ICTU email address.");

        // The operator explicitly selects this account, including databases containing a demo administrator.
        using var transaction = db.Database.BeginTransaction();
        var matches = db.Users.Where(user => user.Email.Trim().ToUpper() == email.ToUpper())
            .OrderBy(user => user.Id).Take(2).ToList();
        if (matches.Count > 1)
            throw new InvalidOperationException("Admin:BootstrapEmail matches multiple database accounts.");
        var account = matches.SingleOrDefault();
        if (account == null)
        {
            account = new UserAccount { Email = email, FullName = "Quản trị viên LCMS", Department = "Quản trị hệ thống" };
            db.Users.Add(account);
        }
        account.Email = email;
        account.Role = "Admin";
        account.StudentCode = null;
        account.AuthProvider = "Google";
        account.IsActive = true;
        if (!string.IsNullOrEmpty(initialPassword) && string.IsNullOrEmpty(account.PasswordHash))
            AccountPasswords.Set(account, initialPassword);
        db.SaveChanges();
        transaction.Commit();
    }
}
