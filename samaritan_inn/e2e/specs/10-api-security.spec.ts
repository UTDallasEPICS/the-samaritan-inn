import { test, expect, request as pwRequest, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, apiAs, createCurfew, createPassRequest, userIds } from '../helpers';

// These call the API directly, the way someone poking at the site could.
// A failure here is a security gap, not a cosmetic one.

let anon: APIRequestContext;
let resident: APIRequestContext;
let ids: Record<string, string>;
let mariasForm: string;
let cw2Form: string;
let maria: APIRequestContext;
let coach: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  anon = await pwRequest.newContext({ baseURL: 'http://localhost:3100' });
  resident = await apiAs(playwright, 'resident');
  const admin = await apiAs(playwright, 'admin');
  maria = await apiAs(playwright, 'resident2');
  coach = await apiAs(playwright, 'caseworker');
  ids = await userIds(admin);
  mariasForm = (await createPassRequest(maria, {
    userId: ids[ACCOUNTS.resident2.email], residentName: ACCOUNTS.resident2.name,
    caseworkerId: ids[ACCOUNTS.caseworker.email], reason: 'Private reason for API test',
  })).id;
  cw2Form = (await createCurfew(maria, {
    userId: ids[ACCOUNTS.resident2.email], residentName: ACCOUNTS.resident2.name,
    caseworkerId: ids[ACCOUNTS.caseworker2.email], reason: 'Assigned to the other coach',
  })).id;
  await admin.dispose();
});
test.afterAll(async () => { for (const c of [anon, resident, maria, coach]) await c.dispose(); });

const denied = (s: number) => [401, 403, 404].includes(s);

test.describe('Signed-out visitors', () => {
  for (const [method, path] of [
    ['GET', '/api/users'],
    ['GET', '/api/admin/caseworkers'],
    ['GET', '/api/pass/pass-request'],
    ['GET', '/api/pass/work-schedule'],
    ['GET', '/api/pass/extended-curfew'],
    ['GET', '/api/caseworkers'],
    ['GET', '/api/my-events'],
    ['GET', '/api/admin-users/email-status'],
    ['POST', '/api/admin-users/create'],
    ['PUT', '/api/classes/calendly'],
    ['POST', '/api/announcements'],
  ] as const) {
    test(`${method} ${path} is refused`, async () => {
      const res = await anon.fetch(path, { method, data: method === 'GET' ? undefined : {} });
      expect(denied(res.status()), `got ${res.status()}`).toBe(true);
    });
  }

  test('cannot list residents (names) without logging in', async () => {
    const res = await anon.get('/api/users/residents');
    expect(denied(res.status()), `got ${res.status()}: ${(await res.text()).slice(0, 120)}`).toBe(true);
  });

  test('cannot list staff accounts without logging in', async () => {
    const res = await anon.get('/api/users/caseworkers');
    expect(denied(res.status()), `got ${res.status()}: ${(await res.text()).slice(0, 120)}`).toBe(true);
  });

  test('cannot read a resident\'s pass request by its ID', async () => {
    const res = await anon.get(`/api/pass/pass-request/${mariasForm}`);
    expect(denied(res.status()), `got ${res.status()}: ${(await res.text()).slice(0, 120)}`).toBe(true);
  });

  test('cannot submit a form on a resident\'s behalf', async () => {
    const res = await anon.post('/api/pass/pass-request', {
      data: { userId: ids[ACCOUNTS.resident2.email], residentName: 'Forged', todayDate: new Date().toISOString(), datesRequested: '2026-12-31', reason: 'forged', residentSignature: 'Forged' },
    });
    expect(denied(res.status()), `got ${res.status()}`).toBe(true);
  });

  test('cannot create, change or delete calendar events', async () => {
    const post = await anon.post('/api/events', { data: { title: 'x', content: 'y', startDate: '2026-12-10', endDate: '2026-12-10', startTime: '10:00', endTime: '11:00' } });
    expect(denied(post.status()), `POST got ${post.status()}`).toBe(true);
    const del = await anon.delete('/api/events/does-not-exist');
    expect(denied(del.status()) || del.status() === 400, `DELETE got ${del.status()}`).toBe(true);
  });

  test('retired endpoints answer 404', async () => {
    for (const p of ['/api/register', '/api/login', '/api/get-calendar']) {
      expect((await anon.post(p, { data: {} })).status(), p).toBe(404);
    }
  });
});

test.describe('Signed-in resident', () => {
  test('cannot use staff APIs', async () => {
    expect((await resident.get('/api/users')).status()).toBe(403);
    expect((await resident.get('/api/admin/caseworkers')).status()).toBe(403);
    expect((await resident.patch(`/api/users/${ids[ACCOUNTS.resident.email]}/role`, { data: { role: 'admin' } })).status()).toBe(403);
    expect((await resident.patch(`/api/pass/pass-request/${mariasForm}`, { data: { status: 'APPROVED' } })).status()).toBe(403);
    expect((await resident.post('/api/admin-users/create', { data: { name: 'Hacker', email: 'h@example.com' } })).status()).toBe(403);
  });

  test('only sees their own requests in the list', async () => {
    const list: { userId: string }[] = await (await resident.get('/api/pass/pass-request')).json();
    for (const r of list) expect(r.userId).toBe(ids[ACCOUNTS.resident.email]);
  });

  test('cannot read another resident\'s pass request by ID', async () => {
    const res = await resident.get(`/api/pass/pass-request/${mariasForm}`);
    expect(denied(res.status()), `got ${res.status()}`).toBe(true);
  });

  test('cannot submit a form as another resident (it is filed under the real sender)', async () => {
    const res = await resident.post('/api/pass/pass-request', {
      data: { userId: ids[ACCOUNTS.resident2.email], residentName: ACCOUNTS.resident2.name, todayDate: new Date().toISOString(), datesRequested: '2026-12-31', reason: 'impersonated', residentSignature: ACCOUNTS.resident2.name },
    });
    if (!res.ok()) return; // refusing outright is fine too
    const form = await res.json();
    expect(form.userId).toBe(ids[ACCOUNTS.resident.email]);
    expect(form.residentName).toBe(ACCOUNTS.resident.name);
  });

  test('can still open their own form by ID', async () => {
    const res = await maria.get(`/api/pass/pass-request/${mariasForm}`);
    expect(res.status()).toBe(200);
  });
});

test.describe('Signed-in coach', () => {
  test('can open a form assigned to them', async () => {
    expect((await coach.get(`/api/pass/pass-request/${mariasForm}`)).status()).toBe(200);
  });

  test('cannot open a form assigned to another coach', async () => {
    const res = await coach.get(`/api/pass/extended-curfew/${cw2Form}`);
    expect(denied(res.status()), `got ${res.status()}`).toBe(true);
  });
});

test.describe('Signed-in admin', () => {
  test('can open any form', async ({ playwright }) => {
    const admin = await apiAs(playwright, 'admin');
    expect((await admin.get(`/api/pass/extended-curfew/${cw2Form}`)).status()).toBe(200);
    await admin.dispose();
  });
});
