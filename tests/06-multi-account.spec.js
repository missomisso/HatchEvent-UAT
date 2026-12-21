// tests/06-multi-account.spec.js — tests that need more than one account (MA-TC-xx).
//
// Uses the staging test accounts in data/accounts.json (organisers, vendors, team accounts, all three
// tiers). Every test here is READ-ONLY: extra browsers opened with as() block every portal change.
//
//  MA-TC-01..03  Account health: every account signs in, has the tier we expect, inactive is refused
//  MA-TC-04..07  Data isolation between accounts
//  MA-TC-08..13  Team accounts (owner, manager, member)
//  MA-TC-14..17  Differences between Bronze, Silver and Gold
//
// toConfirm('...') marks behaviour that looks wrong but is not yet in the Bug Log. The test checks
// what SHOULD happen and shows as "To Confirm" until iFoundries confirms (then log a bug or remove it).
const { test, expect, meta } = require('../helpers/fixtures');
const { ui, needs, toConfirm } = require('../helpers/robust');
const { NO_STATE } = require('../helpers/portal');
const { ACCOUNTS, account, passwordFor, statePath, status, as, api, currentTier, BASE } = require('../helpers/accounts');

const SOON_DAYS = 30;
const text = async page => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
async function go(page, path) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  if (/\/auth\/login/.test(page.url())) throw new Error('Not logged in: the saved test account session failed (setup problem, not a product bug)');
}
async function done(...pages) { for (const p of pages) await p.context().close(); }
/** First main vendor account with one of these tiers that signed in this run (tiers in order of preference). */
function firstSignedIn(tiers) {
  const st = status();
  for (const tier of tiers) {
    const a = ACCOUNTS.find(x => x.role === 'vendor' && x.kind === 'main' && x.tier === tier && st[x.key] && st[x.key].ok);
    if (a) return a.key;
  }
  return null;
}

// ── Account health ──────────────────────────────────────────────────────────
test.describe('MA · Account health', () => {
  test('MA-TC-01 · Every staging test account still signs in', meta('Full', null, 'Accounts and expected tiers: data/accounts.json'), async () => {
    const st = status();
    const wanted = ACCOUNTS.filter(a => a.expect_login !== false);
    const noPassword = wanted.filter(a => !passwordFor(a));
    if (noPassword.length) test.info().annotations.push({ type: 'note', description: `Not checked, no password secret set: ${noPassword.map(a => a.email).join(', ')}` });
    const failed = wanted.filter(a => passwordFor(a) && !(st[a.key] && st[a.key].ok)).map(a => `${a.email} (${a.role}): ${st[a.key] ? st[a.key].message : 'not tried'}`);
    expect(failed, 'These test accounts could not sign in').toEqual([]);
    test.skip(noPassword.length === wanted.length, 'Test data: no test account secrets set');
  });

  test('MA-TC-02 · Every account has the tier listed for it (Bronze, Silver, Gold or none)', meta('Full', null, 'An organiser or vendor tier that changed or expired shows here first'), async ({ playwright }) => {
    const st = status();
    const rows = [], wrong = [], soon = [];
    for (const a of ACCOUNTS.filter(x => st[x.key] && st[x.key].ok)) {
      const rc = await playwright.request.newContext({ baseURL: BASE, storageState: statePath(a.key) });
      // currentTier() reads through page.request; a request context has the same get()
      const t = await currentTier({ request: rc }, a);
      await rc.dispose();
      rows.push(`${a.email}=${t.tier || 'none'}`);
      if ((t.tier || null) !== (a.tier || null)) wrong.push(`${a.email} (${a.role}): expected ${a.tier || 'no tier'}, portal shows ${t.tier || 'no tier'}`);
      if (t.validTo && (new Date(t.validTo) - Date.now()) / 864e5 < SOON_DAYS) soon.push(`${a.email} ${t.tier} ends ${String(t.validTo).slice(0, 10)}`);
    }
    test.skip(!rows.length, 'Test data: no test accounts signed in');
    if (soon.length) test.info().annotations.push({ type: 'note', description: `Tier ends within ${SOON_DAYS} days: ${soon.join('; ')}` });
    expect(wrong, 'Tier differs from data/accounts.json').toEqual([]);
  });

  test.describe('logged out', () => {
    test.use({ storageState: NO_STATE });
    test('MA-TC-03 · Inactive organiser account is refused at login with a clear message', meta('Full'), async ({ page }) => {
      const a = account('eo-inactive');
      const pw = passwordFor(a);
      test.skip(!pw, 'Test data: no secret set for example.com accounts');
      await page.goto('/auth/login');
      await page.getByRole('textbox', { name: ui('Email') }).fill(a.email);
      await page.getByRole('textbox', { name: ui('Password') }).fill(pw);
      await page.getByRole('button', { name: ui('Login', true) }).click();
      await expect(page.getByText(ui('Your account is inactive')).first()).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page).toHaveURL(/\/auth\/login/);
    });
  });
});

