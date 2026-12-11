# Managing Users

**Who:** Admins

## Pages involved

| Page | Path | What happens there |
| --- | --- | --- |
| Manage Users | `/admin-users` | Every account, with role, email confirmation status and Salesforce link |
| Add Resident | `/admin-users/create` | Create a new resident account |

## Steps

1. From the profile menu, open **Manage Users**.
2. From here an admin can:
   - **Change a role** using the dropdown next to a user. Admins can't change their own role.
   - **See whether a user has confirmed their email**, and **resend the setup email** if not.
   - **Link a resident to their Salesforce record** by entering their Salesforce Client ID or account email.
3. To add someone new, see [[Adding a Resident|Workflow-Adding-a-Resident]]. To make a staff account, create the account and then change its role here.

A role change applies on the server right away. The user's menus update the next time they log in.
