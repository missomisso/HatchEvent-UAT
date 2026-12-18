# HatchEvent UAT: Playwright suite

Live dashboard: https://missomisso.github.io/HatchEvent-UAT/

Automated user acceptance tests for **portal.staging.hatchevent.com**. GitHub Actions runs them on a schedule. Every run feeds the UAT Tracker on SharePoint through `data/latest-results.csv`.

| Guide | Read it when |
|---|---|
| This page | You want to know what runs, how to read the results and what to do each morning |
| [WRITING-TESTS.md](WRITING-TESTS.md) | You add or change a test |
| [PAYMENTS.md](PAYMENTS.md) | You run or change the Stripe test payments |
| [SETUP-GITHUB.md](SETUP-GITHUB.md) | You set up secrets, change the schedule or fix a broken run |

## When it runs

| When | What |
|---|---|
| Monday to Friday, 03:00 Singapore time | Every suite, no payments |
| Monday, 03:00 | Every suite **plus** the Stripe test payments |
| Any time | **Actions** > **HatchEvent UAT** > **Run workflow**: pick a suite, and switch payments or the RSVP design write on |

A run takes about 45 minutes. Runs on main commit their results to `data/`. Runs on another branch keep their results in the run artifacts only, so you can try a change without touching the tracker.

## What is tested

| File | Test IDs | What it covers |
|---|---|---|
| `tests/eo-journey.spec.js` | EO-TC-01 to 31 | Event Organiser journey (same IDs as the tracker) |
| `tests/vendor-registration.spec.js` | VD-TC-01 to 26 | Vendor journey |
| `tests/rfq-process.spec.js` | RFQ-TC-01 to 18 | RFQ (lead) process, both sides |
| `tests/event-service.spec.js` | SVC-TC-01 to 16 | HatchEvent Services and RSVP |
| `tests/00-access-control.spec.js`, `zz-logout.spec.js` | AC-TC-01 to 20 | Logged-out redirects, role separation, 404, logout |
| `tests/01-validation.spec.js` | NEG-TC-01 to 20 | Error messages and blocked submissions |
| `tests/03-page-health.spec.js` | HLT-TC-xx | Every page: load time, heading, server errors, script errors, broken images, placeholder text |
| `tests/04-write-flows.spec.js` | WR-TC-xx | Flows that change data, on **UAT-AUTO** test data only |
| `tests/05-payments.spec.js` | PAY-TC-xx, EO-TC-19, RFQ-TC-13, RFQ-TC-14 | Real purchases with Stripe **test** cards (Mondays and on demand). See [PAYMENTS.md](PAYMENTS.md) |
| `tests/06-multi-account.spec.js` | MA-TC-01 to 17 | Tests that need several accounts: every test account signs in and has its tier, one account cannot see another's data, team owner / manager / member rights, Bronze vs Silver vs Gold. Read-only. Accounts: `data/accounts.json` |

Every test carries a **depth** label:

- **Full**: automated from start to finish.
- **Partial**: automated up to a safety gate, such as *Request for quotation now*, *Start Campaign* or *Send invite*.
- **Manual**: needs a person (email OTP, Google sign-in, uploads, the mobile apps). The tracker shows these as *Manual*, never as a pass.

## Reading the results

| Result | Meaning |
|---|---|
| Pass | Worked |
| Fail | Did not work. Look at it the same day (see below) |
| Known Bug | An Open or In Progress Bug Log bug is still there, as expected |
| To Confirm | Looks wrong but is not in the Bug Log yet. The test checks what should happen; confirm with iFoundries, then log a bug or change the test |
| Fixed? Re-test | A test that expected a bug has passed. Re-test by hand and close the bug |
| Manual | A person needs to do this one |
| Pass (flaky) | Passed only on the retry |
| Skipped | Not run. A note starting **Test data:** means staging had no data for the check. That is not a bug: refresh the test data |

Where to look:

- **Run summary** on the run page in GitHub: counts, the tests that need attention, and a table of anything red for two runs or more.
- **`data/triage.csv`**: every failing test, the date its red streak started, how many runs in a row, and the likely cause.
- **Artifacts** on the run page: the HTML report (screenshots, video and trace of each failure), `HatchEvent_Playwright_Runs.xlsx` and `HatchEvent_UAT_Test_Catalogue.xlsx`.

## Every morning: triage in three steps

1. Open the latest run summary. If many tests say **Not logged in**, fix the test account first and re-run. Nothing else is worth reading until login works.
2. For each failing test, open its screenshot in the HTML report and sort it into one of four groups:
   - **Product bug**: the portal is wrong. Log it in the Bug Log with the screenshot and steps.
   - **Test needs update**: wording, layout or a page moved. Fix the test (see [WRITING-TESTS.md](WRITING-TESTS.md)).
   - **Test data**: staging is missing something the test needs. Refresh the data.
   - **Not a bug**: intended behaviour. Note it and adjust the test.
3. Nothing stays red for more than two runs without one of those decisions. `data/triage.csv` shows the streaks.

## Run it on your computer

```bash
npm install && npx playwright install chromium
cp .env.example .env          # fill in the staging test accounts
npm test                      # everything except payments (about 45 min)
npm run test:eo               # one suite: also test:vendor, test:rfq, test:svc, test:access,
                              # test:validation, test:health, test:writes, test:payments
npm run lint                  # check the test rules (also runs before every GitHub run)
npm run test:report           # open the HTML report
npm run catalogue             # build the Excel catalogue from the last run
```

## Safety

- **Write guard** (`helpers/fixtures.js`): every test blocks every call that changes data, except login, read-only searches, and the scopes a test asks for by name. RFQs, quotations, campaigns, invitations and sends are always blocked.
- **Payments** (`helpers/stripe.js`): only `tests/05-payments.spec.js` may reach Stripe. It stops before typing anything unless the portal is staging and the Stripe session is in **test** mode (`cs_test_`).
- **Test data the suite creates**, always named **UAT-AUTO**:
  - one contact, created and deleted in the same test;
  - one wizard draft, created once and reused (drafts cannot be deleted);
  - the RSVP design, re-saved only when `WRITE_FLOWS=rsvp`;
  - test invoices from the payment runs.

## When the portal changes

- Routes, headings and step helpers live in `helpers/portal.js`. A renamed page is usually a one-line change there.
- Renamed buttons or headings go in `RENAMES` in `helpers/robust.js`, so the old and new wording both match. The vendor "RFQ" to "Lead" rename is already there.
- Each page-health test has a fixed number (`hlt`) in `helpers/portal.js`, so tracker history stays with the same page when the menu changes.

## Rules that keep non-bugs out of the results

`npm run lint` checks these before every run and stops the run if one is broken. Details and examples are in [WRITING-TESTS.md](WRITING-TESTS.md).

1. Match wording loosely: every selector uses `ui('Button text')`, never a plain string.
2. Missing data is not a bug: start with `needs(locator, 'what is missing')`.
3. Link only real Bug Log bugs (`BUG-xx`), as listed in `helpers/bug-status.json`.
4. Expect failures only for open bugs: `knownBug('BUG-xx')`, never `test.fail()`.
5. Keep `helpers/bug-status.json` in step with the Bug Log.
6. Triage before logging: a failed test is a product bug only after a person has looked at it.
