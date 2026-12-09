import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, heading, state, uniq, watchHealth } from '../helpers';

// The main list's items (the sidebar calendar repeats titles in its own list).
const item = (page: Page, title: string) => page.locator('li.bg-gray-50', { hasText: title });
const editBtn = (page: Page, title: string) => item(page, title).getByRole('button').nth(0);
const deleteBtn = (page: Page, title: string) => item(page, title).getByRole('button').nth(1);
const modal = (page: Page) => page.locator('div.fixed.inset-0');

test.describe('Announcements (resident)', () => {
  test.use({ storageState: state('resident') });

  test('can read announcements but has no New / Edit / Delete controls', async ({ page }) => {
    await page.goto('/announcements');
    await heading(page, 'Announcements');
    await expect(item(page, 'Seeded welcome note')).toBeVisible();
    await expect(page.getByRole('button', { name: /New Announcement/ })).toHaveCount(0);
    await expect(item(page, 'Seeded welcome note').getByRole('button')).toHaveCount(0);
  });

  test('a resident cannot post through the API', async ({ page }) => {
    await page.goto('/announcements');
    const res = await page.request.post('/api/announcements', { data: { title: 'x', content: 'y', author: 'z', date: '2026-12-09' } });
    expect([401, 403]).toContain(res.status());
  });
});

test.describe('Announcements (admin)', () => {
  test.use({ storageState: state('admin') });

  test('Post with empty fields is refused with a message', async ({ page }) => {
    await page.goto('/announcements');
    await page.getByRole('button', { name: 'New Announcement' }).click();
    let message = '';
    page.once('dialog', d => { message = d.message(); d.accept(); });
    await modal(page).getByRole('button', { name: 'Post' }).click();
    await expect.poll(() => message).toBe('Title, content, and date are required');
    await modal(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(modal(page)).toHaveCount(0);
  });

  test('create, edit and delete an announcement; residents see it', async ({ page, browser }) => {
    const health = watchHealth(page);
    const title = uniq('E2E notice');
    await page.goto('/announcements');
    await page.getByRole('button', { name: 'New Announcement' }).click();
    await modal(page).getByPlaceholder('Title').fill(title);
    await modal(page).getByPlaceholder('Content').fill('Dinner moves to 6pm.');
    await modal(page).getByRole('button', { name: 'Post' }).click();
    await expect(item(page, title)).toContainText('Dinner moves to 6pm.');

    const resident = await browser.newContext({ storageState: state('resident') });
    const rp = await resident.newPage();
    await rp.goto('/announcements');
    await expect(item(rp, title)).toBeVisible();

    await editBtn(page, title).click();
    await expect(modal(page).getByPlaceholder('Title')).toHaveValue(title);
    await modal(page).getByPlaceholder('Content').fill('Dinner moves to 6:30pm.');
    await modal(page).getByRole('button', { name: 'Save' }).click();
    await expect(item(page, title)).toContainText('Dinner moves to 6:30pm.');

    page.once('dialog', d => d.accept());
    await deleteBtn(page, title).click();
    await expect(item(page, title)).toHaveCount(0);
    await rp.reload();
    await expect(item(rp, title)).toHaveCount(0);
    await resident.close();
    expect(health).toEqual([]);
  });

  test('"Posted by" names the person who posted, not a fixed "Admin"', async ({ page }) => {
    const title = uniq('E2E author');
    await page.goto('/announcements');
    await page.getByRole('button', { name: 'New Announcement' }).click();
    await modal(page).getByPlaceholder('Title').fill(title);
    await modal(page).getByPlaceholder('Content').fill('Who wrote this?');
    await modal(page).getByRole('button', { name: 'Post' }).click();
    await expect(item(page, title)).toContainText(`Posted by ${ACCOUNTS.admin.name}`);
  });

  test('Delete asks first; dismissing keeps the announcement', async ({ page }) => {
    await page.goto('/announcements');
    page.once('dialog', d => d.dismiss());
    await deleteBtn(page, 'Seeded welcome note').click();
    await expect(item(page, 'Seeded welcome note')).toBeVisible();
  });

  test('the Events section can be reached', async ({ page }) => {
    // The page has an Events mode (New Event, event list) but no tab or button opens it.
    await page.goto('/announcements');
    await expect(page.getByRole('button', { name: /^Events$/ }).or(page.getByRole('tab', { name: /Events/ }))).toBeVisible({ timeout: 3000 });
  });
});

test.describe('Announcements (caseworker)', () => {
  test.use({ storageState: state('caseworker') });
  test('coaches can post announcements too', async ({ page }) => {
    await page.goto('/announcements');
    await expect(page.getByRole('button', { name: 'New Announcement' })).toBeVisible();
  });
});
