import { test as setup } from '@playwright/test';
import { ACCOUNTS, apiLogin, state, type Role } from './helpers';

// Logs in once per role and saves the cookies, so each spec starts signed in.
for (const role of Object.keys(ACCOUNTS) as Role[]) {
  setup(`log in as ${role}`, async ({ request }) => {
    await apiLogin(request, role);
    await request.storageState({ path: state(role) });
  });
}
