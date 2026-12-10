import { test, expect } from '@playwright/test';
import { heading, state, watchHealth, type Role } from '../helpers';

// Where each top-bar link must lead, and the heading that proves the page loaded.
const TOP_LINKS: [string, string, RegExp][] = [
  ['Home', '/', /Welcome to The Samaritan Inn/],
  ['Classes', '/classes', /Classes/],
  ['Resources', '/resources', /Community Resources/],
  ['Announcements', '/announcements', /Announcements/],
  ['Appointments', '/empowerment-coaches', /Empowerment Coaches/],
];

const PASS_PAGE: Record<Role, [string, RegExp]> = {
  resident: ['/user-pass-form', /Pass Forms/],
  resident2: ['/user-pass-form', /Pass Forms/],
  resident3: ['/user-pass-form', /Pass Forms/],
  caseworker: ['/admin-forms', /Pass Forms — Admin/],
  caseworker2: ['/admin-forms', /Pass Forms — Admin/],
  lead: ['/admin-forms', /Pass Forms — Admin/],
  admin: ['/admin-forms', /Pass Forms — Admin/],
};

for (const role of ['resident', 'caseworker', 'lead', 'admin'] as const) {
  test.describe(`Top bar as ${role}`, () => {
    test.use({ storageState: state(role) });

    for (const [label, path, h] of TOP_LINKS) {
      test(`"${label}" opens ${path}`, async ({ page }) => {
        const health = watchHealth(page);
        await page.goto('/resources');
        await page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first().click();
        await expect(page).toHaveURL(path);
        await heading(page, h);
        expect(health).toEqual([]);
      });
    }

    test(`"Pass" opens the right pass-forms page for a ${role}`, async ({ page }) => {
      await page.goto('/resources');
      await page.getByRole('navigation').getByRole('link', { name: 'Pass', exact: true }).first().click();
      const [path, h] = PASS_PAGE[role];
      await expect(page).toHaveURL(path);
      await heading(page, h);
    });

    test('logo returns to Home', async ({ page }) => {
      await page.goto('/resources');
      await page.getByRole('navigation').getByRole('link').filter({ has: page.getByAltText('The Samaritan Inn') }).click();
      await expect(page).toHaveURL('/');
    });
  });
}

test.describe('Profile menu', () => {
  test.describe('admin', () => {
    test.use({ storageState: state('admin') });
    test('Profile menu has My Profile, Manage Users and Manage Coaches, each working', async ({ page }) => {
      for (const [item, path, h] of [
        ['My Profile', '/profile', /Profile/],
        ['Manage Users', '/admin-users', /Manage Users/],
        ['Manage Coaches', '/admin-empowerment-coaches', /Manage Empowerment Coaches/],
      ] as const) {
        await page.goto('/resources');
        await page.getByRole('navigation').getByRole('button', { name: 'Profile' }).click();
        await page.getByRole('menuitem', { name: item }).click();
        await expect(page).toHaveURL(path);
        await heading(page, h);
      }
    });
  });

  for (const role of ['resident', 'caseworker', 'lead'] as const) {
    test.describe(role, () => {
      test.use({ storageState: state(role) });
      test('has a plain Profile link and no admin menu items', async ({ page }) => {
        await page.goto('/resources');
        const nav = page.getByRole('navigation');
        await expect(nav.getByRole('link', { name: 'Profile', exact: true }).first()).toBeVisible();
        await expect(nav.getByText('Manage Users')).toHaveCount(0);
        await expect(nav.getByText('Manage Coaches')).toHaveCount(0);
      });
    });
  }
});

test.describe('Home page', () => {
  test.use({ storageState: state('resident') });

  test('tiles: Appointments "View" opens the coaches page', async ({ page }) => {
    await page.goto('/');
    await page.locator('div', { has: page.getByRole('heading', { name: 'Appointments', level: 2 }) }).filter({ hasNot: page.getByRole('heading', { name: 'Classes', level: 2 }) }).getByRole('link', { name: 'View' }).last().click();
    await expect(page).toHaveURL('/empowerment-coaches');
  });

  test('tiles: Classes opens /classes', async ({ page }) => {
    await page.goto('/');
    await page.locator('main, body').getByRole('link', { name: 'Classes', exact: true }).last().click();
    await expect(page).toHaveURL('/classes');
  });

  test('tiles: Pass Forms "View" opens /user-pass-form', async ({ page }) => {
    await page.goto('/');
    await page.locator('div', { has: page.getByRole('heading', { name: 'Pass Forms', level: 2 }) }).getByRole('link', { name: 'View' }).last().click();
    await expect(page).toHaveURL('/user-pass-form');
  });

  test('"Navigate to inFlow" opens a real inFlow address in a new tab', async ({ page }) => {
    // Answer for the outside site so the test never calls it.
    await page.context().route(/^https?:\/\/(?!localhost)/, route => route.fulfill({ body: 'inFlow stub' }));
    await page.goto('/');
    const popupPromise = page.waitForEvent('popup', { timeout: 5000 }).catch(() => null);
    await page.getByRole('button', { name: /Navigate to inFlow/ }).click();
    const popup = await popupPromise;
    expect(popup, 'a new tab should open').not.toBeNull();
    // The tab opens with noopener, so its address fills in once it starts loading.
    await popup!.waitForURL(/^https?:\/\/(?!localhost)/, { timeout: 5000 });
  });

  test('landing calendar shows announcement dates', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[title*="announcement"]').first()).toBeVisible();
  });
});

test.describe('Retired pages', () => {
  test.use({ storageState: state('resident') });
  test('no link anywhere in the top bar points to the old booking pages', async ({ page }) => {
    await page.goto('/');
    const hrefs = await page.getByRole('navigation').getByRole('link').evaluateAll(as => as.map(a => a.getAttribute('href')));
    expect(hrefs).not.toContain('/appointments/my-events');
    expect(hrefs).not.toContain('/appointments/calendar-form');
  });

  test('old Salesforce booking page /appointments/calendar-form is retired (redirects or 404)', async ({ page }) => {
    const res = await page.goto('/appointments/calendar-form');
    const retired = res?.status() === 404 || !page.url().includes('/appointments/calendar-form');
    expect(retired, 'the old Salesforce time-picker is still reachable by URL').toBe(true);
  });

  test('old "Schedule an Event" page /appointments/my-events is retired (redirects or 404)', async ({ page }) => {
    const res = await page.goto('/appointments/my-events');
    const retired = res?.status() === 404 || !page.url().includes('/appointments/my-events');
    expect(retired, 'the old Schedule an Event page is still reachable by URL').toBe(true);
  });
});
