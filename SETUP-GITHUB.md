# GitHub setup: HatchEvent UAT

**Repository:** https://github.com/missomisso/HatchEvent-UAT (owner: Laurent Misso, `missomisso`)
**Runner:** GitHub-hosted Ubuntu with Node 20, Python 3.11 and Chromium
**Schedule:** Monday to Friday at 03:00 Singapore time. The Monday run also makes Stripe test payments.

The suite is already set up. Use this page to change secrets, run it by hand, change the schedule or fix a broken run.

## Secrets

Settings > Secrets and variables > Actions: https://github.com/missomisso/HatchEvent-UAT/settings/secrets/actions

| Secret | Value | Needed |
|---|---|---|
| `BASE_URL` | `https://portal.staging.hatchevent.com` | Yes |
| `EO_EMAIL`, `EO_PASSWORD` | Staging Event Organiser test account | Yes |
| `VENDOR_EMAIL`, `VENDOR_PASSWORD` | Staging vendor test account | Yes |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Staging admin account | Optional: lets the payment tests check the email log (see [PAYMENTS.md](PAYMENTS.md)) |
| `TEST_PASSWORD_HATCHEVENT` | Password of the @hatchevent.com test accounts (user1, user2, vendor11 to vendor15) | For the multi-account tests. Without it those accounts are skipped |
| `TEST_PASSWORD` | Password of the @example.com test accounts | Optional: when not set, `EO_PASSWORD` is used (same password today) |

GitHub never shows a saved secret again; you can only overwrite it. Secrets never appear in the logs.

## Run it by hand

1. Go to **Actions** > **HatchEvent UAT** (left side).
2. Click **Run workflow** and choose:
   - **Branch**: `main` feeds the tracker. Any other branch is a trial run: its results stay in the artifacts and are never committed.
   - **Which tests to run**: `all`, one suite (`accounts` = the multi-account tests), or `payments`.
   - **Stripe TEST payments**: `off`, `on`, or `all` (all also buys an RSVP package, which uses up one event).
   - **RSVP design write**: `off` or `rsvp`.
3. Click the green **Run workflow** button. A full run takes about 45 minutes.

On the run page you get:

- the **summary** (counts, tests that need attention, anything red for two runs or more);
- the **artifacts**: HTML report with screenshots, video and trace of each failure, `HatchEvent_Playwright_Runs.xlsx` and `HatchEvent_UAT_Test_Catalogue.xlsx`.

## Email when a run fails

https://github.com/settings/notifications > **Actions** > tick **Email** and choose **Only failed workflows**.

## Change the schedule

In `.github/workflows/uat.yml`:

```yaml
- cron: '0 19 * * 0-4'   # UTC. Sunday to Thursday 19:00 UTC = Monday to Friday 03:00 Singapore
```

GitHub cron is always UTC, and Singapore is UTC+8. The fields are minute, hour, day of month, month, day of week. Examples:

- Every day at 03:00 Singapore: `0 19 * * *`
- Mondays only at 09:00 Singapore: `0 1 * * 1`

The day that pays is set in the step **Decide whether this run makes Stripe TEST payments** (`date +%u` = 1 means Monday).

To stop the schedule, remove the `schedule:` block. **Run workflow** still works.

## Troubleshooting

| What you see | What to do |
|---|---|
| Many tests fail with **Not logged in** | A test account password changed or the account is locked. Update the secret, then re-run |
| Several tests fail with **Element not found** at once | A staging release changed wording or layout. See "Fixing a test after a staging release" in [WRITING-TESTS.md](WRITING-TESTS.md) |
| **STOPPED: not in Stripe TEST mode** | Staging checkout is on live keys. Stop and tell iFoundries. Do not re-run payments |
| The schedule stopped running | GitHub pauses schedules on repositories with no activity for 60 days. Push any commit |
| Timeouts everywhere | Staging is slow or down. Re-run later |

## What it does not do

- It does not test the mobile apps. Playwright drives web browsers only, so the app sheets stay manual.
- It does not write into the SharePoint tracker. The tracker reads `data/latest-results.csv` from this repository instead.
- It does not keep screenshots of passing tests, only of failures.
