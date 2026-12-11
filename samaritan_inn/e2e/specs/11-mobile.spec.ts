import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, apiAs, createCurfew, createPassRequest, createWorkSchedule, state, userIds } from '../helpers';

// Phone-sized checks (iPhone 13/14 width). Pages may scroll sideways inside a
// table, but the page itself must never be wider than the phone, and every
// button must be reachable.
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

test.beforeAll(async ({ playwright }) => {
  const admin = await apiAs(playwright, 'admin');
  const sam = await apiAs(playwright, 'resident3');
  const ids = await userIds(admin);
  const me = { userId: ids[ACCOUNTS.resident3.email], residentName: ACCOUNTS.resident3.name, caseworkerId: ids[ACCOUNTS.caseworker.email] };
  await createPassRequest(sam, { ...me, reason: 'Mobile check: visiting family in Fort Worth' });
  await createCurfew(sam, { ...me, reason: 'Mobile check: late shift' });
  await createWorkSchedule(sam, { ...me, employer: 'Mobile Check Distribution Center' });
  await admin.dispose();
  await sam.dispose();
});

async function expectNoSidewaysPage(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, 'the page is wider than the phone screen').toBeLessThanOrEqual(PHONE.viewport.width + 1);
}

test.describe('Phone width: admin tables', () => {
  test.use({ ...PHONE, storageState: state('admin') });

  test('Manage Users fits, and the role picker on the far right can be reached and used', async ({ page }) => {
    await page.goto('/admin-users');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await expectNoSidewaysPage(page);
    const select = page.locator('tbody tr', { hasText: ACCOUNTS.resident2.email }).locator('select');
    await select.scrollIntoViewIfNeeded();
    await expect(select).toBeInViewport();
    const link = page.locator('tbody tr', { hasText: ACCOUNTS.resident2.email }).getByRole('button', { name: 'Link' });
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport();
  });

  for (const path of ['/admin-forms/sorted-forms/pending-forms', '/admin-forms/sorted-forms/past-forms']) {
    test(`${path} fits the screen`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('tbody tr').first()).toBeVisible();
      await expectNoSidewaysPage(page);
    });
  }

  test('Pass Forms search results fit and View Details opens a stacked popup', async ({ page }) => {
    await page.goto('/admin-forms');
    await page.getByPlaceholder('Search by resident name').fill('Sam');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await expectNoSidewaysPage(page);
    await page.locator('tbody tr', { hasText: 'Pass Request' }).first().getByRole('button', { name: 'View Details' }).click();
    await expect(page.getByRole('heading', { name: 'Your Decision' })).toBeVisible();
    await expectNoSidewaysPage(page);
    await page.getByRole('button', { name: 'Close' }).click();
  });

  for (const type of ['Pass Request', 'Extended Curfew', 'Work Schedule']) {
    test(`Pending Forms: tapping View Details on a ${type} opens a popup that fits`, async ({ page }) => {
      await page.goto('/admin-forms/sorted-forms/pending-forms');
      await page.locator('tbody tr', { hasText: ACCOUNTS.resident3.name }).filter({ hasText: type }).first()
        .getByRole('button', { name: 'View Details' }).click();
      const popup = page.locator('div.fixed.inset-0').last();
      await expect(popup.getByRole('heading', { name: 'Your Decision' })).toBeVisible();
      const box = (await popup.locator('> div').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.viewport.width + 1);
      await expect(popup.getByRole('button', { name: 'Submit Decision' })).toBeVisible();
    });
  }

  test('Pending Forms filter menu opens without being cut off', async ({ page }) => {
    await page.goto('/admin-forms/sorted-forms/pending-forms');
    await page.getByRole('button', { name: /Form Type/ }).click();
    for (const t of ['Work Schedule', 'Pass Request', 'Extended Curfew']) {
      await expect(page.getByLabel(t)).toBeInViewport();
    }
  });
});

test.describe('Phone width: other pages', () => {
  test('coach section on Profile fits even with a long Bookings link', async ({ browser }) => {
    const ctx = await browser.newContext({ ...PHONE, storageState: state('caseworker') });
    const page = await ctx.newPage();
    await page.goto('/profile');
    // The coach section sits below the account details, so scroll to it first.
    const edit = page.getByRole('button', { name: 'Edit Outlook / Microsoft Bookings link' });
    await edit.scrollIntoViewIfNeeded();
    await expect(edit).toBeInViewport();
    await expectNoSidewaysPage(page);
    await ctx.close();
  });

  for (const [role, paths] of [
    ['resident', ['/', '/user-pass-form', '/empowerment-coaches', '/classes', '/announcements', '/profile', '/resources']],
    ['admin', ['/', '/admin-users/create', '/admin-empowerment-coaches', '/admin-forms']],
  ] as const) {
    test(`${role} pages fit the screen`, async ({ browser }) => {
      const ctx = await browser.newContext({ ...PHONE, storageState: state(role) });
      const page = await ctx.newPage();
      for (const path of paths) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await test.step(path, () => expectNoSidewaysPage(page));
      }
      await ctx.close();
    });
  }
});
