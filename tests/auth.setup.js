// tests/auth.setup.js — logs in once per role and stores the session for every spec.
// Credentials come ONLY from environment variables / GitHub Secrets. Never commit them.
const { test: setup, expect } = require('@playwright/test');
const fs = require('fs');
const { loginAsEO, loginAsVendor } = require('../helpers/auth');

fs.mkdirSync('.auth', { recursive: true });

setup('authenticate Event Organiser', async ({ page }) => {
  await loginAsEO(page);
  await expect(page).toHaveURL(/\/eo/);
  await page.context().storageState({ path: '.auth/eo.json' });
});

setup('authenticate Vendor', async ({ page }) => {
  await loginAsVendor(page);
  await expect(page).toHaveURL(/\/vendor/);
  await page.context().storageState({ path: '.auth/vendor.json' });
});

// Multi-account tests (tests/06-multi-account.spec.js): signs in every account in data/accounts.json.
// Never fails the run: an account that cannot sign in is recorded and MA-TC-01 reports it.
setup('sign in the multi-account test accounts', async () => {
  setup.setTimeout(120_000);
  const { request } = require('@playwright/test');
  const { signInAll } = require('../helpers/accounts');
  const out = await signInAll(request);
  const bad = Object.entries(out).filter(([, v]) => !v.ok);
  console.log(`Multi-account: ${Object.keys(out).length - bad.length} of ${Object.keys(out).length} test accounts signed in` +
    (bad.length ? `; not signed in: ${bad.map(([, v]) => `${v.email} (${v.message})`).join('; ')}` : ''));
});
