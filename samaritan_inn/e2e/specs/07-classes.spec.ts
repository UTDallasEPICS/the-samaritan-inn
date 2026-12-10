import { test, expect } from '@playwright/test';
import { heading, state } from '../helpers';

test.describe('Classes (resident)', () => {
  test.use({ storageState: state('resident') });

  test('shows the Calendly calendar and no admin setting', async ({ page }) => {
    await page.goto('/classes');
    await heading(page, 'Classes');
    await expect(page.locator('#calendly-inline-widget')).toBeAttached();
    await expect(page.getByText('Calendly link (hidden)')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  });

  test('a resident cannot change the Calendly link through the API', async ({ page }) => {
    await page.goto('/classes');
    const res = await page.request.put('/api/classes/calendly', { data: { url: 'https://calendly.com/x/y' } });
    expect(res.status()).toBe(403);
  });
});

test.describe('Classes Calendly setting (admin)', () => {
  test.use({ storageState: state('admin') });

  test('link is masked; Edit validates; Cancel discards; Save confirms', async ({ page }) => {
    await page.goto('/classes');
    await expect(page.getByLabel('Calendly link (hidden)')).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();
    const input = page.locator('#calendly-url');
    await expect(input).toHaveValue('https://calendly.com/samaritan-inn-test/life-skills');

    await input.fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter the Calendly link.')).toBeVisible();

    await input.fill('https://example.com/event');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Calendly link must be a Calendly page/)).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Calendly link (hidden)')).toBeVisible();

    await page.getByRole('button', { name: 'Edit' }).click();
    await page.locator('#calendly-url').fill('https://calendly.com/samaritan-inn-test/life-skills-2');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Calendly link saved. The calendar below now uses it.')).toBeVisible();

    // Put the seeded link back.
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.locator('#calendly-url').fill('https://calendly.com/samaritan-inn-test/life-skills');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Calendly link saved/)).toBeVisible();
  });
});
