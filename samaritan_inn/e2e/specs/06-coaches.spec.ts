import { test, expect, type Page } from '@playwright/test';
import { heading, state, watchHealth } from '../helpers';

const CW1_LINK = 'https://outlook.office.com/book/CaseWorker1@saminn.org/';

/** The smallest block on the Manage Coaches list that holds this coach and an Edit button. */
const coachCard = (page: Page, name: string) =>
  page.locator('div', { has: page.getByRole('button', { name: 'Edit' }) }).filter({ hasText: name }).last();

test.describe('Empowerment Coaches directory (resident)', () => {
  test.use({ storageState: state('resident') });

  test('lists coaches with their details and a working Book link', async ({ page }) => {
    const health = watchHealth(page);
    await page.goto('/empowerment-coaches');
    await heading(page, 'Empowerment Coaches');
    await expect(page.getByText('Case Worker 1').first()).toBeVisible();
    await expect(page.getByText('(214) 555-0101')).toBeVisible();
    const book = page.locator('li', { hasText: 'Case Worker 1' }).getByRole('link', { name: 'Book an Appointment' });
    await expect(book).toHaveAttribute('href', CW1_LINK);
    await expect(book).toHaveAttribute('target', '_blank');
    expect(health).toEqual([]);
  });

  test('a coach without a link shows the "not set up" message instead of a button', async ({ page }) => {
    await page.goto('/empowerment-coaches');
    const jordan = page.locator('li', { hasText: 'Jordan Rivers' });
    await expect(jordan.getByText(/Online booking isn.t set up for this coach yet/)).toBeVisible();
    await expect(jordan.getByRole('link', { name: 'Book an Appointment' })).toHaveCount(0);
  });

  test('search filters by name, title or room, and says when nothing matches', async ({ page }) => {
    await page.goto('/empowerment-coaches');
    const search = page.getByPlaceholder('Search by name, title or room');
    await search.fill('Senior');
    await expect(page.locator('li', { hasText: 'Jordan Rivers' })).toBeVisible();
    await expect(page.locator('li', { hasText: 'Case Worker 1' })).toHaveCount(0);
    await search.fill('B-101');
    await expect(page.locator('li', { hasText: 'Case Worker 1' })).toBeVisible();
    await search.fill('zzzz');
    await expect(page.getByText(/No Empowerment Coaches match/)).toBeVisible();
  });

  test('residents do not see the coach-only "My Information" link', async ({ page }) => {
    await page.goto('/empowerment-coaches');
    await expect(page.getByRole('link', { name: /My Information/ })).toHaveCount(0);
  });

  test('My Appointments page points residents to the coach list and loads upcoming appointments', async ({ page }) => {
    await page.goto('/appointments');
    await heading(page, 'My Appointments');
    await expect(page.getByText('You have no upcoming appointments.', { exact: false })).toBeVisible();
    await page.getByRole('link', { name: 'Find an Empowerment Coach' }).click();
    await expect(page).toHaveURL('/empowerment-coaches');
  });

  test('a resident cannot open Manage Coaches', async ({ page }) => {
    await page.goto('/admin-empowerment-coaches');
    await expect(page).not.toHaveURL('/admin-empowerment-coaches');
  });
});

