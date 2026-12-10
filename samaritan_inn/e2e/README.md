# End-to-end tests

These tests click through the real app in Chrome, the way residents, coaches and admins use it.

## Run them

From `samaritan_inn/`:

```bash
pnpm install
pnpm test:e2e            # builds the app, starts it on port 3100, runs every test
pnpm test:e2e:report     # opens the HTML report from the last run
```

To run one file or one test:

```bash
pnpm test:e2e specs/04-staff-review.spec.ts
pnpm test:e2e -g "deny a pass request"
```

The tests use your installed Google Chrome. To use Playwright's own browser instead, run `npx playwright install chromium` and set `E2E_BROWSER_CHANNEL=chromium`.

## What they touch (and don't)

- **Their own database.** Each run deletes and rebuilds `prisma/e2e.db` from the migrations and `prisma/seed.js`. Your `dev.db` is never opened.
- **Their own build folder** (`.next-e2e`) and **port** (3100). You can keep `pnpm dev` running on 3000 while the tests run.
- **No Salesforce.** Every Salesforce URL points to a closed local port. Nothing is created in the Sandbox, and the tests check that the app handles Salesforce being down.
- **No email.** The mail settings are empty, so the tests check the "couldn't send email" messages.

## Test accounts (made by the seed)

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@example.com | admin123 |
| Empowerment Coach | caseworker1@example.com | caseworker123 |
| Empowerment Coach | caseworker2@example.com | caseworker123 |
| Lead Lifecoach | lead1@example.com | lead123 |
| Resident | resident1@example.com | resident123 |
| Resident | resident2@example.com | resident123 |
| Resident | resident3@example.com | resident123 |

## Files

| File | Covers |
| --- | --- |
| `specs/01-auth.spec.ts` | Login, logout, forgot and reset password, signed-out redirects |
| `specs/02-navigation.spec.ts` | Menu links and home tiles for each role |
| `specs/03-resident-forms.spec.ts` | Work Schedule, Extended Curfew and Pass Request forms |
| `specs/04-staff-review.spec.ts` | Reviewing forms: search, filters, approve, deny, reassign, Salesforce retry |
| `specs/05-manage-users.spec.ts` | Roles, Add resident, Salesforce linking, setup emails |
| `specs/06-coaches.spec.ts` | Coach directory, coach's own profile, Manage Coaches |
| `specs/07-classes.spec.ts` | Classes page and the Calendly link setting |
| `specs/08-announcements.spec.ts` | Posting, editing and deleting announcements |
| `specs/09-profile.spec.ts` | Profile page for each role |
| `specs/10-api-security.spec.ts` | API calls that should be refused |

A failing test means one of two things: the app doesn't do what it should yet, or the page changed and the test needs updating. The test name says what is expected.
