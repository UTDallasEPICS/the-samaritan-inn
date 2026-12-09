import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, field, heading, state, watchHealth } from '../helpers';

test.use({ storageState: state('resident') });

const modal = (page: Page) => page.locator('div.fixed.inset-0').last();

async function openForm(page: Page, button: RegExp) {
  await page.goto('/user-pass-form');
  await heading(page, 'Pass Forms');
  await page.getByRole('button', { name: button }).click();
  return modal(page);
}

test.describe('Pass Forms page (resident)', () => {
  test('greets the resident by first name and shows the three form buttons', async ({ page }) => {
    await page.goto('/user-pass-form');
    await expect(page.getByText(`Hi ${ACCOUNTS.resident.name.split(' ')[0]}`)).toBeVisible();
    for (const b of [/Work\s*Schedule/, /Extended\s*Curfew/, /Pass\s*Request/]) {
      await expect(page.getByRole('button', { name: b })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'History of Your Previously Submitted Forms' })).toBeVisible();
  });

  test('the × button closes an open form', async ({ page }) => {
    const m = await openForm(page, /Pass\s*Request/);
    await expect(m.getByText('Pass Request', { exact: false }).first()).toBeVisible();
    await m.getByRole('button', { name: '×' }).click();
    await expect(page.locator('form')).toHaveCount(0);
  });

  for (const [b] of [[/Work\s*Schedule/], [/Extended\s*Curfew/], [/Pass\s*Request/]] as const) {
    test(`Cancel closes the ${b.source.replace(/\\s\*/g, ' ')} form`, async ({ page }) => {
      const m = await openForm(page, b);
      await m.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.locator('form')).toHaveCount(0);
    });
  }
});

test.describe('Work Schedule form', () => {
  test('resident name is filled in and read-only', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    await expect(field(m, 'Resident Name')).toHaveValue(ACCOUNTS.resident.name);
    await expect(field(m, 'Resident Name')).toHaveAttribute('readonly', '');
  });

  test('caseworker list loads the coaches and Lead Lifecoach', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    const select = field(m, 'Your Caseworker');
    await expect(select.locator('option', { hasText: 'Case Worker 1' })).toHaveCount(1);
    await expect(select.locator('option', { hasText: 'Lee Lead' })).toHaveCount(1);
  });

  test('validation: caseworker, employer, matching times and signature are required', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    const submit = m.getByRole('button', { name: 'Submit Request' });
    await submit.click();
    await expect(m.getByText('Please select your caseworker.')).toBeVisible();

    await field(m, 'Your Caseworker').selectOption({ label: 'Case Worker 1' });
    await submit.click();
    await expect(m.getByText('Please enter the name of your employer.')).toBeVisible();

    await field(m, 'Employer Name').fill('Tom Thumb');
    await m.locator('tbody tr').first().locator('input[type=time]').first().fill('09:00');
    await submit.click();
    await expect(m.getByText('Please enter both a start and end time for MON.')).toBeVisible();

    await m.locator('tbody tr').first().locator('input[type=time]').nth(1).fill('17:00');
    await submit.click();
    await expect(m.getByText('Resident signature is required.')).toBeVisible();
  });

  test('Unemployed hides the employer fields', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    await field(m, 'Employment Status').selectOption('UNEMPLOYED');
    await expect(m.getByText('Employer Name')).toHaveCount(0);
  });

  test('"Off" disables and clears that day\'s times', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    const row = m.locator('tbody tr').nth(1);
    await row.locator('input[type=time]').first().fill('08:00');
    await row.locator('input[type=checkbox]').check();
    await expect(row.locator('input[type=time]').first()).toBeDisabled();
    await expect(row.locator('input[type=time]').first()).toHaveValue('');
  });

  test('character limits match Salesforce (employer 100, location 30, travel time counter)', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    await field(m, 'Employer Name').fill('x'.repeat(120));
    await expect(field(m, 'Employer Name')).toHaveValue('x'.repeat(100));
    await field(m, 'Employer Location').fill('y'.repeat(40));
    await expect(field(m, 'Employer Location')).toHaveValue('y'.repeat(30));
    await field(m, 'Estimated travel time').fill('400 minutes');
    await expect(m.getByText(/7\/10/)).toBeVisible();
  });

  test('transportation offers (none), Walk, Bike, Own car, ride and Combo', async ({ page }) => {
    const m = await openForm(page, /Work\s*Schedule/);
    const labels = await field(m, 'Transportation').locator('option').allTextContents();
    expect(labels).toEqual(['(none)', 'Walk', 'Bike', 'Own car', 'Need/have a ride', 'Combo']);
  });

  test('"Week of" and "Signature Date" default to today in the resident\'s timezone (late evening)', async ({ page }) => {
    // 11:30 PM in Dallas is already the next day in UTC.
    await page.clock.setFixedTime(new Date('2026-12-09T23:30:00-06:00'));
    const m = await openForm(page, /Work\s*Schedule/);
    await expect(field(m, 'Week of')).toHaveValue('2026-12-09');
    await expect(field(m, 'Signature Date')).toHaveValue('2026-12-09');
  });

  test('submitting shows "Request Submitted!" and the form appears in history as Pending', async ({ page }) => {
    const health = watchHealth(page);
    const m = await openForm(page, /Work\s*Schedule/);
    await field(m, 'Room').fill('A-12');
    await field(m, 'Your Caseworker').selectOption({ label: 'Case Worker 1' });
    await field(m, 'Employer Name').fill('E2E Grocery');
    await field(m, 'Employer Location').fill('Allen, TX');
    const mon = m.locator('tbody tr').first().locator('input[type=time]');
    await mon.first().fill('09:00');
    await mon.nth(1).fill('17:00');
    await field(m, 'Transportation').selectOption('BIKE');
    await field(m, 'Estimated travel time').fill('15 minutes');
    await m.getByPlaceholder('Type full name as signature').fill(ACCOUNTS.resident.name);
    await m.getByRole('button', { name: 'Submit Request' }).click();
    await expect(page.getByRole('heading', { name: 'Request Submitted!' })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    const row = page.locator('tbody tr', { hasText: 'Work Schedule' }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(/pending/i);
    expect(health).toEqual([]);
  });
});