test.describe('Coach view (caseworker1)', () => {
  test.use({ storageState: state('caseworker') });

  test('"My Information →" on the directory opens the coach\'s own profile', async ({ page }) => {
    await page.goto('/empowerment-coaches');
    await page.getByRole('link', { name: /My Information/ }).click();
    await expect(page).toHaveURL('/appointments');
    await heading(page, 'My Information');
    await expect(page.getByText('B-101')).toBeVisible();
  });

  test('phone: invalid value is refused, valid value saves, Cancel discards', async ({ page }) => {
    await page.goto('/appointments');
    await page.getByRole('button', { name: 'Edit Phone' }).click();
    const input = page.getByLabel('Phone', { exact: true });
    await input.fill('abc');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter a valid phone number, e.g. (214) 555-0100.')).toBeVisible();
    await input.fill('(214) 555-0199');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Phone saved.')).toBeVisible();
    await expect(page.getByText('(214) 555-0199')).toBeVisible();

    await page.getByRole('button', { name: 'Edit Phone' }).click();
    await page.getByLabel('Phone', { exact: true }).fill('(214) 555-0000');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('(214) 555-0199')).toBeVisible();

    // Put the seeded number back for other tests.
    await page.getByRole('button', { name: 'Edit Phone' }).click();
    await page.getByLabel('Phone', { exact: true }).fill('(214) 555-0101');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Phone saved.')).toBeVisible();
  });

  test('booking link must be a Microsoft Bookings / Outlook URL', async ({ page }) => {
    await page.goto('/appointments');
    await page.getByRole('button', { name: 'Edit Outlook / Microsoft Bookings link' }).click();
    await page.getByLabel('Outlook / Microsoft Bookings link').fill('https://example.com/book');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Booking link must be a Microsoft Bookings page/)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('the same booking link is editable from Profile', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Outlook Bookings link' })).toBeVisible();
    await expect(page.getByRole('link', { name: CW1_LINK })).toBeVisible();
  });

  test('a caseworker cannot open Manage Coaches', async ({ page }) => {
    await page.goto('/admin-empowerment-coaches');
    await expect(page).not.toHaveURL('/admin-empowerment-coaches');
  });
});

test.describe('Manage Empowerment Coaches (admin)', () => {
  test.use({ storageState: state('admin') });

  test('add, edit and delete a coach; the resident directory follows along', async ({ page, browser }) => {
    const health = watchHealth(page);
    const name = `E2E Coach ${Date.now().toString(36)}`;
    await page.goto('/admin-empowerment-coaches');
    await heading(page, 'Manage Empowerment Coaches');

    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Email').fill(`${name.replace(/\s/g, '.').toLowerCase()}@example.com`);
    await page.getByLabel('Title').fill('Coach');
    await page.getByLabel('Room').fill('Z-9');
    await page.getByLabel('Outlook / Microsoft Bookings link').fill('https://outlook.office.com/book/e2e@saminn.org/');
    await page.getByRole('button', { name: 'Add Empowerment Coach' }).click();
    await expect(coachCard(page, name)).toBeVisible();
    await expect(coachCard(page, name).getByRole('link', { name: /Bookings page/ })).toBeVisible();

    const resident = await browser.newContext({ storageState: state('resident') });
    const rp = await resident.newPage();
    await rp.goto('/empowerment-coaches');
    await expect(rp.locator('li', { hasText: name })).toBeVisible();

    await coachCard(page, name).getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('button', { name: 'Save Changes' })).toBeVisible();
    await page.getByLabel('Title').fill('Senior E2E Coach');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(coachCard(page, name)).toContainText('Senior E2E Coach');

    page.once('dialog', d => d.accept());
    await coachCard(page, name).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(name)).toHaveCount(0);
    await rp.reload();
    await expect(rp.locator('li', { hasText: name })).toHaveCount(0);
    await resident.close();
    expect(health).toEqual([]);
  });

  test('Edit → Cancel leaves the form in "Add" mode', async ({ page }) => {
    await page.goto('/admin-empowerment-coaches');
    await coachCard(page, 'Jordan Rivers').getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('Jordan Rivers');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Add Empowerment Coach' })).toBeVisible();
  });

  test('a non-Bookings link is refused with a message', async ({ page }) => {
    await page.goto('/admin-empowerment-coaches');
    await page.getByLabel('Name').fill('Bad Link Coach');
    await page.getByLabel('Email').fill('bad.link@example.com');
    await page.getByLabel('Outlook / Microsoft Bookings link').fill('https://example.com/x');
    await page.getByRole('button', { name: 'Add Empowerment Coach' }).click();
    await expect(page.getByText(/Booking link must be a Microsoft Bookings page/)).toBeVisible();
  });

  test('Delete asks first; dismissing keeps the coach', async ({ page }) => {
    await page.goto('/admin-empowerment-coaches');
    page.once('dialog', d => d.dismiss());
    await coachCard(page, 'Jordan Rivers').getByRole('button', { name: 'Delete' }).click();
    await expect(coachCard(page, 'Jordan Rivers')).toBeVisible();
  });
});
