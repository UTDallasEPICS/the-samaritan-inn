# User Roles

The app has four roles. Each account has exactly one role, stored in `User.role`. What each role can do is defined in one place: `samaritan_inn/src/lib/permissions.ts`.

| Role (shown in the app) | Stored value | Who it is for |
| --- | --- | --- |
| Resident | `resident` | People staying at the Samaritan Inn |
| Empowerment Coach | `caseworker` | Staff who work with residents (called "caseworker" in the code) |
| Lead Lifecoach | `lead_lifecoach` | The coach who oversees all Empowerment Coaches |
| Admin | `admin` | Staff who manage accounts and site settings |

## What each role can do

| Action | Resident | Empowerment Coach | Lead Lifecoach | Admin |
| --- | :---: | :---: | :---: | :---: |
| Log in, reset own password, view own profile | ✓ | ✓ | ✓ | ✓ |
| View announcements | ✓ | ✓ | ✓ | ✓ |
| View classes and sign up through Calendly | ✓ | ✓ | ✓ | ✓ |
| View community resources and open inFlow | ✓ | ✓ | ✓ | ✓ |
| Find an Empowerment Coach and book an appointment | ✓ | ✓ | ✓ | ✓ |
| Submit pass, extended curfew and work schedule requests, and see their status | ✓ | | | |
| Create, edit and delete announcements | | ✓ | ✓ | ✓ |
| Review (approve or deny) requests | | Assigned to them only | All | All |
| Reassign a work schedule request to another coach | | ✓ | ✓ | ✓ |
| Edit own coach profile (Bookings link, availability, phone) | | ✓ | ✓ | |
| Edit own Salesforce username | | ✓ | ✓ | ✓ |
| Add resident accounts | | | | ✓ |
| Manage users: change roles, link a resident's Salesforce record, resend the setup email | | | | ✓ |
| Add and edit Empowerment Coach profiles | | | | ✓ |
| Change the Calendly link on the Classes page | | | | ✓ |

Staff roles have the request-submission permissions in `permissions.ts`, but the Pass page sends staff to the review queue instead, so in practice only residents submit requests.

## How roles are given

- **Residents** are created by an admin on **Add Resident** (`/admin-users/create`). Public sign-up is turned off.
- **Other roles** are set by an admin on **Manage Users** (`/admin-users`) by changing a user's role. An admin can't change their own role, so the site always keeps at least one admin.
- **The first admin** on a new environment is created from the command line with `pnpm create-admin` (see `DEVELOPMENT.md`).
- A role change applies on the server right away. The user's menus update the next time they log in.

## Planned, not built yet

These permissions exist in `permissions.ts` for future work, but no feature uses them yet:

- Staff view of every resident's appointments (`VIEW_ALL_APPOINTMENTS`)
- Editing or deleting submitted requests (`EDIT_REQUESTS`, `DELETE_REQUESTS`)
- Staff view of resident profiles (`VIEW_RESIDENT_PROFILES`)
- Staff management of the inFlow page (`MANAGE_INFLOW_PAGE`)

See [[User Workflows]] for the step-by-step flows each role goes through.
