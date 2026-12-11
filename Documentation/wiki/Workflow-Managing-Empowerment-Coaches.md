# Managing Empowerment Coaches

**Who:** Admins

Used when the coach directory is kept in the app (`CASEWORKER_SOURCE="local"` in `.env`). Otherwise coaches come from Salesforce.

## Pages involved

| Page | Path | What happens there |
| --- | --- | --- |
| Manage Empowerment Coaches | `/admin-empowerment-coaches` | Add and edit coach profiles |
| Empowerment Coaches | `/empowerment-coaches` | Where everyone sees the coaches |

## Steps

1. From the profile menu, open **Manage Empowerment Coaches**.
2. Add a coach, or edit one, with their contact details and Microsoft Bookings link.
3. Optionally link the profile to a login account that has the Empowerment Coach role, so the coach can edit it themselves.
4. The coach appears on **Empowerment Coaches** for everyone to book.