// ── Data isolation ──────────────────────────────────────────────────────────
test.describe('MA · Data isolation', () => {
  test('MA-TC-04 · An organiser cannot see or open another organiser\'s event', meta('Full'), async ({ browser }) => {
    const owner = await as(browser, 'eo1');
    const other = await as(browser, 'eo-gold');
    const { body } = await api(owner.page, '/events');
    const d = (body && body.data) || {};
    const ev = [...(d.upcoming || []), ...(d.past || [])][0];
    test.skip(!ev, 'Test data: eo1 has no events');
    expect((await api(owner.page, `/events/${ev.id}`)).status, 'the owner can read the event').toBe(200);
    expect([403, 404], `eo@example.com reading eo1's event ${ev.enquiry_no}`).toContain((await api(other.page, `/events/${ev.id}`)).status);
    await go(other.page, '/eo/enquiries');
    expect(await text(other.page)).not.toContain(ev.enquiry_no);
    await go(other.page, `/events/${ev.id}`);
    expect(await text(other.page)).not.toContain(ev.title);
    await done(owner.page, other.page);
  });

  test('MA-TC-05 · A vendor cannot open another vendor\'s invoice', meta('Full'), async ({ browser }) => {
    const owner = await as(browser, 'vendor1');
    const other = await as(browser, 'vendor2');
    const { body } = await api(owner.page, '/invoices');
    const inv = (((body || {}).data || {}).items || [])[0];
    test.skip(!inv, 'Test data: vendor1 has no invoices');
    expect((await api(owner.page, `/invoices/${inv.id}/signed-url`)).status, 'the owner can open the invoice').toBe(200);
    expect([403, 404], `vendor2 opening vendor1's invoice ${inv.reference_no}`).toContain((await api(other.page, `/invoices/${inv.id}/signed-url`)).status);
    await done(owner.page, other.page);
  });

  test('MA-TC-06 · Another vendor or a logged-out visitor cannot read a vendor\'s draft listing', meta('Full'), async ({ browser, playwright }) => {
    const owner = await as(browser, 'vendor2');
    const other = await as(browser, 'vendor1');
    const { body } = await api(owner.page, '/vendor-listings?per_page=50');
    const draft = (((body || {}).data) || []).find(l => l.status === 'draft');
    test.skip(!draft, 'Test data: vendor2 has no draft listing');
    toConfirm('a draft (unpublished) listing can be read by another vendor and, through /vendor-listings-get, without logging in');
    const anon = await playwright.request.newContext({ baseURL: BASE });
    const anonStatus = (await anon.get(`/api/proxy/vendor-listings-get/${draft.id}`, { headers: { Accept: 'application/json' } })).status();
    await anon.dispose();
    const otherStatus = (await api(other.page, `/vendor-listings/${draft.id}`)).status;
    await done(owner.page, other.page);
    expect.soft([403, 404], `vendor1 reading vendor2's draft "${draft.title}"`).toContain(otherStatus);
    expect([401, 403, 404], `logged-out visitor reading vendor2's draft "${draft.title}"`).toContain(anonStatus);
  });

  test('MA-TC-07 · Quotation files on an organiser\'s enquiries cannot be opened without logging in', meta('Full'), async ({ browser, playwright }) => {
    const owner = await as(browser, 'eo1');
    await go(owner.page, '/eo/enquiries');
    const files = await owner.page.$$eval('a[href*="/storage/"]', as => as.map(a => a.href).filter(h => /\.pdf(\?|$)/i.test(h)));
    await done(owner.page);
    test.skip(!files.length, 'Test data: no quotation files on eo1 enquiries');
    toConfirm('quotation files are stored at public addresses that open without logging in');
    const anon = await playwright.request.newContext();
    const r = await anon.get(files[0]);
    const s = r.status(); const type = r.headers()['content-type'] || '';
    await anon.dispose();
    expect(s === 200 && /pdf/i.test(type), `logged-out download of a quotation file returned ${s} ${type}`).toBe(false);
  });
});

