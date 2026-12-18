# Writing and fixing tests

This guide shows how to add a test, fix one that broke after a staging release, and keep the results free of non-bugs.

## A worked example

This is a real test from `tests/vendor-registration.spec.js`, with notes:

```js
const { ui, needs } = require('../helpers/robust');
const { test, expect, meta } = require('../helpers/fixtures');        // always import test from fixtures
const { open, pastRfqs, VENDOR_STATE } = require('../helpers/portal');

test.describe('VD-TC-05–26 · Signed-in vendor', () => {
  test.use({ storageState: VENDOR_STATE });                             // log in as the test vendor

  test('VD-TC-18 · Expired RFQs offer no Submit / Purchase / Reject (BUG-40)',   // ID first, then a plain sentence
       meta('Full', 'BUG-40'),                                          // depth, then linked Bug Log bugs
       async ({ page }) => {
    await open(page, '/vendor/rfqs');                                   // open() waits for the page to settle
    await page.getByRole('button', { name: ui('Expired', true) }).click();   // ui() matches wording loosely
    await needs(page.getByText(/Status\s*Expired/), 'no expired RFQ on the test vendor');  // skip, not fail, when data is missing
    const past = pastRfqs(page);                                        // look only where the check applies
    await expect(past.getByText(/Expiry reason/).first()).toBeVisible();
    for (const b of ['Submit', 'Purchase', 'Reject', 'Accept']) {
      await expect(past.getByRole('button', { name: ui(b, true) }), `${b} on expired RFQ`).toHaveCount(0);
    }
  });
});
```

The test ID must match the tracker row. The text after `·` becomes the scenario in the tracker.

## Building blocks

| Helper | File | Use it to |
|---|---|---|
| `test`, `expect`, `meta(depth, bugs, note)` | `helpers/fixtures.js` | Write every test. `meta` sets the depth (Full, Partial or Manual) and links bugs |
| `ui('Text', exact)` | `helpers/robust.js` | Match on-screen wording. It ignores case, spacing, icons, filler words, "&" or "and", British or American spelling, and the renames in `RENAMES` |
| `needs(locator, 'what')` | `helpers/robust.js` | Skip with "Test data: ..." when staging has no data for the check |
| `knownBug('BUG-xx')` | `helpers/robust.js` | Expect a failure while that bug is Open or In Progress. It turns into a normal check once the bug is Fixed |
| `toConfirm('why')` | `helpers/robust.js` | For behaviour that looks wrong but is not a Bug Log bug yet. Shows as "To Confirm" until the portal changes, then as "Fixed? Re-test" |
| `as(browser, 'vendor11')`, `api(page, '/path')`, `currentTier(page, a)` | `helpers/accounts.js` | Open a read-only browser signed in as any account in `data/accounts.json`; read the portal API with that session; read the account's tier |
| `open(page, path)`, `heading(page, text)` | `helpers/portal.js` | Go to a page and wait; find a heading loosely |
| `EO_PAGES`, `VENDOR_PAGES` | `helpers/portal.js` | Sidebar link, address and heading of each page |
| `wizard`, `rsvp`, `tickTerms`, `pastRfqs` | `helpers/portal.js` | Walk the event wizard and RSVP editor, tick T&C, find the Past RFQs section |
| `test.use({ allowWrites: ['contacts'] })` | `helpers/fixtures.js` | Let one test make a named kind of change (see Safety) |
| `payWithTestCard(page, 'success')` | `helpers/stripe.js` | Pay on Stripe checkout with a test card (payment tests only) |
| `emailSent('template_key', since)` | `helpers/email-log.js` | Check the admin email log for an email sent after a step |

## Fixing a test after a staging release

Most red mornings come from a release that renamed or moved something. The error starts with **[Element not found: check for a wording or layout change first]**.

1. Download the HTML report from the **Artifacts** of the run and open the failing test. Look at the screenshot and the page snapshot.
2. Decide what changed:
   - **A word changed** (for example "RFQs" became "Leads"): add the pair to `RENAMES` in `helpers/robust.js`. Every test that uses `ui()` then accepts both.
   - **A page moved or split** (for example "Credits and points" became Credits and Points on 16 Dec 2026): update `EO_PAGES` or `VENDOR_PAGES` in `helpers/portal.js`. Give a new page the next free `hlt` number and leave the existing numbers alone.
   - **The test looked in the wrong place** (for example a check meant for expired RFQs also saw current ones): scope the locator to the right section.
3. Run that test on its own (`npx playwright test -g "VD-TC-18"`), then push to a branch and run the workflow on that branch before merging.

To see a failure step by step: `npx playwright show-trace path/to/trace.zip` (the trace is in the HTML report).

To find a selector on a live page: `npx playwright codegen https://portal.staging.hatchevent.com`.

## Safety: what a test may change

The write guard blocks every call that changes data unless the test asks for a scope:

| Scope | Allows | Used by |
|---|---|---|
| `contacts` | Create and delete address book contacts | WR-TC-01 |
| `eventTitle`, `draft` | Rename the UAT-AUTO draft; save a draft (status draft only) | WR-TC-02 |
| `rsvpDesign` | Save an RSVP design (no sending) | WR-TC-03, 04, only with `WRITE_FLOWS=rsvp` |
| `payments` | Purchase calls and Stripe checkout | `tests/05-payments.spec.js` only |

RFQs, quotations, campaigns, invitations and sends stay blocked in every scope. Anything a test creates must be named **UAT-AUTO** and cleaned up, or reused, as in WR-TC-02.

## The rules `npm run lint` enforces

| Rule | Instead of | Write |
|---|---|---|
| Loose wording | `getByRole('button', { name: 'Save' })` | `getByRole('button', { name: ui('Save', true) })` |
| Expected failures only for open bugs | `test.fail()` | `knownBug('BUG-41')` |
| Only real Bug Log bugs | `meta('Full', 'NEW-03')` | `meta('Full', 'BUG-41')`, after the bug is in the Bug Log and in `helpers/bug-status.json` |
| One test per ID | two tests named EO-TC-19 | move or rename one |

When a bug changes status in the Bug Log, change it in `helpers/bug-status.json` too.

## Checklist before you push

- `npm run lint` passes.
- `npx playwright test --list` shows the new test once.
- The new test passes on staging at least once (run it on a branch).
- If it needs data that can run out, it starts with `needs(...)`.
- It changes nothing outside UAT-AUTO data, or it is in `05-payments.spec.js`.
