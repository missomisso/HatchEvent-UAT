// tests/05-payments.spec.js — real purchases on staging with Stripe TEST cards (no real money).
//
// Runs only when PAYMENTS is set (playwright.config.js leaves this file out otherwise):
//   PAYMENTS=on   card payment, declined card, 3D Secure card, bank method, vendor credits
//   PAYMENTS=all  also buys an RSVP package (uses up one event that has no package yet)
// On GitHub: Run workflow → payments = on. Scheduled runs switch it on every Monday.
//
// Safety: helpers/stripe.js stops before typing anything unless BASE_URL is staging and the Stripe
// session id starts with cs_test_. The write-guard still blocks RFQs, quotations, campaigns,
// invites and sends. Each purchase leaves a test invoice on the test account, which is expected.
const { ui, needs } = require('../helpers/robust');
const { test, expect, meta } = require('../helpers/fixtures');
const { open, tickTerms, bodyText, EO_STATE, VENDOR_STATE } = require('../helpers/portal');
const { payWithTestCard, payWithBankMethod, expectBackOnPortal, expectDeclined } = require('../helpers/stripe');
const { emailSent } = require('../helpers/email-log');

const ALL = /^all$/i.test(process.env.PAYMENTS || '');
const SUCCESS = /success|thank you|purchase (completed|confirmed|successful)|payment (successful|received|completed)|order confirmed/i;

/** "Total invoices N" on EO Billing (same reading as RFQ-TC-15). */
async function invoiceCount(page) {
  await open(page, '/eo/billing');
  const m = (await bodyText(page)).match(/Total invoices (\d+)/i);
  return m ? +m[1] : null;
}

/** Open the HatchEvent Services checkout (Vendor Evaluation Services, $100) and press the Stripe button. */
async function startServicesCheckout(page) {
  await open(page, '/eo/services');
  await page.getByRole('button', { name: ui('HatchEvent Services') }).first().click();
  await page.getByRole('button', { name: /Vendor Evaluation Services/ }).click();
  await page.getByRole('button', { name: ui('Continue') }).click();
  await expect(page).toHaveURL(/he-services\/summary/);
  await tickTerms(page);
  await page.getByRole('button', { name: /Secure checkout at STRIPE/i }).click();
}

/** Note the email-log result on the test; fail only when the log was readable and shows no email. */
async function checkEmail(key, since, label) {
  const r = await emailSent(key, since);
  if (!r.checked) { test.info().annotations.push({ type: 'note', description: `${label} email not checked (add ADMIN_EMAIL / ADMIN_PASSWORD secrets)` }); return; }
  test.info().annotations.push({ type: 'note', description: `${label} email (${key}): ${r.sent ? 'sent' : 'NOT sent'}` });
  expect(r.sent, `${label} email ${key} sent`).toBe(true);
}