// ── Team accounts ───────────────────────────────────────────────────────────
test.describe('MA · Team accounts', () => {
  test('MA-TC-08 · A vendor team account cannot buy (no credit packages, no Upgrade or Buy Listings)', meta('Full'), async ({ browser }) => {
    const main = await as(browser, 'vendor1');
    const team = await as(browser, 'vendor1-team-owner');
    const t = await currentTier(team.page, team.a);
    expect(t.team && t.team.is_team_member, 'owner+5 is a team account').toBe(true);
    const canBuy = Object.entries((t.team && t.team.can_purchase) || {}).filter(([, v]) => v).map(([k]) => k);
    expect(canBuy, 'purchases allowed for the team account').toEqual([]);
    // Main account first, so a wording change fails here instead of passing the team check by accident
    await go(main.page, '/vendor/member-ship');
    await expect(main.page.getByRole('button', { name: ui('Upgrade', true) }).first()).toBeVisible();
    await go(team.page, '/vendor/member-ship');
    await expect(team.page.getByText(ui(team.a.tier)).first()).toBeVisible();
    await expect(team.page.getByRole('button', { name: ui('Upgrade', true) })).toHaveCount(0);
    await expect(team.page.getByRole('button', { name: ui('Buy Listings', true) })).toHaveCount(0);
    await go(team.page, '/vendor/credits');
    await expect(team.page.getByText(ui('Please select one package'))).toHaveCount(0);
    await done(main.page, team.page);
  });

  test('MA-TC-09 · Organiser team accounts cannot buy packages; the main account can', meta('Full'), async ({ browser }) => {
    const main = await as(browser, 'eo-gold');
    expect((await currentTier(main.page, main.a)).team.can_purchase.package, 'eo@example.com can buy').toBe(true);
    await done(main.page);
    const allowed = [];
    for (const key of ['eo-team1-owner', 'eo-team1-manager', 'eo-team1-member']) {
      const m = await as(browser, key);
      const t = await currentTier(m.page, m.a);
      if (!(t.team && t.team.is_team_member) || t.team.can_purchase.package) allowed.push(m.a.email);
      await done(m.page);
    }
    expect(allowed, 'team accounts allowed to buy packages').toEqual([]);
  });

  test('MA-TC-10 · Team managers and members cannot invite teammates; the main account can', meta('Full'), async ({ browser }) => {
    const checks = [['eo-gold', '/eo/teams', true], ['eo-team1-manager', '/eo/teams', false], ['eo-team1-member', '/eo/teams', false],
                    ['vendor1', '/vendor/team', true], ['vendor-team1-manager', '/vendor/team', false], ['vendor-team1-member', '/vendor/team', false]];
    const wrong = [];
    for (const [key, path, should] of checks) {
      const m = await as(browser, key);
      await go(m.page, path);
      await needs(m.page.getByText(ui('Team members')), `${path} did not load for ${m.a.email}`);
      const has = await m.page.getByRole('button', { name: ui('Invite teammates') }).count() > 0;
      if (has !== should) wrong.push(`${m.a.email} on ${path}: Invite teammates ${has ? 'shown' : 'missing'}`);
      await done(m.page);
    }
    expect(wrong).toEqual([]);
  });

  test('MA-TC-11 · A vendor team account sees the main account\'s listings and credit balance', meta('Full'), async ({ browser }) => {
    const main = await as(browser, 'vendor1');
    const team = await as(browser, 'vendor1-team-owner');
    const ids = async p => (((await api(p, '/vendor-listings?per_page=50')).body || {}).data || []).map(l => l.id).sort();
    const bal = async p => ((((await api(p, '/credits/summary')).body || {}).data || {}).wallet || {}).balance;
    expect(await ids(team.page)).toEqual(await ids(main.page));
    expect(await bal(team.page)).toBe(await bal(main.page));
    await done(main.page, team.page);
  });

  test('MA-TC-12 · Organiser team accounts can open the main account\'s events', meta('Full'), async ({ browser }) => {
    const main = await as(browser, 'eo-gold');
    const team = await as(browser, 'eo-team1-manager');
    const d = ((await api(main.page, '/events')).body || {}).data || {};
    const ev = [...(d.upcoming || []), ...(d.past || [])][0];
    test.skip(!ev, 'Test data: eo@example.com has no events');
    toConfirm('team accounts get "Forbidden" on the main account\'s events and see 0 events');
    const s = (await api(team.page, `/events/${ev.id}`)).status;
    await done(main.page, team.page);
    expect(s, `manager+1 opening eo@example.com's event ${ev.enquiry_no}`).toBe(200);
  });

  test('MA-TC-13 · An organiser team owner shows the main account\'s tier', meta('Full'), async ({ browser }) => {
    const main = await as(browser, 'eo-gold');
    const owner = await as(browser, 'eo-team1-owner');
    const want = (await currentTier(main.page, main.a)).tier;
    toConfirm('team owner accounts show no tier and no company, while managers and members show the account tier');
    const got = (await currentTier(owner.page, owner.a)).tier;
    await done(main.page, owner.page);
    expect(got, 'owner+1 tier').toBe(want);
  });
});

