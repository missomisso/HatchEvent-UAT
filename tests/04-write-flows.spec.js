// tests/04-write-flows.spec.js — flows that create/change data, ALWAYS named "UAT-AUTO" and cleaned up (WR-TC-xx)
//
// Safety: each block declares exactly which writes it may make (allowWrites). Everything
// else — payments, RFQs, quotations, invitations, campaigns — is blocked by the write-guard.
//
// WR-TC-01/02 run every night (self-cleaning, no side effects for real users).
// WR-TC-03/04 re-save the RSVP design of the first ongoing event; they only run when
// WRITE_FLOWS=rsvp (or all) so a nightly run never overwrites a design someone is testing by hand.
const { ui, needs, knownBug } = require('../helpers/robust');
const { test, expect, meta } = require('../helpers/fixtures');
const { open, heading, expectToast, eventSection, wizard, rsvp, bodyText, EO_STATE } = require('../helpers/portal');

const DRAFT = 'UAT-AUTO Wizard Draft';
const STUCK = /^UAT-AUTO Wizard Draft \(renamed [^)]*\)$/i;   // left behind by a run that stopped half-way

/** Event enquiries, Draft filter, page fully loaded (clicks before the page is ready are ignored). */
async function loadDrafts(page) {
  await open(page, '/eo/enquiries');
  await page.getByLabel(ui('Filter section')).selectOption('draft');
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await expect(heading(page, 'Draft Events')).toBeVisible();
}

/** Rename a draft through "Edit event name"; retries the click if the dialog does not open. */
async function renameDraft(page, from, to, { expectValue } = {}) {
  const box = page.getByRole('textbox', { name: /event name/i });
  for (let i = 0; i < 3; i++) {
    await eventSection(page, from).getByRole('button', { name: ui('Edit event name') }).click();
    if (await box.waitFor({ timeout: 5_000 }).then(() => true, () => false)) break;
    await page.waitForTimeout(1_000);
  }
  if (expectValue) await expect(box).toHaveValue(expectValue);
  await box.fill(to);
  await page.getByRole('button', { name: ui('Save', true) }).click();
  await expectToast(page, 'Event name updated successfully.');
  await expect(heading(page, to)).toBeVisible();
}
const RSVP_ON = /^(rsvp|all)$/i.test(process.env.WRITE_FLOWS || '');

test.describe('WR · Address-book contact lifecycle', () => {
  test.use({ storageState: EO_STATE, allowWrites: ['contacts'] });

  async function cleanup(page) {
    await open(page, '/eo/address-book');
    for (let i = 0; i < 5; i++) {
      const row = page.getByRole('row').filter({ hasText: /uat-auto\+/ }).first();
      if (!(await row.count())) break;
      await row.getByRole('button', { name: ui('Open actions') }).click();
      await page.getByRole('button', { name: ui('Delete') }).click();
      await page.getByRole('button', { name: ui('Delete', true) }).last().click();
      await expectToast(page, /deleted/i);
    }
  }

  test('WR-TC-01 · Create → find → edit → delete a UAT-AUTO contact', meta('Full'), async ({ page }) => {
    await cleanup(page);
    const email = `uat-auto+${Date.now()}@example.com`;
    const total = () => page.getByText(/Total contacts: \d+/).innerText();
    const before = await total();

    await test.step('Create', async () => {
      await page.getByRole('button', { name: ui('Create Contact') }).click();
      await page.getByPlaceholder(ui('First name')).fill('UAT-AUTO');
      await page.getByPlaceholder(ui('Last name')).fill('Contact');
      await page.getByPlaceholder(ui('email@example.com')).fill(email);
      await page.getByPlaceholder(ui('eg. 88888888')).fill('88880000');
      await page.getByRole('button', { name: ui('Create', true) }).click();
      await expectToast(page, 'Contact created successfully.');
      await expect(page.getByRole('row').filter({ hasText: email })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: email })).toContainText('+6588880000');
    });
    await test.step('Search finds it', async () => {
      await page.getByPlaceholder(ui('Name, email, phone, event')).fill(email);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('row').filter({ hasText: email })).toBeVisible();
    });
    await test.step('Edit group tag', async () => {
      const row = page.getByRole('row').filter({ hasText: email });
      await row.getByRole('button', { name: ui('Open actions') }).click();
      await page.getByRole('button', { name: ui('Edit contact') }).click();
      await page.getByPlaceholder(ui('VIP / Family')).fill('UAT');
      await page.getByRole('button', { name: /^(save|update)/i }).last().click();
      await expect(page.getByRole('row').filter({ hasText: email })).toContainText('UAT');
    });
    await test.step('Delete', async () => {
      const row = page.getByRole('row').filter({ hasText: email });
      await row.getByRole('button', { name: ui('Open actions') }).click();
      await page.getByRole('button', { name: ui('Delete') }).click();
      await page.getByRole('button', { name: ui('Delete', true) }).last().click();
      await expectToast(page, 'Contact permanently deleted successfully.');
      await open(page, '/eo/address-book');
      await expect(page.getByRole('row').filter({ hasText: email })).toHaveCount(0);
      expect(await total()).toBe(before);
    });
  });
});

