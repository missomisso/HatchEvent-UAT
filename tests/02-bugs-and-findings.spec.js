// tests/02-bugs-and-findings.spec.js
//   REG-BUG-xx  → regression checks for bugs in the Bug Log not already covered by a journey TC
//   NEW-xx      → retired 9 Dec 2026 (not bugs, per Laurent); kept in archive/new-findings.spec.js.txt
//
// Open bugs use test.fail(): the test PASSES while the bug is still there, and turns RED
// ("unexpected pass") the day it is fixed — that is the signal to re-test and close it.
const { test, expect, meta } = require('../helpers/fixtures');
const { open, heading, bodyText, wizard, NO_STATE, EO_STATE, VENDOR_STATE } = require('../helpers/portal');

const ok = async (request, url) => (await request.get(url, { failOnStatusCode: false, maxRedirects: 5 })).status();

test.describe('Regression · public', () => {
  test.use({ storageState: NO_STATE });

  test('REG-BUG-07 · Blog link on the main page works', meta('Full', 'BUG-07'), async ({ page, request }) => {
    await open(page, '/home');
    const href = await page.getByRole('link', { name: 'Blog', exact: true }).first().getAttribute('href');
    expect(await ok(request, href), href).toBeLessThan(400);
  });
});

test.describe('Regression · EO', () => {
  test.use({ storageState: EO_STATE });

  test('REG-BUG-43 · "Email vendor summary" button is shown', meta('Full', 'BUG-43'), async ({ page }) => {
    await open(page, '/eo/enquiries');
    // renamed from the envelope icon "Send vendor summary email" to the button "Email vendor summary" (Dec 2026)
    await expect(page.getByRole('button', { name: /^(Email vendor summary|Send vendor summary email)$/ }).first()).toBeVisible();
  });

  test('REG-BUG-41 · "here" on the RSVP package page is a working link', meta('Full', 'BUG-41'), async ({ page }) => {
    test.fail(true, 'BUG-41 open — "here" is plain text with no link');
    await open(page, '/eo/rsvp');
    await page.getByRole('button', { name: 'Purchase Package' }).first().click();
    await expect(page).toHaveURL(/rsvp\/package/, { timeout: 30_000 });
    const here = page.getByText(/^here$/i).first();
    await expect(here).toBeVisible();
    expect(await here.evaluate(e => !!e.closest('a[href]') || e.getAttribute('role') === 'link')).toBe(true);
  });

  test('REG-BUG-45 · RSVP package page opened directly still lists the packages', meta('Full', 'BUG-45', 'Via "Purchase Package" it works; opened directly (bookmark/refresh) it shows no packages'), async ({ page }) => {
    test.fail(true, 'BUG-45 open — direct /eo/rsvp/package shows no packages');
    await open(page, '/eo/rsvp/package');
    await expect(heading(page, 'Gold Package')).toBeVisible({ timeout: 15_000 });
  });

  test('REG-BUG-45b · RSVP package page survives a browser refresh', meta('Full', 'BUG-45'), async ({ page }) => {
    test.fail(true, 'BUG-45 open — refresh loses event context');
    await open(page, '/eo/rsvp');
    await page.getByRole('button', { name: 'Purchase Package' }).first().click();
    await expect(heading(page, 'Gold Package')).toBeVisible({ timeout: 30_000 });
    await page.reload(); await page.waitForLoadState('networkidle').catch(() => {});
    await expect(heading(page, 'Gold Package')).toBeVisible({ timeout: 15_000 });
  });
});

