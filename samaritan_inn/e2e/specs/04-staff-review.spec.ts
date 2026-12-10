import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, apiAs, createCurfew, createPassRequest, createWorkSchedule, heading, state, userIds, watchHealth } from '../helpers';

// Forms made by Maria (resident2) for the staff to review.
const R = ACCOUNTS.resident2;
const forms: Record<string, string> = {};
let ids: Record<string, string>;

test.beforeAll(async ({ playwright }) => {
  const admin = await apiAs(playwright, 'admin');
  const maria = await apiAs(playwright, 'resident2');
  ids = await userIds(admin);
  const me = { userId: ids[R.email], residentName: R.name };
  const cw1 = ids[ACCOUNTS.caseworker.email];
  const cw2 = ids[ACCOUNTS.caseworker2.email];
  forms.passDeny = (await createPassRequest(maria, { ...me, caseworkerId: cw1, reason: 'Review deny me' })).id;
  forms.passApprove = (await createPassRequest(maria, { ...me, caseworkerId: cw1, reason: 'Review approve me' })).id;
  forms.curfewCw2 = (await createCurfew(maria, { ...me, caseworkerId: cw2, reason: 'Review for cw2 only' })).id;
  forms.wsApprove = (await createWorkSchedule(maria, { ...me, caseworkerId: cw1, employer: 'Review Approve Co' })).id;
  forms.wsReassign = (await createWorkSchedule(maria, { ...me, caseworkerId: cw1, employer: 'Review Reassign Co' })).id;
  await admin.dispose();
  await maria.dispose();
});

const modal = (page: Page) => page.locator('div.fixed.inset-0').last();

async function openPending(page: Page, rowText: RegExp | string) {
  await page.goto('/admin-forms/sorted-forms/pending-forms');
  await heading(page, 'Pending Forms');
  const row = page.locator('tbody tr', { hasText: R.name }).filter({ hasText: rowText }).first();
  return row;
}