test.describe('WR · The single reusable UAT-AUTO draft', () => {
  test.use({ storageState: EO_STATE, allowWrites: ['eventTitle', 'draft'] });

  test('WR-TC-02 · Draft exists (Save for later, created once) and can be renamed and renamed back', meta('Full', null, 'Creates a draft only if none exists — drafts cannot be deleted (finding)'), async ({ page }) => {
    await loadDrafts(page);
    if (!(await page.getByRole('heading', { name: ui(DRAFT, true) }).count())) {
      // Self-heal: an earlier run that stopped half-way leaves the draft named "... (renamed <date>)".
      // Restore that one instead of creating another draft (drafts cannot be deleted).
      const stuck = page.getByRole('heading', { name: STUCK });
      if (await stuck.count()) {
        await test.step('Restore a draft an earlier run left renamed', async () => {
          await renameDraft(page, (await stuck.first().innerText()).trim(), DRAFT);
        });
      } else {
        await test.step('Create via Wizard → Save for later', async () => {
          await wizard.walkToFinal(page);
          await wizard.saveForLater(page).click();
          await expectToast(page, 'Draft saved successfully.');
          await loadDrafts(page);
          await renameDraft(page, (await page.locator('h3').nth(2).innerText()).trim(), DRAFT);
        });
      }
    }
    const renamed = `${DRAFT} (renamed ${new Date().toISOString().slice(0, 10)})`;
    try {
      await test.step('Rename', async () => {
        await renameDraft(page, DRAFT, renamed, { expectValue: DRAFT });
      });
      await test.step('Name change is reflected after reload', async () => {
        await loadDrafts(page);
        await expect(heading(page, renamed)).toBeVisible();
      });
    } finally {
      // Always put the name back, even when a step above failed, so the next run finds the draft.
      await test.step('Rename back', async () => {
        await loadDrafts(page);
        if (await page.getByRole('heading', { name: ui(renamed, true) }).count()) await renameDraft(page, renamed, DRAFT);
        await expect(heading(page, DRAFT)).toBeVisible();
      });
    }
  });

  test('WR-TC-02b · Rename cancelled with Cancel keeps the old name', meta('Full'), async ({ page }) => {
    await open(page, '/eo/enquiries');
    await page.getByLabel(ui('Filter section')).selectOption('draft');
    test.skip(!(await page.getByRole('heading', { name: ui(DRAFT, true) }).count()), 'No UAT-AUTO draft');
    await eventSection(page, DRAFT).getByRole('button', { name: ui('Edit event name') }).click();
    await page.getByRole('textbox', { name: /event name/i }).fill('SHOULD NOT SAVE');
    await page.getByRole('button', { name: ui('Cancel') }).click();
    await expect(heading(page, DRAFT)).toBeVisible();
    await expect(page.getByRole('heading', { name: ui('SHOULD NOT SAVE') })).toHaveCount(0);
  });
});

test.describe('WR · RSVP design save (opt-in)', () => {
  test.use({ storageState: EO_STATE, allowWrites: ['rsvpDesign'] });
  test.skip(!RSVP_ON, 'Set WRITE_FLOWS=rsvp to run (re-saves the RSVP design of the first ongoing event)');

  async function toInviteStage(page) {
    await rsvp.toLocation(page);
    if (!(await page.locator('textarea[name=eventAddress]').inputValue())) await page.locator('textarea[name=eventAddress]').fill('UAT-AUTO Test Venue');
    await rsvp.next(page, 'additional-guests');
    await rsvp.next(page, 'event-url');
    await rsvp.next(page, 'invite-background');
    await page.getByRole('button', { name: ui('Birthday Party RSVP') }).click();
    await rsvp.next(page, 'rsvp/review');
    await page.getByRole('button', { name: ui('Preview RSVP') }).click();
    await rsvp.step(page, 'rsvp/preview');
  }

  test('WR-TC-03 · RSVP design saves and moves to the Invite (add contacts) stage', meta('Full'), async ({ page }) => {
    await toInviteStage(page);
    await expect(page.getByRole('button', { name: ui('RSVP Now') })).toBeVisible();
    await page.getByRole('button', { name: ui('Save and continue') }).click();
    await rsvp.step(page, 'rsvp/upload-contacts');
    for (const h of ['Add a single contact', 'Import contacts', 'Add via the app']) await expect(heading(page, h)).toBeVisible();
    await expect(page.getByRole('heading', { name: ui('Legal Disclaimer') })).toBeVisible();
  });

  test('WR-TC-04 · Invite stage wording matches the sidebar ("Event guest list") (BUG-55)', meta('Full', 'BUG-55'), async ({ page }) => {
    await toInviteStage(page);
    await page.getByRole('button', { name: ui('Save and continue') }).click();
    await rsvp.step(page, 'rsvp/upload-contacts');
    knownBug('BUG-55'); // reopened 21 Dec 2026: the button reads "Go to my Guest List" again
    await expect(page.getByRole('button', { name: /Event guest list/i })).toBeVisible({ timeout: 5_000 });
  });
});
