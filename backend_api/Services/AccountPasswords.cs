using backend_api.Models;
using Microsoft.AspNetCore.Identity;

namespace backend_api.Services;

public static class AccountPasswords
{
    private static readonly PasswordHasher<UserAccount> Hasher = new();
    public static string? Validate(string? password) => password is { Length: >= 12 and <= 128 } &&
        !string.IsNullOrWhiteSpace(password) ? null : "Mật khẩu phải có từ 12 đến 128 ký tự.";

    public static void Set(UserAccount user, string password)
    {
        var error = Validate(password);
        if (error != null) throw new ArgumentException(error);
        user.PasswordHash = Hasher.HashPassword(user, password);
        user.PasswordVersion = Guid.NewGuid().ToString("N");
        user.PasswordFailedAttempts = 0;
        user.PasswordLockedUntilUtc = null;
    }

    public static bool Verify(UserAccount user, string password)
    {
        if (string.IsNullOrEmpty(user.PasswordHash)) return false;
        try
        {
            var result = Hasher.VerifyHashedPassword(user, user.PasswordHash, password);
            if (result == PasswordVerificationResult.Failed) return false;
            if (result == PasswordVerificationResult.SuccessRehashNeeded)
                user.PasswordHash = Hasher.HashPassword(user, password);
            return true;
        }
        catch (FormatException) { return false; }
    }
}
