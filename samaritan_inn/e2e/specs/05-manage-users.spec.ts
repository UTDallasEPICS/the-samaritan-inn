import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, heading, state, uniq, watchHealth } from '../helpers';

const row = (page: Page, text: string) => page.locator('tbody tr', { hasText: text });

test.describe('Manage Users (admin)', () => {
  test.use({ storageState: state('admin') });

  test('lists every account with role, email-confirmed and Salesforce columns', async ({ page }) => {
    const health = watchHealth(page);
    await page.goto('/admin-users');
    await heading(page, 'Manage Users');
    for (const a of Object.values(ACCOUNTS)) await expect(row(page, a.email)).toBeVisible();
    for (const h of ['Name', 'Email', 'Role', 'Email confirmed', 'Salesforce Contact']) {
      await expect(page.locator('thead th', { hasText: h }).first()).toBeVisible();
    }
    expect(health).toEqual([]);
  });

  test('admin cannot change their own role', async ({ page }) => {
    await page.goto('/admin-users');
    const me = row(page, ACCOUNTS.admin.email);
    await expect(me).toContainText('(you)');
    await expect(me.locator('select')).toBeDisabled();
  });

  test('changing a role saves and survives a reload', async ({ page }) => {
    await page.goto('/admin-users');
    const r = row(page, ACCOUNTS.resident3.email).locator('select');
    await r.selectOption({ label: 'Empowerment Coach' });
    await expect(r).toBeEnabled();
    await page.reload();
    await expect(row(page, ACCOUNTS.resident3.email).locator('select')).toHaveValue('caseworker');
    // Put it back so later specs still see Sam as a resident.
    await row(page, ACCOUNTS.resident3.email).locator('select').selectOption({ label: 'Resident' });
    await page.reload();
    await expect(row(page, ACCOUNTS.resident3.email).locator('select')).toHaveValue('resident');
  });

  test('Salesforce "Link" opens the Client ID box; a failed lookup shows an error and Cancel closes it', async ({ page }) => {
    await page.goto('/admin-users');
    const r = row(page, ACCOUNTS.resident2.email);
    await expect(r.getByText('Not linked')).toBeVisible();
    await r.getByRole('button', { name: 'Link' }).click();
    const input = r.getByLabel(`Salesforce Client ID for ${ACCOUNTS.resident2.name}`);
    await expect(input).toBeVisible();
    await expect(r.getByRole('button', { name: 'Find & link' })).toBeDisabled();
    await input.fill('Resident-0000000');
    await r.getByRole('button', { name: 'Find & link' }).click();
    // Salesforce is unreachable in these tests, so this must fail gracefully.
    await expect(r.locator('.text-red-600')).toBeVisible();
    await r.getByRole('button', { name: 'Cancel' }).click();
    await expect(r.getByText('Not linked')).toBeVisible();
  });

  test('"Try account email" fails gracefully when Salesforce is down', async ({ page }) => {
    await page.goto('/admin-users');
    const r = row(page, ACCOUNTS.resident2.email);
    await r.getByRole('button', { name: 'Link' }).click();
    await r.getByRole('button', { name: 'Try account email' }).click();
    await expect(r.locator('.text-red-600')).toBeVisible();
  });

  test('"Resend setup email" reports that email could not be sent (no mail server in tests)', async ({ page }) => {
    await page.goto('/admin-users');
    const r = row(page, ACCOUNTS.resident2.email);
    await r.getByRole('button', { name: 'Resend setup email' }).click();
    await expect(page.locator('.bg-red-50, [role=status]').first()).toContainText(ACCOUNTS.resident2.email);
  });

  test('"Add resident" opens the create page; "Back to users" returns', async ({ page }) => {
    await page.goto('/admin-users');
    await page.getByRole('link', { name: 'Add resident' }).click();
    await expect(page).toHaveURL('/admin-users/create');
    await heading(page, 'Add resident');
    await page.getByRole('link', { name: /Back to users/ }).click();
    await expect(page).toHaveURL('/admin-users');
  });
});

test.describe('Add resident', () => {
  test.use({ storageState: state('admin') });

  test('validates name and email, and "Clear form" empties both', async ({ page }) => {
    await page.goto('/admin-users/create');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText("Enter the resident's full name (2–100 characters).")).toBeVisible();
    await expect(page.getByText('Enter a valid email address, like name@example.com.')).toBeVisible();
    await page.getByLabel('Full name').fill('Al');
    await page.getByLabel('Email').fill('al@example.com');
    await page.getByRole('button', { name: 'Clear form' }).click();
    await expect(page.getByLabel('Full name')).toHaveValue('');
    await expect(page.getByLabel('Email')).toHaveValue('');
  });

  test('creates a resident, shows the temporary password once, and the resident can log in with it', async ({ page, browser }) => {
    const name = uniq('E2E Resident');
    const email = `e2e.${Date.now()}@example.com`;
    await page.goto('/admin-users/create');
    await page.getByLabel('Full name').fill(name);
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Create account' }).click();

    await heading(page, 'Resident account created');
    await expect(page.getByText(`${name}`).first()).toBeVisible();
    // No mail server and no Salesforce here, so both warnings must show.
    await expect(page.getByText(`We couldn't email ${email}`)).toBeVisible();
    await expect(page.getByText(/Salesforce Contact could not be synced/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Manage Users page' })).toHaveAttribute('href', '/admin-users');
    for (const b of ['Copy details', 'Print card', 'Add another resident']) {
      await expect(page.getByRole('button', { name: b })).toBeVisible();
    }
    const temp = (await page.locator('#printable-card dd.font-mono').textContent())!.trim();
    expect(temp.length).toBeGreaterThanOrEqual(8);

    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto('/auth/login');
    await p.getByPlaceholder('Email').fill(email);
    await p.getByPlaceholder('Password').fill(temp);
    await p.getByRole('button', { name: 'Login' }).click();
    await expect(p.getByText('Welcome to The Samaritan Inn')).toBeVisible();
    await ctx.close();

    await page.getByRole('button', { name: 'Add another resident' }).click();
    await heading(page, 'Add resident');
    await expect(page.getByLabel('Full name')).toHaveValue('');
  });

  test('refuses a duplicate email', async ({ page }) => {
    await page.goto('/admin-users/create');
    await page.getByLabel('Full name').fill('Duplicate Person');
    await page.getByLabel('Email').fill(ACCOUNTS.resident.email);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('An account with this email already exists.')).toBeVisible();
  });
});

for (const role of ['resident', 'caseworker', 'lead'] as const) {
  test.describe(`Manage Users is admin-only (${role})`, () => {
    test.use({ storageState: state(role) });
    test(`${role} is sent away from /admin-users and /admin-users/create`, async ({ page }) => {
      await page.goto('/admin-users');
      await expect(page).not.toHaveURL(/\/admin-users/);
      await page.goto('/admin-users/create');
      await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
    });
  });
}