test.describe('Extended Curfew form', () => {
  test('validation walks through every required field', async ({ page }) => {
    const m = await openForm(page, /Extended\s*Curfew/);
    const submit = m.getByRole('button', { name: 'Submit Request' });
    await submit.click();
    await expect(m.getByText('Please enter the date(s) needed for the extended curfew.')).toBeVisible();
    await m.locator('input[type=date]').nth(1).fill('2026-12-20');
    await submit.click();
    await expect(m.getByText('Please enter your expected time of return.')).toBeVisible();
    await field(m, 'Expected Time of Return').fill('23:00');
    await submit.click();
    await expect(m.getByText('Please select YES or NO for the ongoing need question.')).toBeVisible();
    await m.getByLabel('NO').check();
    await submit.click();
    await expect(m.getByText('Please provide a reason for your request.')).toBeVisible();
    await m.getByPlaceholder('Please describe your reason...').fill('Late shift');
    await submit.click();
    await expect(m.getByText('Resident signature is required.')).toBeVisible();
  });

  test('a caseworker must be chosen, so the request reaches someone', async ({ page }) => {
    const m = await openForm(page, /Extended\s*Curfew/);
    await m.locator('input[type=date]').nth(1).fill('2026-12-20');
    await field(m, 'Expected Time of Return').fill('23:00');
    await m.getByLabel('NO').check();
    await m.getByPlaceholder('Please describe your reason...').fill('Late shift');
    await m.getByPlaceholder('Type full name as signature').fill(ACCOUNTS.resident.name);
    await m.getByRole('button', { name: 'Submit Request' }).click();
    await expect(page.getByRole('heading', { name: 'Request Submitted!' }), 'submitted with no caseworker chosen').toBeHidden();
  });

  test('chore coverage search finds other residents', async ({ page }) => {
    const m = await openForm(page, /Extended\s*Curfew/);
    await m.getByPlaceholder('Search by name…').fill('Maria');
    await expect(m.getByText('Maria Garcia')).toBeVisible();
  });

  test('submits with a caseworker and shows in history as Pending', async ({ page }) => {
    const m = await openForm(page, /Extended\s*Curfew/);
    await field(m, 'Your Caseworker').selectOption({ label: 'Case Worker 1' });
    await m.locator('input[type=date]').nth(1).fill('2026-12-20');
    await field(m, 'Expected Time of Return').fill('23:00');
    await m.getByLabel('YES').check();
    await m.getByPlaceholder('Please describe your reason...').fill('E2E curfew reason');
    await m.getByPlaceholder('Type full name as signature').fill(ACCOUNTS.resident.name);
    await m.getByRole('button', { name: 'Submit Request' }).click();
    await expect(page.getByRole('heading', { name: 'Request Submitted!' })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    await expect(page.locator('tbody tr', { hasText: 'Extended Curfew' }).first()).toContainText(/pending/i);
  });
});

test.describe('Pass Request form', () => {
  test('validation: dates, reason and signature', async ({ page }) => {
    const m = await openForm(page, /Pass\s*Request/);
    const submit = m.getByRole('button', { name: 'Submit Request' });
    await submit.click();
    await expect(m.getByText('Please enter the date(s) requested for the pass.')).toBeVisible();
    await m.locator('input[type=date]').nth(1).fill('2026-12-24');
    await submit.click();
    await expect(m.getByText('Please provide a reason for your request.')).toBeVisible();
    await m.getByPlaceholder('Please describe your reason...').fill('Family visit');
    await submit.click();
    await expect(m.getByText('Resident signature is required.')).toBeVisible();
  });

  test('a caseworker must be chosen, so the request reaches someone', async ({ page }) => {
    const m = await openForm(page, /Pass\s*Request/);
    await m.locator('input[type=date]').nth(1).fill('2026-12-24');
    await m.getByPlaceholder('Please describe your reason...').fill('Family visit');
    await m.getByPlaceholder('Type full name as signature').last().fill(ACCOUNTS.resident.name);
    await m.getByRole('button', { name: 'Submit Request' }).click();
    await expect(page.getByRole('heading', { name: 'Request Submitted!' }), 'submitted with no caseworker chosen').toBeHidden();
  });

  test('"Today\'s Date" defaults to today in the resident\'s timezone (late evening)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-09T23:30:00-06:00'));
    const m = await openForm(page, /Pass\s*Request/);
    await expect(field(m, "Today's Date")).toHaveValue('2026-12-09');
  });

  test('a date range is saved as "start – end" and shows in history', async ({ page }) => {
    const m = await openForm(page, /Pass\s*Request/);
    await field(m, 'Your Caseworker').selectOption({ label: 'Case Worker 1' });
    const dates = m.locator('div', { has: page.getByText('Date(s) Requested for Pass') }).last().locator('input[type=date]');
    await dates.first().fill('2026-12-24');
    await dates.nth(1).fill('2026-12-26');
    await m.getByPlaceholder('Please describe your reason...').fill('E2E pass reason');
    await m.getByPlaceholder('Type full name as signature').last().fill(ACCOUNTS.resident.name);
    await m.getByRole('button', { name: 'Submit Request' }).click();
    await expect(page.getByRole('heading', { name: 'Request Submitted!' })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    const row = page.locator('tbody tr', { hasText: 'Pass Request' }).first();
    await expect(row).toContainText('2026-12-24 – 2026-12-26');
    await expect(row).toContainText(/pending/i);
  });
});

test.describe('Staff are sent to the admin view', () => {
  test.use({ storageState: state('caseworker') });
  test('a caseworker opening /user-pass-form goes to /admin-forms', async ({ page }) => {
    await page.goto('/user-pass-form');
    await expect(page).toHaveURL('/admin-forms');
  });
});