// ── Bronze, Silver and Gold ─────────────────────────────────────────────────
test.describe('MA · Tiers', () => {
  test('MA-TC-14 · A Bronze vendor cannot buy credits and is told to upgrade', meta('Full'), async ({ browser }) => {
    const m = await as(browser, 'vendor11');
    await go(m.page, '/vendor/credits');
    await expect(m.page.getByText(ui('Upgrade to Silver or Gold')).first()).toBeVisible();
    await expect(m.page.getByText(ui('Please select one package'))).toHaveCount(0);
    await done(m.page);
  });

  test('MA-TC-15 · A Silver or Gold vendor can see the credit packages', meta('Full', null, 'Uses a Silver vendor when one exists, else Gold. Stops at the package list (no purchase)'), async ({ browser }) => {
    const key = firstSignedIn(['Silver', 'Gold']);
    test.skip(!key, 'Test account: no Silver or Gold vendor signed in this run');
    const m = await as(browser, key);
    await go(m.page, '/vendor/credits');
    await expect(m.page.getByText(ui('Please select one package')).first()).toBeVisible();
    await expect(m.page.getByText(ui('Package A')).first()).toBeVisible();
    test.info().annotations.push({ type: 'note', description: `Checked with ${m.a.email} (${m.a.tier})` });
    await done(m.page);
  });

  test('MA-TC-16 · Each vendor tier shows its lead price on the Membership page', meta('Full', null, 'Bronze 2.5x Minimum Lead Price, Silver 20% off, Gold 40% off'), async ({ browser }) => {
    const PRICE = { Bronze: /2\.5x\s+Minimum Lead Price/i, Silver: /20%\s+off\s+Minimum Lead Price/i, Gold: /40%\s+off\s+Minimum Lead Price/i };
    const wrong = [], missing = [];
    let checked = 0;
    for (const tier of Object.keys(PRICE)) {
      const key = firstSignedIn([tier]);
      if (!key) { missing.push(tier); continue; }
      const m = await as(browser, key);
      await go(m.page, '/vendor/member-ship');
      const t = await text(m.page);
      checked++;
      if (!new RegExp(tier, 'i').test(t) || !PRICE[tier].test(t)) wrong.push(`${m.a.email} (${tier}): expected "${PRICE[tier].source.replace(/\\s\+|\\/g, ' ')}"`);
      await done(m.page);
    }
    if (missing.length) test.info().annotations.push({ type: 'note', description: `Not checked, no ${missing.join(' or ')} vendor test account signed in` });
    test.skip(checked < 2, `Test account: fewer than two vendor tiers available (missing ${missing.join(', ')})`);
    expect(wrong).toEqual([]);
  });

  test('MA-TC-17 · Each organiser profile shows its tier', meta('Full', null, 'Organiser tiers on staging end 31 Dec 2026'), async ({ browser }) => {
    const wrong = [];
    for (const key of ['eo1', 'eo-gold', 'eo-user1']) {
      const m = await as(browser, key);
      await go(m.page, '/eo/profile');
      const t = await text(m.page);
      if (!new RegExp(`Membership\\s+${m.a.tier}`, 'i').test(t)) wrong.push(`${m.a.email}: expected Membership ${m.a.tier}`);
      await done(m.page);
    }
    expect(wrong).toEqual([]);
  });
});

