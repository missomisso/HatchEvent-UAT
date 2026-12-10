# HatchEvent UAT — Playwright suite (v2)

Live dashboard: https://missomisso.github.io/HatchEvent-UAT/

Automated UAT for **portal.staging.hatchevent.com**, rebuilt on 26 Nov 2026 against the post-25-Nov UI.
Runs every weekday at 03:00 SGT on GitHub Actions. Each run produces a results workbook (ready to append to the UAT Tracker), an Excel test catalogue and an HTML report.

## What is tested

| File | IDs | What it covers |
|---|---|---|
| `tests/eo-journey.spec.js` | EO-TC-01…31 | Event Organiser journey (same IDs as the tracker) |
| `tests/vendor-registration.spec.js` | VD-TC-01…26 | Vendor journey |
| `tests/rfq-process.spec.js` | RFQ-TC-01…18 | RFQ process, both sides |
| `tests/event-service.spec.js` | SVC-TC-01…16 | Services & RSVP |
| `tests/00-access-control.spec.js` + `zz-logout.spec.js` | AC-TC-01…20 | Logged-out redirects, role separation, 404, logout |
| `tests/01-validation.spec.js` | NEG-TC-01…20 | Error messages and blocked submissions |
| `tests/03-page-health.spec.js` | HLT-TC-xx | Every page: load time, heading, API 5xx, JS errors, broken images, placeholder text |
| `tests/04-write-flows.spec.js` | WR-TC-xx | Data-changing flows on **UAT-AUTO** data only |

Every test is labelled with a **depth**:

- **Full**: automated end to end.
- **Partial**: automated up to a safety gate (Stripe checkout, *Request for quotation now*, *Start Campaign*, *Send invite*).
- **Manual**: needs a person (OTP email, Google OAuth, real payment, mobile app). These show as *Manual* in the tracker. They are not reported as passes.

## Safety

`helpers/fixtures.js` adds a **write-guard** to every test. It blocks every non-GET API call except:

- login and logout, plus the read-only vendor search
- the scopes a write test asks for: `contacts`, `eventTitle`, `draft` (status=draft only) and `rsvpDesign`

Stripe checkout pages are always blocked, and so is anything that looks like payment, an RFQ, a quotation, a campaign, an invite or a send.
Each test lists the calls it blocked under the `write-guard-blocked` annotation in the HTML report.

Data the tests create:

- **Contact**: `UAT-AUTO Contact <uat-auto+…@example.com>`. It is created, edited and then deleted in the same test. Anything left over is removed the next night.
- **Draft event**: one `UAT-AUTO Wizard Draft`, created once and then reused. Drafts can't be deleted in the portal, so the suite never creates a second one.
- **RSVP design**: only re-saved when `WRITE_FLOWS=rsvp` (opt-in), so nightly runs never overwrite a design someone is testing by hand.

## Reading results

`update_tracker.py` writes **HatchEvent_Playwright_Runs.xlsx**, which holds one row per test per run in an Excel Table named `PlaywrightRuns`. Your Power Automate flow (or a copy-paste) appends those rows to the live tracker.
The script no longer re-saves the tracker itself, because openpyxl drops the tracker's cross-sheet dropdowns and some conditional formatting. If you really need to write into a tracker, use `--into-tracker` on a copy. The Result column means:

| Result | Meaning |
|---|---|
| Pass | As usual |
| Fail | Something did not work. If the error starts with **[Element not found: check for a wording or layout change first]**, look at the screen before logging a bug: it is usually a staging release that renamed or moved something |
| Known Bug | An **open** Bug Log bug is still there (expected failure). Only bugs that are Open or In Progress in the Bug Log can show this |
| **Fixed? Re-test** | A test that expected a bug has passed. The bug looks fixed, so re-test it by hand and close it |
| Manual | A person needs to do this one |
| Pass (flaky) | Passed only on the retry |
| Skipped | Not run. A note starting **Test data:** means staging had no data for the check (for example no invoice or no expired RFQ). That is not a bug: refresh the test data |

`scripts/build_catalogue.py` builds **HatchEvent_UAT_Test_Catalogue.xlsx**, which has four sheets: Read Me, Summary, Test Catalogue (steps, depth, bugs and latest result) and Bug Coverage.

## Run it

```bash
npm install && npx playwright install chromium
cp .env.example .env        # fill in the staging test accounts
npm test                    # everything (~45 min)
npm run test:eo             # one suite; also test:vendor, test:rfq, test:svc, test:access, test:validation, test:health, test:writes
npm run lint                # check the tests follow the rules below (also runs before every GitHub run)
npm run test:report         # open the HTML report
npm run catalogue           # build the Excel catalogue from the last run
```

On GitHub, go to **Actions**, open **HatchEvent UAT** and click **Run workflow**. Pick a suite, and choose whether to include the RSVP design write.
Repository secrets: `BASE_URL`, `EO_EMAIL`, `EO_PASSWORD`, `VENDOR_EMAIL`, `VENDOR_PASSWORD`.

## When the portal changes

Page knowledge lives in `helpers/portal.js`: routes, headings, the Wizard and RSVP step helpers. A UI rename usually needs a one-line change there.
Known renames go in `RENAMES` in `helpers/robust.js`, so old and new wording both match.

## Rules that keep non-bugs out of the results

`npm run lint` (`scripts/lint_tests.js`) checks these before every run and stops the run if one is broken.

1. **Match wording loosely.** Every selector uses `ui('Button text')` instead of a plain string. It ignores case, spacing, icons, filler words such as "new" or "your", "&" vs "and", British vs American spelling, and the renames listed in `helpers/robust.js`.
2. **Missing data is not a bug.** A check that needs staging data (an invoice, an RFQ, an ongoing event) starts with `needs(locator, 'what is missing')`. When the data is not there, the test is skipped with "Test data: ...", not failed.
3. **Only Bug Log bugs.** Link a test to a bug only with a `BUG-xx` ID from the Bug Log. `helpers/bug-status.json` holds each bug's status. Links to Confirmed Intended bugs, NEW-xx or Q-xx are refused.
4. **Expected failures only for open bugs.** Use `knownBug('BUG-xx')`, never `test.fail()`. It expects a failure only while the bug is Open or In Progress; once the Bug Log says Fixed, the test becomes a normal check on its own.
5. **Keep `helpers/bug-status.json` in step with the Bug Log.** When a bug's status changes in the tracker, change it here too.
6. **Triage before logging.** A failed test is a product bug only after a person has looked at it. Sort each failure into Product bug, Test needs update, Test data or Not a bug. Only product bugs go to the Bug Log.
