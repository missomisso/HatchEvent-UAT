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

// Since 20 Dec 2026 the portal shows "Standard Terms for Add-on Services for EO and Vendor" after the
// Stripe button. "Agree and continue" stays disabled until the terms are scrolled to the end; only then
// does the portal create the order (POST /orders/checkout) and redirect to Stripe.
const TERMS_HEADING = /Standard Terms for Add-on Services/i;
const AGREE = /Agree and continue/i;

/** Scrolls the add-on terms box to the end (the box under the heading that scrolls). */
async function scrollAddOnTermsToEnd(page) {
  for (let i = 0; i < 6; i++) {
    const atEnd = await page.evaluate((src) => {
      const h = [...document.querySelectorAll('h1,h2,h3,h4,h5')].find(x => new RegExp(src, 'i').test(x.textContent));
      if (!h) return false;
      const box = [...(h.parentElement || document.body).querySelectorAll('*')]
        .find(e => e.scrollHeight > e.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      if (!box) return true; // nothing to scroll: short terms
      box.scrollTop = box.scrollHeight;
      box.dispatchEvent(new Event('scroll', { bubbles: true }));
      return box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    }, TERMS_HEADING.source);
    if (atEnd) return;
    await page.waitForTimeout(300);
  }
}

/** If the add-on terms window is open: scroll to the end, check the button unlocks, press it. Returns true if it was shown. */
async function agreeAddOnTerms(page) {
  const heading = page.getByRole('heading', { name: TERMS_HEADING }).first();
  if (!(await heading.isVisible().catch(() => false))) return false;
  const agree = page.getByRole('button', { name: AGREE });
  await expect(agree, '"Agree and continue" is locked until the terms are scrolled to the end').toBeDisabled();
  await scrollAddOnTermsToEnd(page);
  await expect(agree).toBeEnabled({ timeout: 10_000 });
  await agree.click();
  return true;
}

/** Wait for the redirect to Stripe (agreeing to the add-on terms on the way) and refuse anything that is not a TEST-mode session. */
async function waitForTestCheckout(page) {
  assertStaging();
  const toStripe = () => page.waitForURL(/checkout\.stripe\.com/, { timeout: 45_000 });
  const terms = page.getByRole('heading', { name: TERMS_HEADING }).first();
  const first = await Promise.race([
    toStripe().then(() => 'stripe', () => null),
    terms.waitFor({ state: 'visible', timeout: 45_000 }).then(() => 'terms', () => null),
  ]);
  if (!first) throw new Error('Neither the Stripe checkout nor the add-on terms window appeared within 45 s after the Stripe button');
  if (first === 'terms') {
    await agreeAddOnTerms(page);
    await toStripe();
  }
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

module.exports = { CARDS, TERMS_HEADING, AGREE, assertStaging, agreeAddOnTerms, scrollAddOnTermsToEnd, waitForTestCheckout, payWithTestCard, payWithBankMethod, expectBackOnPortal, expectDeclined };
