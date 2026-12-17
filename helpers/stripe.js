// helpers/stripe.js — pays on Stripe's hosted checkout page with Stripe's published TEST cards.
//
// Safety, checked before any card detail is typed:
//   1. BASE_URL must be a staging host (the word "staging" in the host name).
//   2. The checkout URL must contain a TEST session id (cs_test_...). A live session (cs_live_...)
//      stops the test at once with "STOPPED: not in Stripe TEST mode". Nothing is typed.
// Test cards never move real money: https://docs.stripe.com/testing
const { expect } = require('@playwright/test');

const CARDS = {
  success: '4242 4242 4242 4242',        // Visa, always succeeds
  declined: '4000 0000 0000 0002',       // generic decline
  insufficient: '4000 0000 0000 9995',   // insufficient funds
  threeDS: '4000 0025 0000 3155',        // asks for 3D Secure authentication
};

function portalHost() {
  return new URL(process.env.BASE_URL || 'https://portal.staging.hatchevent.com').hostname;
}

function assertStaging() {
  const host = portalHost();
  if (!/staging/i.test(host)) throw new Error(`STOPPED: payment tests run only against staging, not ${host}`);
}

/** Wait for the redirect to Stripe and refuse anything that is not a TEST-mode session. */
async function waitForTestCheckout(page) {
  assertStaging();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 45_000 });
  if (!/\/cs_test_/.test(page.url())) {
    throw new Error('STOPPED: Stripe checkout is not in TEST mode (no cs_test_ session in the URL). No card details were entered.');
  }
  await page.waitForLoadState('domcontentloaded');
  return page.url();
}

async function visible(locator) {
  return locator.first().isVisible().catch(() => false);
}

/** Fill Stripe's hosted card form. Field ids are Stripe's own and stable across their releases. */
async function fillCard(page, number) {
  const card = page.locator('#cardNumber');
  if (!(await visible(card))) {
    // Several payment methods: open the Card section first
    const accordion = page.locator('[data-testid="card-accordion-item-button"], #payment-method-accordion-item-title-card');
    if (await accordion.count()) await accordion.first().click();
  }
  await card.waitFor({ state: 'visible', timeout: 30_000 });

  const email = page.locator('#email');
  if (await visible(email) && !(await email.inputValue())) await email.fill(process.env.EO_EMAIL || 'uat-auto@example.com');

  await card.fill(number);
  await page.locator('#cardExpiry').fill('12 / 34');
  await page.locator('#cardCvc').fill('123');

  const name = page.locator('#billingName');
  if (await visible(name)) await name.fill('UAT-AUTO Test Card');
  const country = page.locator('#billingCountry');
  if (await visible(country)) await country.selectOption('SG').catch(() => {});
  const postal = page.locator('#billingPostalCode');
  if (await visible(postal)) await postal.fill('018989');

  // Stripe Link ("save my info") would ask for a phone number: keep it off
  const link = page.locator('#enableStripePass');
  if (await visible(link) && await link.isChecked().catch(() => false)) await link.uncheck({ force: true });
}

function submitButton(page) {
  return page.locator('[data-testid="hosted-payment-submit-button"], button.SubmitButton').first();
}

/** Pay with a test card. card: 'success' | 'declined' | 'insufficient' | 'threeDS' or a raw number. */
async function payWithTestCard(page, card = 'success') {
  await waitForTestCheckout(page);
  await fillCard(page, CARDS[card] || card);
  await submitButton(page).click();
  if (card === 'threeDS') await completeThreeDS(page);
}

/** Stripe's TEST 3D Secure page has a "Complete" button inside nested frames. */
async function completeThreeDS(page) {
  const outer = page.frameLocator('iframe[name^="__privateStripeFrame"], iframe[src*="three-ds"], iframe[src*="3ds"]').first();
  const inner = outer.frameLocator('iframe').first();
  const button = inner.getByRole('button', { name: /complete|authori[sz]e/i })
    .or(outer.getByRole('button', { name: /complete|authori[sz]e/i }));
  await button.first().click({ timeout: 30_000 });
}

/** After a successful payment Stripe sends the browser back to the portal. Returns the page text. */
async function expectBackOnPortal(page) {
  const host = portalHost();
  await page.waitForURL(u => new URL(u).hostname === host, { timeout: 90_000 });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  return (await page.locator('body').innerText()).replace(/\s+/g, ' ');
}

/** A declined test card keeps the buyer on Stripe with a clear message. */
async function expectDeclined(page) {
  await expect(page.getByText(/declined|insufficient funds/i).first()).toBeVisible({ timeout: 30_000 });
  expect(page.url()).toMatch(/checkout\.stripe\.com/);
}

/**
 * Pay with a redirect method (PayNow, FPX, GrabPay...) if the checkout offers one.
 * Stripe TEST mode shows an "Authorize test payment" page for these. Returns the method name, or
 * null when no such method is offered (the caller skips as missing test data).
 */
async function payWithBankMethod(page) {
  await waitForTestCheckout(page);
  const method = page.locator('[data-testid$="-accordion-item-button"]').filter({ hasText: /paynow|fpx|grabpay|bank/i }).first();
  if (!(await method.count())) return null;
  const name = (await method.innerText()).trim();
  await method.click();
  const email = page.locator('#email');
  if (await visible(email) && !(await email.inputValue())) await email.fill(process.env.EO_EMAIL || 'uat-auto@example.com');
  const holder = page.locator('#billingName');
  if (await visible(holder)) await holder.fill('UAT-AUTO Test');
  await submitButton(page).click();
  const authorise = page.getByRole('button', { name: /authori[sz]e test payment/i }).or(page.getByRole('link', { name: /authori[sz]e test payment/i }));
  await authorise.first().click({ timeout: 60_000 });
  return name;
}

module.exports = { CARDS, assertStaging, waitForTestCheckout, payWithTestCard, payWithBankMethod, expectBackOnPortal, expectDeclined };
