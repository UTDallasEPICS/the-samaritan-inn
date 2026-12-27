# The Samaritan Inn Resident Portal

A web app for **The Samaritan Inn**, a nonprofit homeless shelter in McKinney, Texas. It replaces paper forms and word-of-mouth updates between residents and staff. Residents submit their pass, curfew and work-schedule forms, find and book their Empowerment Coach, sign up for classes and read announcements. Staff review and decide those forms, manage accounts and coaches, and post announcements. Approved work schedules are sent to the shelter's Salesforce.

Built by UT Dallas EPICS students. The current integration branch is `final-test-merging`.

---

## Contents

- [Conceptual overview](#conceptual-overview)
- [Roles](#roles)
- [Functional requirements by page](#functional-requirements-by-page)
- [Third-party integrations](#third-party-integrations)
- [Tech stack](#tech-stack)
- [Setting up the development environment](#setting-up-the-development-environment)
- [Migration scripts and data](#migration-scripts-and-data)
- [Deployment notes](#deployment-notes)
- [Testing](#testing)
- [Project layout](#project-layout)
- [Known gaps and future work](#known-gaps-and-future-work)

---

## Conceptual overview

Residents of The Samaritan Inn need staff approval for things like staying out past curfew, leaving for a day or more, and working outside the shelter. Before this app, that happened on paper. Forms got lost, residents couldn't see whether a request was approved, and staff re-typed work schedules into Salesforce by hand.

The app does four jobs:

1. **Requests and approvals.** Residents fill in a Pass Request, Extended Curfew or Work Schedule form and pick their coach. Staff see pending forms, approve or deny them with a note, and residents see the decision in their history. An approved work schedule is created in Salesforce automatically.
2. **Coaching appointments.** Residents find their Empowerment Coach in a searchable directory and book through the coach's Microsoft Bookings page. Coaches keep their own phone, hours and booking link up to date.
3. **Communication.** Staff post announcements, which also appear on the home-page calendar. Residents can open the life-skills class calendar (Calendly), community resources, and the shelter's inFlow Showroom.
4. **Accounts.** There is no public sign-up. Admins create resident accounts, and the app emails the resident a link to set their own password. Each resident account can be linked to that person's existing Salesforce Contact.

---

## Roles

Roles live on `User.role`. Permissions are defined in one place, [`src/lib/permissions.ts`](samaritan_inn/src/lib/permissions.ts). Check them with `can(role, 'PERMISSION')`, on both the page and the API route.

| Role (stored value) | Shown as | Can do, on top of what residents can |
| --- | --- | --- |
| `resident` | Resident | Submit forms, see own history, book a coach, view classes, announcements and resources |
| `caseworker` | Empowerment Coach | Review and decide forms **assigned to them**; post announcements; edit own coach profile and Salesforce username |
| `lead_lifecoach` | Lead Lifecoach | Everything a coach can, for **every** coach's forms |
| `admin` | Admin | Review all forms; manage users, coaches and the Classes link; post announcements; edit own Salesforce username |

---

## Functional requirements by page

Every page except login, password reset and Resources requires a signed-in user. Signed-out visitors are sent to the login page; a signed-out Profile page shows a Login link instead. The menu shows **Home, Classes, Resources, Announcements, Pass, Appointments, Profile**. The menu's **Appointments** opens the coach directory (`/empowerment-coaches`). Admins get a Profile dropdown with **Manage Users** and **Manage Coaches**.

### Sign-in and accounts (`/auth/...`)
- **Login** (`/auth/login`): log in with email and password. Email is case-insensitive. Wrong credentials show "Invalid email or password".
- **Forgot password** (`/auth/forgot-password`): request a reset link by email. The page always gives the same answer, so it never reveals whether an account exists. Links work once and expire after 1 hour.
- **Reset password** (`/auth/reset-password`): set a new password from an emailed link. This also confirms the account's email.
- **Logout**: the menu's Logout button asks for confirmation first. Profile also has a Logout button, which logs out right away.
- **Sign-up** (`/auth/signup`) is turned off and returns 404. Admins create accounts instead.

### Home (`/`)
- Welcome banner.
- Tiles link to Appointments (the coach directory), Classes and Pass Forms.
- A calendar marks the days that have announcements.
- The **Navigate to inFlow** button opens the shelter's inFlow Showroom in a new tab.

### Pass Forms, resident side (`/user-pass-form`)
Greets the resident by first name. Staff who open this page are sent to the staff review page instead.
- **Work Schedule form:**
  - Week of, room, the assigned coach, and employment status (Employed or Unemployed).
  - When employed: employer name and location, limited to 100 and 30 characters to fit Salesforce.
  - Transportation (none, walk, bike, own car, need/have a ride, or a combination) and travel time.
  - Start and end time for each day, or "Off".
  - Signature and signature date.
- **Extended Curfew form:** dates needed, expected return time, whether it's ongoing, the reason, an optional resident who covers their chore, the assigned coach, and a signature.
- **Pass Request form:** a date or date range, the reason, optional chore coverage (with the covering resident's signature), the assigned coach, and a signature.
- Every form checks required fields before it can be sent and shows a confirmation afterwards.
- **History table:** each submission with its type, submitted date, requested dates, reviewer and status (Pending, Approved or Denied).

### Pass Forms, staff side (`/admin-forms`, `/admin-forms/sorted-forms/pending-forms`, `/admin-forms/sorted-forms/past-forms`)
- **Who sees which forms:** coaches see forms assigned to them, while lead lifecoaches and admins see all forms.
- **Search and filter:** search by resident name, and filter by submitted date range. A badge shows how many forms are pending.
- **Pending and Past lists:**
  - Both can sort by submitted date, filter by form type and alphabetize by name.
  - Past Forms can also filter by Approved or Denied.
- **Detail popup:**
  - Shows the full form.
  - Approve or Deny with an optional note. Work-schedule notes are limited to 255 characters for Salesforce.
  - Decided forms are locked.
- **Work schedules:**
  - Staff can reassign a work schedule to another coach.
  - Approving one creates or updates the resident's `Work_Schedule__c` record in Salesforce. The record is filed under the schedule's **assigned** coach, so that coach must have entered their Salesforce username on Profile.
  - If Salesforce can't be reached, the approval is still saved, a warning appears, and a **Retry Salesforce Sync** button lets staff try again later.

### Empowerment Coaches directory (`/empowerment-coaches`)
- Lists every coach with their title, room, phone, email and availability.
- Search by name, title or room.
- **Book an Appointment** opens the coach's Microsoft Bookings page in a new tab. Coaches without a link show "Online booking isn't set up for this coach yet."
- Coaches see a **My Information →** link to their own details on Profile.

### Classes (`/classes`)
- Shows the life-skills class calendar from Calendly, where residents sign up.
- Admins can change which Calendly link is shown. It's stored in the database, so it doesn't need a code change. The link is masked until **Edit** is pressed, and it must be a `calendly.com` link.

### Announcements (`/announcements`)
- Everyone can read announcements. A side calendar filters them by date.
- Admins, coaches and lead lifecoaches can create, edit and delete them. Delete asks for confirmation. "Posted by" shows the poster's name.

### Resources (`/resources`)
- Links to The Samaritan Inn website: get help, about us, donate, events and volunteer.

### Profile (`/profile`)
- Shows name, email and role. The user can edit their own name.
- **Coaches** get a **My Empowerment Coach Profile** section: their directory entry as residents see it. They can edit their phone, availability and Outlook / Microsoft Bookings link here; email and room are set by an admin. A coach with no entry yet sees only the Bookings link field, and the first save adds them to the directory.
- Staff can enter their **Salesforce username**. It's checked against active Salesforce users. Approved work schedules are created in Salesforce under the assigned coach's username, so a coach needs one for their residents' schedules to sync.

### Manage Users (`/admin-users`, admins only)
- Lists every account with a role picker. Admins can't change their own role, so the site always keeps at least one admin.
- Shows whether each person has confirmed their email, with a **Resend setup email** button for anyone who hasn't.
- **Salesforce Contact column:**
  - Link a resident to their Salesforce Contact by Salesforce **Client ID** or by their account email.
  - Change or remove the link.

### Add resident (`/admin-users/create`, admins only)
- Enter a full name and email. The app then:
  - creates the account and shows a temporary password once, with Copy and Print buttons;
  - emails the resident a 72-hour link to set their own password;
  - tries to link the resident to their Salesforce Contact by email.
- If the email or the Salesforce link fails, a warning explains what to do next.
- Rejects an email that already has an account.

### Manage Empowerment Coaches (`/admin-empowerment-coaches`, admins only)
- Add, edit and delete coaches: name, email, title, phone, room, availability and Microsoft Bookings link.
- Link a coach to a login account so they can edit their own details.
- Delete asks for confirmation.

---

## Third-party integrations

No payment, marketing CRM or outside login service is used. Logins are handled in the app with NextAuth.

| Service | What it does here | Settings |
| --- | --- | --- |
| **Salesforce** (the shelter's case-management system) | Links each resident account to their Salesforce **Contact** (by Client ID or email). When staff approve a work schedule, the app creates a `Work_Schedule__c` record, signed in as the resident's assigned coach. Checks that staff usernames belong to active users. Code: `src/lib/salesforce.ts`. | `SF_*` |
| **Microsoft Bookings / Outlook** | Each coach's booking page. The app only links to it; bookings aren't sent back. | Per coach, in the app |
| **Calendly** | Class calendar embedded on `/classes` | Admin sets it on `/classes` |
| **Email (SMTP, via Nodemailer)** | Password-reset and account-setup emails | `SMTP_*`, `MAIL_FROM` |
| **inFlow Showroom** | The shelter's inFlow Showroom page. Link only, from the home-page button | `NEXT_PUBLIC_INFLOW_URL` |

Without Salesforce or email settings the rest of the app still works. Salesforce actions show an error, and in development emails are printed to the terminal. (`CASEWORKER_SOURCE="salesforce"` also turns on an older flow that books appointments as Salesforce Events.)

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js 22 |
| Framework | Next.js 15 (App Router) with React 19 and TypeScript 5 |
| API | Next.js route handlers in `src/app/api/` |
| Database | SQLite through Prisma 6 (schema in `prisma/schema.prisma`) |
| Auth | NextAuth.js v4: email and password login, JWT sessions, passwords hashed with bcryptjs |
| UI | Tailwind CSS 3 and Material UI 7; `react-calendar` for calendars |
| Email | Nodemailer |
| Other packages | date-fns (dates) |
| Tests | Playwright end-to-end tests (`e2e/`) |
| Package manager | pnpm 12, pinned in `package.json` and run through Corepack |
| Hosting | Docker (`node:22-alpine`) on AWS, deployed by GitHub Actions |
| Other tools | Docker, only needed locally to test the production image |

---

## Setting up the development environment

These steps assume Node.js 22 (the version our Docker image uses; 20 or newer works) and Git are installed. Run everything from the `samaritan_inn/` folder unless a step says otherwise.

### 1. Get the code
```bash
git clone https://github.com/UTDallasEPICS/the-samaritan-inn.git
cd the-samaritan-inn
git switch final-test-merging
cd samaritan_inn
```
If you already have the repo and are on another branch, commit or stash your changes first (`git stash`), then run `git fetch origin`, `git switch final-test-merging` and `git pull origin final-test-merging`.

### 2. Install packages
```bash
corepack enable        # lets this project use its own pnpm version
pnpm install
```
On Windows, `corepack enable` fails with `EPERM: operation not permitted` unless the terminal is run as administrator. Run it once from an administrator terminal, or skip it and put `corepack` in front of every pnpm command in this README (`corepack pnpm install`, `corepack pnpm dev`, and so on).

### 3. Fill in `.env`
```bash
cp .env.example .env
```
Then edit `.env`. Only the first three settings are needed to run the app:

| Setting | Needed for | Value for local development |
| --- | --- | --- |
| `DATABASE_URL` | Everything | `"file:./dev.db"`, which creates `prisma/dev.db` |
| `NEXTAUTH_URL` | Everything | `"http://localhost:3000"` |
| `NEXTAUTH_SECRET` | Everything | Any long random text, for example from `openssl rand -base64 32` |
| `CASEWORKER_SOURCE` | Coach directory | `"local"` (the in-app coach list with Bookings links). `"salesforce"` turns on the older Salesforce booking flow. |
| `SF_DOMAIN_URL`, `SF_INSTANCE_URL`, `SF_LOGIN_URL`, `SF_CLIENT_ID`, `SF_CLIENT_SECRET` | Salesforce sign-in and lookups (Contacts, usernames, work schedules) | Ask the team lead for the Sandbox values. `SF_DOMAIN_URL` and `SF_INSTANCE_URL` are both the org's My Domain address (`https://<org>.my.salesforce.com`). When `SF_DOMAIN_URL` is set, it's used for sign-in instead of `SF_LOGIN_URL`. |
| `SF_JWT_PRIVATE_KEY_PATH`, `SF_JWT_PRIVATE_KEY_PASSPHRASE`, `SF_JWT_AUDIENCE` | Sending approved work schedules to Salesforce | Generate your own key and certificate (see [below](#optional-salesforce-work-schedule-sync-key)) |
| `SF_OWNER_ID`, `NEXT_PUBLIC_SF_OWNER_1..3`, `SF_DEFAULT_WHAT_ID` | Salesforce booking mode only | Not needed when `CASEWORKER_SOURCE="local"` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Sending real emails | Leave empty locally; emails are printed in the terminal |
| `NEXT_PUBLIC_INFLOW_URL` | Home-page inFlow button | The shelter's inFlow Showroom link. If empty, the button opens inFlow's website. |

Never commit `.env`, `server.key` or `prisma/dev.db` (all are git-ignored). Share Salesforce and email secrets privately, not in group chats or the repo.

#### Optional: Salesforce work-schedule sync key

Only needed if you're working on sending approved work schedules to Salesforce. Everything else works without it.

1. From `samaritan_inn/`, generate a private key protected by a passphrase you choose, then a certificate from that key. Replace `your-passphrase` in both commands:
   ```bash
   openssl genrsa -aes256 -passout pass:your-passphrase -out server.key 2048
   openssl req -new -x509 -days 365 -key server.key -passin pass:your-passphrase -out server.crt -subj "/CN=samaritan-inn-dev"
   ```
2. In Salesforce Setup, open the app's **External Client App**. Under its OAuth settings, upload `server.crt` as the digital-signature certificate.
3. In `.env`, set:
   ```env
   SF_JWT_PRIVATE_KEY_PATH="./server.key"
   SF_JWT_PRIVATE_KEY_PASSPHRASE="your-passphrase"
   SF_JWT_AUDIENCE="https://test.salesforce.com"   # https://login.salesforce.com for production
   ```

`server.key`, `server.crt` and `server.csr` are git-ignored. Never commit or share the key file.

### 4. Create the database and demo accounts
```bash
pnpm exec prisma migrate dev     # creates prisma/dev.db and applies every migration
pnpm seed                        # adds the demo accounts below
```

### 5. Run the app
```bash
pnpm dev
```
Open http://localhost:3000 and log in with a demo account:

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@example.com | admin123 |
| Empowerment Coach | caseworker1@example.com (also caseworker2, caseworker3) | caseworker123 |
| Resident | resident1@example.com (also resident2) | resident123 |

- **Lead Lifecoach account:** log in as the admin, open **Manage Users**, and change any account's role.
- **Coach profiles:** the coach directory starts empty. Add coaches on **Manage Coaches** and link each one to its coach login so they can edit their own details. A coach who saves a Bookings link on Profile is also added automatically.
- **Your own admin account** (password of at least 12 characters):
  ```bash
  ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' ADMIN_NAME='Your Name' pnpm run create-admin
  ```
  In Windows PowerShell:
  ```powershell
  $env:ADMIN_EMAIL='you@example.com'; $env:ADMIN_PASSWORD='a-long-password'; $env:ADMIN_NAME='Your Name'; pnpm run create-admin
  ```
- **A demo login stopped working?** Run `pnpm seed` again. It resets the demo accounts' passwords.

### 6. After pulling new code
```bash
pnpm install
pnpm exec prisma migrate dev
```
Run these whenever you switch branches or pull. Branches can add packages or database tables.

### Useful commands
| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server on port 3000 |
| `pnpm build` / `pnpm start` | Production build, then run it |
| `pnpm lint` | ESLint |
| `pnpm exec prisma studio` | Browse and edit the local database in a browser |
| `pnpm exec prisma migrate dev --name <name>` | Create a migration after editing `schema.prisma` |
| `pnpm test:e2e` / `pnpm test:e2e:report` | Run the end-to-end tests, then view the report |

---

## Migration scripts and data

**Database migrations.** Every schema change is a Prisma migration in `prisma/migrations/`.
- Locally, `pnpm exec prisma migrate dev` applies them.
- On stage and prod, the deploy runs `prisma migrate deploy` through the NPTS migration Lambda before the new version goes live. If a migration fails, the deploy stops.

**Importing data from the shelter's existing system.** No bulk import is needed. The Samaritan Inn keeps its resident records in **Salesforce**, and they stay there. The app doesn't copy them. Instead:
- Each resident gets an app account, created by an admin on **Add resident**. The app links it to the matching Salesforce Contact by email. If that fails, an admin links it on **Manage Users**, by Client ID or email.
- Coaches are entered once on **Manage Coaches**. Each staff member enters their Salesforce username on their Profile.
- Forms submitted in the app live in the app's own database. Only approved work schedules are written back to Salesforce.

**Account and demo-data scripts** (in `prisma/`):

| Script | Use |
| --- | --- |
| `seed.js` (`pnpm seed`) | Demo accounts for local development and stage. **Never run it on prod**: the passwords are public. |
| `create-admin.js` (`pnpm run create-admin`) | Create or reset one real admin account. This is how the first prod admin is made. |
| `add-mock-caseworkers.js`, `add-mock-residents.js` | Older scripts that add extra mock users locally |

---

## Deployment notes

The app is **not** hosted on The Samaritan Inn's own servers. It runs on **AWS infrastructure managed by NPTS** (the hosting used for UT Dallas EPICS projects):

| Part | Where |
| --- | --- |
| App | Docker container on Amazon ECS (arm64) |
| Database | SQLite file on Amazon EFS (for example `/efs/prod.db`) |
| Images | Amazon ECR |
| Runtime settings | `s3://npts-env-bucket/<project>/<env>.env`, managed from the NPTS infra repo |
| Addresses | `samaritan-inn-stage.npts.tech` (stage), `samaritan-inn.npts.tech` (prod) |
| Health check | `/api/health` |

**How a deploy happens.** Pushing to the `stage` or `prod` branch runs `.github/workflows/stage.yml` or `prod.yml`. Both call `deploy.yml`, which:
1. builds the Docker image from `samaritan_inn/`;
2. runs the database migrations through the NPTS Lambda (and seeds demo accounts on stage only, when the `SEED_MIGRATION` repo variable is `"true"`);
3. pushes the image and restarts the ECS service.

**Settings for stage and prod.**
- **Runtime settings** go in the S3 env file (anything not starting with `NEXT_PUBLIC_`): `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `CASEWORKER_SOURCE`, `SF_*`, `SMTP_*`, `MAIL_FROM`.
- **`NEXT_PUBLIC_*` settings** are built into the page. They're GitHub Actions **variables**, passed to the Docker build: `NEXT_PUBLIC_SF_OWNER_1..3` and `NEXT_PUBLIC_INFLOW_URL`.
- **GitHub repo setup:** variable `REPOSITORY`; secrets `ACTIONS_ROLE_ARN` and `CLUSTER_NAME` (unless the org provides them).

**Before going live, confirm:**
- `CASEWORKER_SOURCE="local"` is set in the env file. Without it, the app falls back to the older Salesforce booking mode.
- `SMTP_*` and `MAIL_FROM` are set with a sending account from The Samaritan Inn. Until then, reset and setup emails aren't sent.
- The Salesforce JWT key (`server.key`) and `SF_JWT_*` settings are available to the server. The Docker build doesn't include the key file, so it has to be provided separately. Without it, approved work schedules don't sync.
- `NEXT_PUBLIC_INFLOW_URL` is set to the shelter's inFlow Showroom link.
- The first prod admin is created with `create-admin`, not the seed.

To test the production image on your own machine:
```bash
cd samaritan_inn
docker build -t samaritan-inn .
docker run --rm -p 3000:3000 --env-file .env samaritan-inn
```

---

## Testing

End-to-end tests in [`samaritan_inn/e2e/`](samaritan_inn/e2e/README.md) drive the real app in Chrome, as each role. They cover sign-in, navigation, all three forms, staff review, user and coach management, classes, announcements, profile, phone-width layouts, and API access rules.
- They use their own database (`prisma/e2e.db`) and port (3100), so `pnpm dev` can keep running.
- Salesforce and email are switched off, so nothing is created in Salesforce and no email is sent.

```bash
pnpm test:e2e
pnpm test:e2e:report
```

`pnpm test:auth` runs an older script that tests account creation and password reset. It needs `pnpm seed` run once and `pnpm dev` running in another terminal.

---

## Project layout

```text
the-samaritan-inn/
├── .github/workflows/        # stage / prod deploys (deploy.yml does the work)
├── Documentation/            # older feature write-ups
├── end_of_sem_samaritan_inn.md  # EPICS end-of-semester checklist
└── samaritan_inn/            # the Next.js app (run all commands here)
    ├── prisma/               # schema, migrations, seed and admin scripts
    ├── e2e/                  # Playwright end-to-end tests
    ├── tests/                # older account and password-reset test script
    ├── public/               # static images (logo, inFlow icon, ...)
    ├── ADR-WPR-REQ/          # requirements matrix, decision records, progress notes
    ├── DEVELOPMENT.md        # coding conventions and extra developer notes
    ├── .env.example          # template for your .env
    ├── Dockerfile            # production image (node:22-alpine)
    ├── package.json          # scripts and dependencies (pnpm version pinned here)
    └── src/
        ├── app/              # pages (one folder per route) and api/ routes
        ├── components/       # shared UI (forms, admin popups, navigation, ...)
        ├── lib/              # permissions, Salesforce client, email, dates, validation
        └── types/            # NextAuth session types (adds role to the session)
```

---

## Known gaps and future work

- **Bookings aren't sent back to the app.** Residents book on Microsoft Bookings, which doesn't notify the app, so the app has no list of a resident's upcoming appointments.
- **Coach review limits are only enforced on screen.** The decision API checks that the user is staff, but not that the form is assigned to them or still pending. It also takes the reviewer's name from the request, so a coach could decide another coach's form or change a decided one by calling the API directly.
- **Retired pages still open by direct address:** `/appointments/my-events`, and `/appointments/calendar-form`, which is only used in Salesforce booking mode.
- **Pass Forms search page:** it has no Pending/Approved/Denied filter, and the filter icon can't be opened with a keyboard.
- **Announcements:** the page has an Events section that no button opens.
- **Profile** shows the internal database User ID.
- **Ideas from earlier semesters:** attachments on announcements, and notifying residents by email when a form is decided.
