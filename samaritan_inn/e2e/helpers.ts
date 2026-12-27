import { expect, type Page, type APIRequestContext, type Locator } from '@playwright/test';
import path from 'node:path';

export const ACCOUNTS = {
  admin: { email: 'admin@example.com', password: 'admin123', name: 'Demo Admin' },
  caseworker: { email: 'caseworker1@example.com', password: 'caseworker123', name: 'Case Worker 1' },
  caseworker2: { email: 'caseworker2@example.com', password: 'caseworker123', name: 'Case Worker 2' },
  lead: { email: 'lead1@example.com', password: 'lead123', name: 'Lee Lead' },
  resident: { email: 'resident1@example.com', password: 'resident123', name: 'Alex Johnson' },
  resident2: { email: 'resident2@example.com', password: 'resident123', name: 'Maria Garcia' },
  resident3: { email: 'resident3@example.com', password: 'resident123', name: 'Sam Rivera' },
} as const;
export type Role = keyof typeof ACCOUNTS;

/** Saved login for a role, written by auth.setup.ts. Use with test.use({ storageState: state('admin') }). */
export const state = (role: Role) => path.join(__dirname, '.auth', `${role}.json`);

/** Logs in through NextAuth's credentials endpoint (same request the login form makes). */
export async function apiLogin(request: APIRequestContext, role: Role) {
  const { email, password } = ACCOUNTS[role];
  const { csrfToken } = await (await request.get('/api/auth/csrf')).json();
  await request.post('/api/auth/callback/credentials', { form: { csrfToken, email, password, json: 'true' } });
  const session = await (await request.get('/api/auth/session')).json();
  expect(session?.user?.email, `login as ${role}`).toBe(email);
  return session;
}

/**
 * The input/select/textarea that follows a visible label. Most forms in the app
 * don't link labels to inputs (no htmlFor/id), so getByLabel can't find them.
 */
export function field(scope: Page | Locator, label: string | RegExp): Locator {
  const labelLoc = scope.locator('label').filter({ hasText: label }).first();
  return labelLoc.locator('xpath=following-sibling::*[self::input or self::select or self::textarea or self::div][1]')
    .locator('xpath=descendant-or-self::*[self::input or self::select or self::textarea]').first();
}

/** Waits for the page's main heading, which every page renders once data and session load. */
export async function heading(page: Page, text: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible();
}

/** Collects uncaught page errors and 5xx responses so a test can assert the page stayed healthy. */
export function watchHealth(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(`page error: ${e.message.slice(0, 160)}`));
  page.on('response', r => {
    if (r.status() >= 500) problems.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  return problems;
}

/** Local date as YYYY-MM-DD in the browser's timezone (America/Chicago in these tests). */
export function localISODate(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t: string) => p.find(x => x.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const uniq = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

// ---- Test data made through the app's own APIs -----------------------------

/** A request context signed in as `role` (for creating data without clicking through forms). */
export async function apiAs(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, role: Role) {
  return playwright.request.newContext({ baseURL: 'http://localhost:3100', storageState: state(role) });
}

/** Every account's id by email, read through the admin-only users API. */
export async function userIds(admin: APIRequestContext): Promise<Record<string, string>> {
  const users: { id: string; email: string }[] = await (await admin.get('/api/users')).json();
  return Object.fromEntries(users.map(u => [u.email, u.id]));
}

const today = () => new Date().toISOString();

export async function createPassRequest(req: APIRequestContext, o: { userId: string; residentName: string; caseworkerId: string; reason: string; dates?: string }) {
  const res = await req.post('/api/pass/pass-request', {
    data: { userId: o.userId, residentName: o.residentName, assignedCaseworkerId: o.caseworkerId, todayDate: today(), datesRequested: o.dates ?? '2026-12-24', reason: o.reason, residentSignature: o.residentName, signatureDate: today() },
  });
  expect(res.ok(), `create pass request: ${await res.text()}`).toBeTruthy();
  return (await res.json()) as { id: string };
}

export async function createCurfew(req: APIRequestContext, o: { userId: string; residentName: string; caseworkerId: string; reason: string }) {
  const res = await req.post('/api/pass/extended-curfew', {
    data: { userId: o.userId, residentName: o.residentName, assignedCaseworkerId: o.caseworkerId, todayDate: today(), datesNeeded: '2026-12-20', expectedReturnTime: '23:00', isOngoing: false, reason: o.reason, residentSignature: o.residentName, signatureDate: today() },
  });
  expect(res.ok(), `create curfew: ${await res.text()}`).toBeTruthy();
  return (await res.json()) as { id: string };
}

export async function createWorkSchedule(req: APIRequestContext, o: { userId: string; residentName: string; caseworkerId: string; employer: string }) {
  const days = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d, i) => ({ dayOfWeek: d, startTime: i < 5 ? '09:00' : null, endTime: i < 5 ? '17:00' : null }));
  const res = await req.post('/api/pass/work-schedule', {
    data: { userId: o.userId, residentName: o.residentName, assignedCaseworkerId: o.caseworkerId, room: 'B-2', employmentStatus: 'EMPLOYED', employerName: o.employer, employerLocation: 'Allen', weekOf: '2026-12-14', transportation: 'WALK', estimatedTravelTime: '10 min', residentSignature: o.residentName, signatureDate: today(), days },
  });
  expect(res.ok(), `create work schedule: ${await res.text()}`).toBeTruthy();
  return (await res.json()) as { id: string };
}
