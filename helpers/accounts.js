// helpers/accounts.js — the staging test accounts used by the multi-account tests.
//
// The list lives in data/accounts.json (emails, role, tier, team role; never passwords).
// Passwords come only from environment variables / GitHub Secrets:
//   example.com accounts    TEST_PASSWORD, or EO_PASSWORD when TEST_PASSWORD is not set
//   hatchevent.com accounts TEST_PASSWORD_HATCHEVENT
//
// tests/auth.setup.js signs every account in once per run (API login, about 1 second each) and saves
// the session to .auth/acc-<key>.json. An account that cannot sign in never stops the run: it is
// written to .auth/accounts-status.json, and any test that needs it is skipped as "Test account: ..."
// (MA-TC-01 is the one test that fails when an account stops working).
const fs = require('fs');
const path = require('path');
const { test } = require('@playwright/test');

const ROOT = path.join(__dirname, '..');
const LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'accounts.json'), 'utf8'));
const ACCOUNTS = LIST.accounts;
const STATUS_FILE = path.join(ROOT, '.auth', 'accounts-status.json');
const BASE = process.env.BASE_URL || 'https://portal.staging.hatchevent.com';

function account(key) {
  const a = ACCOUNTS.find(x => x.key === key);
  if (!a) throw new Error(`Unknown test account "${key}" (not in data/accounts.json)`);
  return a;
}

function passwordFor(a) {
  const names = LIST.password_env[a.email.split('@')[1]] || [];
  for (const n of names) if (process.env[n]) return process.env[n];
  return null;
}
const passwordNames = a => (LIST.password_env[a.email.split('@')[1]] || []).join(' or ');

const statePath = key => path.join(ROOT, '.auth', `acc-${key}.json`);
function status() {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')); } catch (e) { return {}; }
}

/** Signs one account in through the API and returns { ok, http, message, state }. */
async function apiLogin(request, a) {
  const pw = passwordFor(a);
  if (!pw) return { ok: false, http: 0, message: `No password set (${passwordNames(a)})` };
  const ctx = await request.newContext({ baseURL: BASE });
  try {
    const r = await ctx.post('/api/auth/login', { data: { email: a.email, password: pw, type: a.role }, headers: { Accept: 'application/json' } });
    let body = {};
    try { body = await r.json(); } catch (e) { /* not JSON */ }
    const ok = r.ok() && body.success !== false;
    return { ok, http: r.status(), message: ok ? 'Signed in' : String(body.message || r.statusText()).slice(0, 160), state: ok ? await ctx.storageState() : null };
  } finally { await ctx.dispose(); }
}

/** Saves a session for every account that should sign in. Never throws. */
async function signInAll(request) {
  fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
  const out = {};
  for (const a of ACCOUNTS.filter(x => x.expect_login !== false)) {
    try {
      const r = await apiLogin(request, a);
      if (r.ok) fs.writeFileSync(statePath(a.key), JSON.stringify(r.state));
      out[a.key] = { email: a.email, ok: r.ok, http: r.http, message: r.message };
    } catch (e) {
      out[a.key] = { email: a.email, ok: false, http: 0, message: String(e.message).slice(0, 160) };
    }
  }
  fs.writeFileSync(STATUS_FILE, JSON.stringify(out, null, 2));
  return out;
}

// Every extra browser opened as a test account gets the same rule as the main fixture, only stricter:
// it may READ anything but cannot change anything (all non-GET portal API calls are blocked, login aside).
async function readOnly(context, blocked) {
  await context.route(/checkout\.stripe\.com/, r => { blocked.push('STRIPE'); return r.abort(); });
  await context.route(/\/api\/proxy\/|api\.staging\.hatchevent\.com\/api/, route => {
    const req = route.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || /\/api\/proxy\/auth\//.test(req.url())) return route.continue();
    blocked.push(`${req.method()} ${req.url().split('?')[0]}`);
    return route.fulfill({ status: 418, contentType: 'application/json', body: JSON.stringify({ message: 'Blocked by UAT write-guard (multi-account tests are read-only)' }) });
  });
}

/**
 * Opens a browser signed in as a test account: const { page, a } = await as(browser, 'vendor11').
 * Skips the test (not fail) if the account could not sign in this run. Close with page.context().close().
 */
async function as(browser, key) {
  const a = account(key);
  const st = status()[key];
  if (!st || !st.ok || !fs.existsSync(statePath(key))) {
    test.skip(true, `Test account: ${a.email} is not signed in this run (${st ? st.message : 'setup did not run'}). See MA-TC-01.`);
  }
  const context = await browser.newContext({ storageState: statePath(key), baseURL: BASE, viewport: { width: 1440, height: 900 } });
  const blocked = [];
  await readOnly(context, blocked);
  const page = await context.newPage();
  page.__blocked = blocked;
  return { page, a, context };
}

/** GET a portal API path with the page's session. Returns { status, body }. */
async function api(page, p) {
  const r = await page.request.get(BASE + '/api/proxy' + p, { headers: { Accept: 'application/json' } });
  let body = null;
  try { body = await r.json(); } catch (e) { /* not JSON */ }
  return { status: r.status(), body };
}

/** The tier the portal reports for this account right now ('Gold', 'Silver', 'Bronze' or null) and its end date. */
async function currentTier(page, a) {
  if (a.role === 'eo') {
    const { body } = await api(page, '/auth/me');
    const t = (((body || {}).data || {}).eo || {}).membership;
    const cur = t && t.current_tier;
    return { tier: cur ? cur.name : null, validTo: cur ? cur.valid_to : null, team: ((body || {}).data || {}).team || null };
  }
  const { body } = await api(page, '/vendor-memberships/current');
  const d = (body || {}).data || {};
  return { tier: d.plan ? d.plan.name : null, validTo: d.membership ? d.membership.valid_to : null, team: d.team || null };
}

module.exports = { ACCOUNTS, account, passwordFor, statePath, status, apiLogin, signInAll, as, api, currentTier, BASE };
