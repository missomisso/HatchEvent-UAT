# Stripe test payments

HatchEvent takes payments through **Stripe Checkout**: the portal sends the buyer to `checkout.stripe.com` and Stripe sends them back after paying. Since 20 Dec 2026 a **Standard Terms for Add-on Services** window opens first; "Agree and continue" unlocks only once the terms are scrolled to the end. The tests scroll, check the lock, and agree (`agreeAddOnTerms` in `helpers/stripe.js`). NEG-TC-21 and NEG-TC-22 check the lock every day without paying. Staging uses Stripe **test mode**, so test card numbers complete real purchases on staging and no money moves.

`tests/05-payments.spec.js` uses this to test the purchase flows end to end.

## What it tests

| Test | Flow | Card | Checks |
|---|---|---|---|
| RFQ-TC-13 | HatchEvent Services, Vendor Evaluation ($100) | 4242 4242 4242 4242 | Back on the portal with a success message, a new invoice in Billing, the Purchase Confirmed and admin emails fired (journey step EO7-05) |
| EO-TC-19 | Same flow | 4000 0000 0000 0002 (declined) | Stripe shows the decline and no invoice is created |
| PAY-TC-03 | Same flow | 4000 0025 0000 3155 (3D Secure) | The authentication step is completed and the payment goes through |
| RFQ-TC-14 | Same flow, bank method (FPX, PayNow) | Test authorisation page | Skipped as **Test data** when the checkout offers card only |
| PAY-TC-01 | Vendor Credits, Package A | 4242 4242 4242 4242 | Success message, credit balance goes up, vendor and admin Credits Purchased emails fired (VRFQ-6) |
| PAY-TC-02 | RSVP package, Bronze | 4242 4242 4242 4242 | Success message and Package Purchased email (EO8-05). **Only with `PAYMENTS=all`**, because it uses up one event that has no package yet |

Stripe lists every test card at https://docs.stripe.com/testing.

## How to run it

- **Automatically:** the 03:00 run every Monday includes it.
- **On GitHub:** Actions > HatchEvent UAT > Run workflow, then set **payments** to `on` (or `all`). To run only the payment tests, also pick suite `payments`.
- **On your computer:** `npm run test:payments` (or `PAYMENTS=all npm run test:payments`).

Without `PAYMENTS`, the file is left out of the run altogether, so a weeknight run never replaces the Monday payment results with "Skipped".

## Safety

`helpers/stripe.js` checks two things **before typing any card detail**:

1. The portal address (`BASE_URL`) contains `staging`.
2. The Stripe checkout address contains a **test** session id (`cs_test_...`).

If either check fails, the test stops with **STOPPED** and nothing is typed. These checks were tried against a simulated live checkout and a production address before release.

The write guard still blocks RFQs, quotations, campaigns, invitations and sends during the payment tests. Only purchase calls are let through.

## Checking the emails

When the optional secrets `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set, each payment test reads the staging admin email log and checks that the right email was sent after the purchase. The log records the template key, and every email footer shows its journey code:

| Purchase | Event Organiser or vendor email | Admin email |
|---|---|---|
| HatchEvent Services (EO7-05) | `eo_purchese_services` | `admin_purchese_services` |
| RSVP package (EO8-05) | `eo_purchese_packages` | `admin_purchese_packages` |
| Credits (VRFQ-6) | `vendor_purchese_credits` | `admin_purchese_credits` |

Without those secrets the test passes on the purchase alone and notes "email not checked".

## What the runs leave behind

Each paid run adds test invoices to the test accounts, adds credits to the test vendor, and sends the purchase emails to the test inboxes and the admin inbox. That is expected. It is also why payments run weekly, not nightly.

## If a payment test fails

- **STOPPED: not in Stripe TEST mode**: staging checkout is using live keys. Do not re-run. Tell iFoundries at once.
- **Neither the Stripe checkout nor the add-on terms window appeared**: the portal changed what happens after the Stripe button. Open the HTML report screenshot and update `waitForTestCheckout` in `helpers/stripe.js`.
- **Element not found on checkout.stripe.com**: Stripe changed its page. Update the field selectors in `helpers/stripe.js`.
- **Purchase worked but no invoice or email**: likely a product bug. Check Billing and the admin email log by hand, then log it.
- **Blocked by UAT write-guard** in the test notes: the portal called a purchase address the guard does not know. Add a pattern to the `payments` scope in `helpers/fixtures.js`.
