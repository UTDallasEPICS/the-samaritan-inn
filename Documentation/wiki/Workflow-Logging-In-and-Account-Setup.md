# Logging In and Account Setup

**Who:** Everyone

## Pages involved

| Page | Path | What happens there |
| --- | --- | --- |
| Login | `/auth/login` | Log in with email and password |
| Reset / Set Password | `/auth/reset-password` | Set a password from an emailed link |
| Forgot Password | `/auth/forgot-password` | Request a password reset email |
| Profile | `/profile` | See account details, edit your name, log out |
| Unauthorized | `/auth/unauthorized` | Shown when a logged-out visitor opens the home page |

## Steps

**First login (new resident)**

1. An admin creates the account (see [[Adding a Resident|Workflow-Adding-a-Resident]]). The resident gets a temporary password from the admin and a "set your password" email.
2. The resident either logs in on **Login** with the temporary password, or opens the email link (valid for 72 hours) and chooses a password on **Set Password**.
3. Setting a password from the email link confirms the account's email address.

**Forgotten password**

1. On **Login**, choose "Forgot password?" to open **Forgot Password** and enter your email.
2. Open the emailed link (valid for 1 hour) and choose a new password on **Reset Password**.
3. Log in on **Login** with the new password.

**Logging out:** open **Profile** from the menu and choose Logout.

Each emailed link works only once, and only the newest link for an account works.