test.describe('Admin forms home (caseworker)', () => {
  test.use({ storageState: state('caseworker') });

  test('shows greeting, pending badge and working Pending/Past links', async ({ page }) => {
    const health = watchHealth(page);
    await page.goto('/admin-forms');
    await heading(page, 'Pass Forms — Admin');
    await expect(page.getByText('Hi Case')).toBeVisible();
    await page.getByRole('link', { name: /Pending Forms/ }).click();
    await expect(page).toHaveURL('/admin-forms/sorted-forms/pending-forms');
    await page.goto('/admin-forms');
    await page.getByRole('link', { name: 'Past Forms' }).click();
    await expect(page).toHaveURL('/admin-forms/sorted-forms/past-forms');
    expect(health).toEqual([]);
  });

  test('search by resident name lists matching forms with View Details', async ({ page }) => {
    await page.goto('/admin-forms');
    await page.getByPlaceholder('Search by resident name').fill('Maria');
    const rows = page.locator('tbody tr', { hasText: R.name });
    await expect(rows.first()).toBeVisible();
    await expect(rows.first().getByRole('button', { name: 'View Details' })).toBeVisible();
  });

  test('filter icon opens date filters, and "Clear filters" resets them', async ({ page }) => {
    await page.goto('/admin-forms');
    await page.locator('input[placeholder="Search by resident name"] + div svg').last().click();
    const from = page.locator('label', { hasText: 'Submitted From' }).locator('xpath=following-sibling::input');
    await from.fill('2000-01-01');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(from).toHaveValue('');
  });

  test('filter controls are reachable by keyboard (filter icon is a real button)', async ({ page }) => {
    await page.goto('/admin-forms');
    const icon = page.locator('input[placeholder="Search by resident name"] + div svg').last();
    const isButton = await icon.evaluate(el => !!el.closest('button, [role=button]'));
    expect(isButton, 'the filter toggle is an <svg> with onClick, so keyboard users cannot open it').toBe(true);
  });

  test('admin forms page has a status filter (Pending / Approved / Denied)', async ({ page }) => {
    await page.goto('/admin-forms');
    await page.locator('input[placeholder="Search by resident name"] + div svg').last().click();
    // "Clear filters" resets a status filter, but no control exists to set one.
    await expect(page.getByText(/^Status$/).or(page.locator('select')).first()).toBeVisible({ timeout: 3000 });
  });

  test('a caseworker sees forms assigned to them, not forms assigned to another coach', async ({ page }) => {
    await openPending(page, 'Pass Request');
    await expect(page.locator('tbody tr', { hasText: R.name }).filter({ hasText: 'Pass Request' }).first()).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: R.name }).filter({ hasText: 'Extended Curfew' })).toHaveCount(0);
  });

  test('Submit Decision without a choice asks for one', async ({ page }) => {
    const row = await openPending(page, 'Pass Request');
    await row.getByRole('button', { name: 'View Details' }).click();
    await modal(page).getByRole('button', { name: 'Submit Decision' }).click();
    await expect(modal(page).getByText('Please select a decision.')).toBeVisible();
    await modal(page).getByRole('button', { name: /close|×/i }).first().click();
  });

  test('deny a pass request: it leaves Pending, shows in Past as Denied, and the resident sees it', async ({ page, browser }) => {
    await page.goto('/admin-forms/sorted-forms/pending-forms');
    // Open the specific request through the search on the main page, so we act on the right one.
    await page.goto('/admin-forms');
    await page.getByPlaceholder('Search by resident name').fill('Maria');
    const before = await page.locator('tbody tr', { hasText: 'Pass Request' }).filter({ hasText: /pending/i }).count();
    await page.locator('tbody tr', { hasText: 'Pass Request' }).filter({ hasText: /pending/i }).first().getByRole('button', { name: 'View Details' }).click();
    const m = modal(page);
    await expect(m.getByText(/Review (deny|approve) me/)).toBeVisible();
    await m.getByLabel('Denied').check();
    await m.getByPlaceholder('Optional notes or reason for your decision...').fill('E2E: not this week');
    await m.getByRole('button', { name: 'Submit Decision' }).click();
    await expect(m).toBeHidden();
    await expect(page.locator('tbody tr', { hasText: 'Pass Request' }).filter({ hasText: /pending/i })).toHaveCount(before - 1);

    await page.goto('/admin-forms/sorted-forms/past-forms');
    await expect(page.locator('tbody tr', { hasText: R.name }).filter({ hasText: /denied/i }).first()).toBeVisible();

    const residentCtx = await browser.newContext({ storageState: state('resident2') });
    const rp = await residentCtx.newPage();
    await rp.goto('/user-pass-form');
    const row = rp.locator('tbody tr', { hasText: 'Pass Request' }).filter({ hasText: /denied/i }).first();
    await expect(row).toBeVisible();
    await expect(row, 'resident should see who reviewed it').toContainText(ACCOUNTS.caseworker.name);
    await residentCtx.close();
  });

  test('a decided form is locked: decision radios disabled and no Submit button', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/past-forms');
    await page.locator('tbody tr', { hasText: R.name }).filter({ hasText: /denied/i }).first().getByRole('button', { name: 'View Details' }).click();
    const m = modal(page);
    await expect(m.getByLabel('Approved')).toBeDisabled();
    await expect(m.getByRole('button', { name: 'Submit Decision' })).toHaveCount(0);
  });
});

test.describe('Pending and Past Forms tables', () => {
  test.use({ storageState: state('admin') });

  test('Submitted header toggles newest/oldest order', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/pending-forms');
    const sortBtn = page.getByRole('button', { name: /Sort submitted dates/ });
    const before = await sortBtn.getAttribute('aria-label');
    await sortBtn.click();
    await expect(sortBtn).not.toHaveAttribute('aria-label', before!);
  });

  test('Form Type filter narrows the list to one type', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/pending-forms');
    await page.getByRole('button', { name: /Form Type/ }).click();
    await page.getByLabel('Extended Curfew').check();
    const types = await page.locator('tbody tr td:nth-child(2)').allTextContents();
    expect(types.length).toBeGreaterThan(0);
    expect(new Set(types.map(t => t.trim()))).toEqual(new Set(['Extended Curfew']));
  });

  test('Resident Name > Alphabetize sorts names A-Z', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/pending-forms');
    await page.getByRole('button', { name: /Resident Name/ }).click();
    await page.getByLabel('Alphabetize').check();
    const names = (await page.locator('tbody tr td:first-child').allTextContents()).map(n => n.trim());
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  test('Past Forms Status filter shows only Denied when chosen', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/past-forms');
    await page.getByRole('button', { name: /^Status/ }).click();
    await page.getByLabel('Denied').check();
    const statuses = await page.locator('tbody tr').allTextContents();
    expect(statuses.length).toBeGreaterThan(0);
    for (const s of statuses) expect(s).toMatch(/denied/i);
  });
});

test.describe('Lead Lifecoach', () => {
  test.use({ storageState: state('lead') });
  test('sees every coach\'s forms, including one assigned to Case Worker 2', async ({ page }) => {
    await openPending(page, 'Extended Curfew');
    await expect(page.locator('tbody tr', { hasText: R.name }).filter({ hasText: 'Extended Curfew' }).first()).toBeVisible();
  });
});

