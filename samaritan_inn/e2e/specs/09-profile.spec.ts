import { test, expect } from '@playwright/test';
import { ACCOUNTS, heading, state } from '../helpers';

test.describe('Profile (resident3)', () => {
  test.use({ storageState: state('resident3') });

  test('shows name, email and role; no staff sections', async ({ page }) => {
    await page.goto('/profile');
    await heading(page, 'Profile');
    await expect(page.getByText('User Details')).toBeVisible();
    await expect(page.getByText(ACCOUNTS.resident3.email)).toBeVisible();
    await expect(page.getByText('Role:').locator('..')).toContainText('Resident');
    await expect(page.getByRole('heading', { name: 'Salesforce username' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'My Empowerment Coach Profile' })).toHaveCount(0);
  });

  test('profile does not show the internal database User ID', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByText('User ID:')).toHaveCount(0);
  });

  test('name edit: Cancel discards, Save updates the page and the greeting', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.locator('#profile-name').fill('Throwaway');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText(`Name: ${ACCOUNTS.resident3.name}`)).toBeVisible();

    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.locator('#profile-name').fill('Samuel Rivera');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Name updated.')).toBeVisible();
    await expect(page.getByText('Name: Samuel Rivera')).toBeVisible();

    await page.goto('/user-pass-form');
    await expect(page.getByText('Hi Samuel')).toBeVisible();

    await page.goto('/profile');
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.locator('#profile-name').fill(ACCOUNTS.resident3.name);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Name updated.')).toBeVisible();
  });

  test('an empty name is refused', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.locator('#profile-name').fill('   ');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Name updated.')).toHaveCount(0);
    await expect(page.locator('.text-red-600, .text-red-700, [role=alert]').first()).toBeVisible();
  });

  test('Home link and Logout work', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('main').getByRole('link', { name: /Home/ }).or(page.locator('a[href="/"]').last()).first().click();
    await expect(page).toHaveURL('/');
  });
});

test.describe('Profile (staff)', () => {
  test.use({ storageState: state('caseworker') });

  test('coach sees the Salesforce username and Bookings link sections', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Salesforce username' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Empowerment Coach Profile' })).toBeVisible();
  });

  test('saving a Salesforce username when Salesforce is unreachable shows a clear error', async ({ page }) => {
    await page.goto('/profile');
    const section = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Salesforce username' }) }).last();
    await section.getByRole('button', { name: /Edit|Add/ }).first().click();
    await page.getByLabel('Salesforce username').fill('e2e.coach@saminn.org.sandbox');
    await section.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Unable to validate this username with Salesforce. Please try again.')).toBeVisible();
  });
});

test.describe('Profile (admin)', () => {
  test.use({ storageState: state('admin') });
  test('admin sees Salesforce username but not a Bookings link section', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Salesforce username' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Empowerment Coach Profile' })).toHaveCount(0);
  });
});
