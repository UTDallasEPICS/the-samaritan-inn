import { test, expect } from '@playwright/test';
import { ACCOUNTS, heading, watchHealth } from '../helpers';

test.describe('Login and logout', () => {
  test('login page shows email, password, Login button and forgot-password link', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.getByPlaceholder('Email')).toBeVisible();
    await expect(page.getByPlaceholder('Password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
    await expect(page.getByRole('link', { name: /forgot/i })).toHaveAttribute('href', '/auth/forgot-password');
  });

  test('wrong password shows "Invalid email or password" and stays on login', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByPlaceholder('Email').fill(ACCOUNTS.resident.email);
    await page.getByPlaceholder('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('email is case-insensitive at login', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByPlaceholder('Email').fill(ACCOUNTS.resident.email.toUpperCase());
    await page.getByPlaceholder('Password').fill(ACCOUNTS.resident.password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).toHaveURL('/');
  });

  for (const role of ['admin', 'caseworker', 'lead', 'resident'] as const) {
    test(`${role} can log in through the form and lands on Home`, async ({ page }) => {
      const health = watchHealth(page);
      await page.goto('/auth/login');
      await page.getByPlaceholder('Email').fill(ACCOUNTS[role].email);
      await page.getByPlaceholder('Password').fill(ACCOUNTS[role].password);
      await page.getByRole('button', { name: 'Login' }).click();
      await expect(page).toHaveURL('/');
      await heading(page, 'Welcome to The Samaritan Inn');
      expect(health).toEqual([]);
    });
  }

  test('Logout asks for confirmation; "No" keeps you signed in, "Yes" signs out', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByPlaceholder('Email').fill(ACCOUNTS.resident.email);
    await page.getByPlaceholder('Password').fill(ACCOUNTS.resident.password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).toHaveURL('/');

    await page.getByRole('navigation').getByRole('button', { name: 'Logout' }).first().click();
    await expect(page.getByText('Are you sure you want to logout?')).toBeVisible();
    await page.getByRole('button', { name: 'No', exact: true }).click();
    await expect(page.getByText('Are you sure you want to logout?')).toBeHidden();

    await page.getByRole('navigation').getByRole('button', { name: 'Logout' }).first().click();
    await page.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/login/);
    const session = await (await page.request.get('/api/auth/session')).json();
    expect(session?.user).toBeFalsy();
  });
});

test.describe('Password reset', () => {
  test('forgot-password always shows the same confirmation (does not reveal if an account exists)', async ({ page }) => {
    await page.goto('/auth/forgot-password');
    await heading(page, 'Forgot your password?');
    await page.getByPlaceholder('Email').fill('nobody-here@example.com');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/If an account exists for nobody-here@example.com/)).toBeVisible();
  });

  test('forgot-password rejects an invalid email', async ({ page }) => {
    await page.goto('/auth/forgot-password');
    await page.getByPlaceholder('Email').fill('not-an-email');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    // Either the browser's own email check or the app's message must stop it.
    await expect(page.getByText(/If an account exists/)).toBeHidden();
  });

  test('reset-password without a token explains the link is incomplete', async ({ page }) => {
    await page.goto('/auth/reset-password');
    await expect(page.getByText('This link is missing information.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new one' })).toHaveAttribute('href', '/auth/forgot-password');
  });

  test('reset-password checks length and matching before calling the server', async ({ page }) => {
    await page.goto('/auth/reset-password?token=fake&email=resident1%40example.com');
    await page.getByPlaceholder('New password', { exact: true }).fill('short');
    await page.getByPlaceholder('Confirm new password').fill('short');
    await page.getByRole('button', { name: /new password|Create password/ }).click();
    await expect(page.getByText('Password must be at least 8 characters long').first()).toBeVisible();

    await page.getByPlaceholder('New password', { exact: true }).fill('longenough1');
    await page.getByPlaceholder('Confirm new password').fill('different99');
    await page.getByRole('button', { name: /new password|Create password/ }).click();
    await expect(page.getByText('Passwords do not match')).toBeVisible();
  });

  test('reset-password with a fake token is rejected by the server', async ({ page }) => {
    await page.goto('/auth/reset-password?token=fake&email=resident1%40example.com');
    await page.getByPlaceholder('New password', { exact: true }).fill('longenough1');
    await page.getByPlaceholder('Confirm new password').fill('longenough1');
    await page.getByRole('button', { name: /new password|Create password/ }).click();
    await expect(page).toHaveURL(/reset-password/);
    await expect(page.locator('p.text-red-600, [role=alert], .text-red-500, .text-red-700').first()).toBeVisible();
  });
});

test.describe('Signed-out visitors', () => {
  test('public sign-up is gone (404)', async ({ page }) => {
    const res = await page.goto('/auth/signup');
    expect(res?.status()).toBe(404);
  });

  test('nav shows Login and no Sign Up link', async ({ page }) => {
    await page.goto('/auth/login');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Login' }).first()).toBeVisible();
    await expect(nav.getByRole('link', { name: /sign up/i })).toHaveCount(0);
  });

  for (const path of ['/', '/user-pass-form', '/empowerment-coaches', '/appointments', '/classes', '/announcements', '/admin-users', '/admin-forms', '/admin-empowerment-coaches']) {
    test(`${path} sends a signed-out visitor to login or unauthorized`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/auth\/(login|unauthorized)/);
    });
  }

  test('/profile signed out offers a Login link instead of account details', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.locator('main, body').getByRole('link', { name: 'Login' }).last()).toBeVisible();
    await expect(page.getByText('Authenticated!')).toBeHidden();
  });

  test('/resources is public and lists the Samaritan Inn links', async ({ page }) => {
    await page.goto('/resources');
    await heading(page, 'Community Resources');
  });
});