test.describe('Work schedule review (admin)', () => {
  test.use({ storageState: state('admin') });

  async function openWs(page: Page, employer: string) {
    await page.goto(`/admin-forms`);
    await page.getByPlaceholder('Search by resident name').fill('Maria');
    // Open each pending work schedule until the one with this employer shows.
    const rows = page.locator('tbody tr', { hasText: 'Work Schedule' }).filter({ hasText: /pending/i });
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      await rows.nth(i).getByRole('button', { name: 'View Details' }).click();
      if (await modal(page).getByText(employer).isVisible().catch(() => false)) return modal(page);
      await page.waitForTimeout(300);
      if (await modal(page).getByText(employer).isVisible()) return modal(page);
      await modal(page).getByRole('button', { name: 'Close' }).click();
    }
    throw new Error(`work schedule for ${employer} not found`);
  }

  test('detail popup shows the submitted schedule', async ({ page }) => {
    const m = await openWs(page, 'Review Approve Co');
    for (const t of ['Resident Name', 'Room', 'Week Of', 'Employment Status', 'Transportation', 'Weekly Schedule', 'Resident Signature']) {
      await expect(m.getByText(t, { exact: true }).first()).toBeVisible();
    }
    await expect(m.getByText(R.name).first()).toBeVisible();
    await m.getByRole('button', { name: 'Close' }).click();
  });

  test('"Week Of" shows the week the resident picked, not the day before', async ({ page, browser }) => {
    // The helper submits weekOf "2026-12-14"; Central time used to show it as 12/13.
    const m = await openWs(page, 'Review Approve Co');
    const weekOf = m.getByText('Week Of', { exact: true }).locator('xpath=following-sibling::*[1]');
    await expect(weekOf).toHaveText('12/14/2026');
    await m.getByRole('button', { name: 'Close' }).click();

    const ctx = await browser.newContext({ storageState: state('resident2') });
    const rp = await ctx.newPage();
    await rp.goto('/user-pass-form');
    const rows = rp.locator('tbody tr', { hasText: 'Work Schedule' });
    await expect(rows.first()).toContainText('12/14/2026');
    await expect(rp.locator('tbody tr', { hasText: '12/13/2026' })).toHaveCount(0);
    await ctx.close();
  });

  test('approval comments over 255 characters are blocked before saving', async ({ page }) => {
    const m = await openWs(page, 'Review Approve Co');
    await m.getByLabel('Approved').check();
    await m.getByPlaceholder('Optional notes or reason for your decision...').fill('z'.repeat(256));
    await m.getByRole('button', { name: 'Submit Decision' }).click();
    await expect(m.getByText(/Comments must be 255 characters or fewer/)).toBeVisible();
    await m.getByRole('button', { name: 'Close' }).click();
  });

  test('Reassign moves a work schedule to another coach', async ({ page }) => {
    const m = await openWs(page, 'Review Reassign Co');
    await m.locator('select').filter({ has: page.locator('option', { hasText: 'Select a caseworker…' }) }).selectOption({ label: 'Case Worker 2' });
    const saved = page.waitForResponse(r => r.url().includes('/assign') && r.request().method() === 'PATCH');
    await m.getByRole('button', { name: 'Reassign' }).click();
    expect((await saved).ok(), 'reassign request should succeed').toBe(true);
    await m.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    await page.getByPlaceholder('Search by resident name').fill('Maria');
    await expect(page.locator('tbody tr', { hasText: 'Work Schedule' }).filter({ hasText: 'Case Worker 2' }).first()).toBeVisible();
  });

  test('approving while Salesforce is down saves the approval, warns, and offers "Retry Salesforce Sync"', async ({ page }) => {
    const health = watchHealth(page);
    const m = await openWs(page, 'Review Approve Co');
    await m.getByLabel('Approved').check();
    await m.getByPlaceholder('Optional notes or reason for your decision...').fill('E2E approve');
    await m.getByRole('button', { name: 'Submit Decision' }).click();
    await expect(m.locator('.bg-yellow-50')).toBeVisible();
    const retry = m.getByRole('button', { name: 'Retry Salesforce Sync' });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(m.locator('.bg-yellow-50')).toBeVisible();
    await m.getByRole('button', { name: 'Close' }).click();
    await page.goto('/admin-forms/sorted-forms/past-forms');
    await expect(page.locator('tbody tr', { hasText: R.name }).filter({ hasText: /approved/i }).first()).toBeVisible();
    expect(health.filter(h => !h.includes('/api/pass/work-schedule/')), 'only the expected Salesforce 502s').toEqual([]);
  });
});