test.describe('PAY · Event Organiser purchases', () => {
  test.use({ storageState: EO_STATE, allowWrites: ['payments'] });

  test('RFQ-TC-13 · Card payment end-to-end: HatchEvent Services paid with a test card, invoice and emails follow', meta('Full', null, 'Stripe TEST card 4242. Journey EO7-04 → EO7-05'), async ({ page }) => {
    const since = new Date();
    const before = await invoiceCount(page);
    await test.step('Pay on Stripe with the success card', async () => {
      await startServicesCheckout(page);
      await payWithTestCard(page, 'success');
    });
    await test.step('Back on the portal with a success message', async () => {
      expect(await expectBackOnPortal(page)).toMatch(SUCCESS);
    });
    await test.step('A new invoice is listed in Billing', async () => {
      await expect.poll(() => invoiceCount(page), { timeout: 60_000, intervals: [5_000] }).toBeGreaterThan(before ?? -1);
    });
    await test.step('Purchase emails fired (EO7-05)', async () => {
      await checkEmail('eo_purchese_services', since, 'Purchase Confirmed (Event Organiser)');
      await checkEmail('admin_purchese_services', since, 'Services Purchased (admin)');
    });
  });

  test('EO-TC-19 · Declined card is handled gracefully and no invoice is created', meta('Full', null, 'Stripe TEST card 4000 0000 0000 0002'), async ({ page }) => {
    const before = await invoiceCount(page);
    await startServicesCheckout(page);
    await payWithTestCard(page, 'declined');
    await expectDeclined(page);
    expect(await invoiceCount(page), 'no new invoice after a declined card').toBe(before);
  });

  test('PAY-TC-03 · 3D Secure card: authentication is asked for and the payment completes', meta('Full', null, 'Stripe TEST card 4000 0025 0000 3155'), async ({ page }) => {
    await startServicesCheckout(page);
    await payWithTestCard(page, 'threeDS');
    expect(await expectBackOnPortal(page)).toMatch(SUCCESS);
  });

  test('RFQ-TC-14 · Bank-transfer method (FPX / PayNow) pays in test mode when the checkout offers it', meta('Full', null, 'Skips when staging checkout offers card only'), async ({ page }) => {
    await startServicesCheckout(page);
    const method = await payWithBankMethod(page);
    test.skip(!method, 'Test data: staging checkout offers no bank-transfer method (card only)');
    test.info().annotations.push({ type: 'note', description: `Paid with ${method}` });
    expect(await expectBackOnPortal(page)).toMatch(SUCCESS);
  });

  test('PAY-TC-02 · RSVP package (Bronze) bought with a test card', meta('Full', null, 'Only with PAYMENTS=all: uses up one event without an RSVP package. Journey EO8-05'), async ({ page }) => {
    test.skip(!ALL, 'Runs only with PAYMENTS=all (uses up one event that has no RSVP package)');
    const since = new Date();
    await open(page, '/eo/rsvp');
    await needs(page.getByRole('button', { name: ui('Purchase Package') }), 'no event without an RSVP package on the test EO');
    await page.getByRole('button', { name: ui('Purchase Package') }).first().click();
    await expect(page).toHaveURL(/rsvp\/package/, { timeout: 30_000 });
    await page.getByRole('button', { name: /^Bronze Package/ }).click();
    await page.getByRole('button', { name: ui('Continue') }).click();
    await expect(page).toHaveURL(/package\/summary/);
    await tickTerms(page);
    await page.getByRole('button', { name: /Secure checkout at STRIPE/i }).click();
    await payWithTestCard(page, 'success');
    expect(await expectBackOnPortal(page)).toMatch(SUCCESS);
    await checkEmail('eo_purchese_packages', since, 'Package Purchased (Event Organiser)');
  });
});

test.describe('PAY · Vendor purchases', () => {
  test.use({ storageState: VENDOR_STATE, allowWrites: ['payments'] });

  /** Credits balance as shown on the Credits page, or null when it cannot be read. */
  async function creditBalance(page) {
    await open(page, '/vendor/credit-points/credits');
    const m = (await bodyText(page)).match(/(?:balance|available|total)[^\d]{0,40}([\d,]+)/i);
    return m ? +m[1].replace(/,/g, '') : null;
  }

  test('PAY-TC-01 · Credits Package A bought with a test card, balance goes up, emails follow', meta('Full', null, 'Stripe TEST card 4242. Journey VRFQ-6'), async ({ page }) => {
    const since = new Date();
    const before = await creditBalance(page);
    await open(page, '/vendor/credits');
    await page.getByRole('button', { name: /Package A/ }).click();
    await page.getByRole('button', { name: ui('Continue') }).click();
    await expect(page).toHaveURL(/credits\/summary/);
    await tickTerms(page);
    await page.getByRole('button', { name: /Payment via Stripe/i }).click();
    await payWithTestCard(page, 'success');
    expect(await expectBackOnPortal(page)).toMatch(SUCCESS);
    if (before === null) test.info().annotations.push({ type: 'note', description: 'Credit balance could not be read from the Credits page; balance not compared' });
    else await expect.poll(() => creditBalance(page), { timeout: 60_000, intervals: [5_000] }).toBeGreaterThan(before);
    await checkEmail('vendor_purchese_credits', since, 'Credits Purchased (vendor)');
    await checkEmail('admin_purchese_credits', since, 'Credits Purchased (admin)');
  });
});
