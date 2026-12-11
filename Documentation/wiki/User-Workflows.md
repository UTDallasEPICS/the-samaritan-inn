# User Workflows

Each workflow below has its own page that lists the pages involved and the main steps. For what each role is allowed to do, see [[User Roles]].

## Everyone (all roles)

- [[Logging In and Account Setup|Workflow-Logging-In-and-Account-Setup]]
- [[Viewing Announcements|Workflow-Viewing-Announcements]]
- [[Signing Up for Classes|Workflow-Signing-Up-for-Classes]]
- [[Booking an Appointment with an Empowerment Coach|Workflow-Booking-an-Appointment]]
- [[Viewing Resources and inFlow|Workflow-Viewing-Resources-and-inFlow]]

## Resident

- [[Submitting a Request and Checking Its Status|Workflow-Submitting-a-Request]]

## Staff (Empowerment Coach, Lead Lifecoach, Admin)

- [[Reviewing Requests|Workflow-Reviewing-Requests]]
- [[Managing Announcements|Workflow-Managing-Announcements]]

## Empowerment Coach and Lead Lifecoach

- [[Updating a Coach Profile|Workflow-Updating-a-Coach-Profile]]

## Admin

- [[Adding a Resident|Workflow-Adding-a-Resident]]
- [[Managing Users|Workflow-Managing-Users]]
- [[Managing Empowerment Coaches|Workflow-Managing-Empowerment-Coaches]]
- [[Changing the Class Signup Link|Workflow-Changing-the-Class-Signup-Link]]

## All pages

| Page | Path | Used in |
| --- | --- | --- |
| Home | `/` | Viewing Announcements, Viewing Resources and inFlow |
| Login | `/auth/login` | Logging In and Account Setup |
| Forgot Password | `/auth/forgot-password` | Logging In and Account Setup |
| Reset / Set Password | `/auth/reset-password` | Logging In and Account Setup, Adding a Resident |
| Unauthorized | `/auth/unauthorized` | Logging In and Account Setup |
| Profile | `/profile` | Logging In and Account Setup, Updating a Coach Profile |
| Announcements | `/announcements` | Viewing Announcements, Managing Announcements |
| Classes | `/classes` | Signing Up for Classes, Changing the Class Signup Link |
| Resources | `/resources` | Viewing Resources and inFlow |
| Empowerment Coaches | `/empowerment-coaches` | Booking an Appointment, Updating a Coach Profile |
| Book an Appointment | `/appointments/calendar-form` | Booking an Appointment |
| My Appointments / My Information | `/appointments` | Booking an Appointment, Updating a Coach Profile |
| Pass | `/user-pass-form` | Submitting a Request |
| Forms review | `/admin-forms` | Reviewing Requests |
| Pending Forms | `/admin-forms/sorted-forms/pending-forms` | Reviewing Requests |
| Past Forms | `/admin-forms/sorted-forms/past-forms` | Reviewing Requests |
| Manage Users | `/admin-users` | Managing Users |
| Add Resident | `/admin-users/create` | Adding a Resident |
| Manage Empowerment Coaches | `/admin-empowerment-coaches` | Managing Empowerment Coaches |

`/auth/signup` and `/appointments/my-events` are still in the code but are not part of any workflow: sign-up is turned off (it returns 404), and My Events is an older booking page.
