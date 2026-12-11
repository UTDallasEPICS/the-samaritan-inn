# Adding a Resident

**Who:** Admins

## Pages involved

| Page | Path | What happens there |
| --- | --- | --- |
| Manage Users | `/admin-users` | List of accounts, link to add a resident |
| Add Resident | `/admin-users/create` | Enter the resident's details and create the account |
| Set Password | `/auth/reset-password` | The resident sets their password from the email (resident's side) |

## Steps

1. From the profile menu, open **Manage Users**, then **Add Resident**.
2. Enter the resident's name and email and create the account.
3. The page shows a temporary password once. Give it to the resident.
4. The resident also gets a "set your password" email (valid for 72 hours).
5. The resident finishes setup as described in [[Logging In and Account Setup|Workflow-Logging-In-and-Account-Setup]].

Emails are sent only if the SMTP settings are filled in in `.env` (see `DEVELOPMENT.md`). In local development without them, the email is printed in the terminal instead.
