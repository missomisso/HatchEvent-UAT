// helpers/email-log.js — checks that an email was sent, using the staging admin email log.
//
// Optional: runs only when ADMIN_EMAIL and ADMIN_PASSWORD are set (GitHub secrets). Without them
// emailSent() returns { checked: false } and the test notes "email not checked" instead of failing.
//
// Every email footer carries its Master User Journey code (EO7-05, VRFQ-6...), and the log records
// the template key, so a test can prove that the right email fired for the step it just did.
const { request } = require('@playwright/test');

const BASE = () => process.env.BASE_URL || 'https://portal.staging.hatchevent.com';
let ctx = null;

async function admin() {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return null;
  if (ctx) return ctx;
  ctx = await request.newContext({ baseURL: BASE(), extraHTTPHeaders: { Accept: 'application/json' } });
  const r = await ctx.post('/api/auth/login', { data: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD, type: 'admin' } });
  if (!r.ok()) { ctx = null; throw new Error(`Admin login for the email log failed (${r.status()}): setup problem, not a product bug`); }
  return ctx;
}

/**
 * Wait until the log shows `templateKey` sent at or after `since` (a Date).
 * Returns { checked, sent, rows }. Polls for up to `timeout` ms because emails go out from a queue.
 */
async function emailSent(templateKey, since, { timeout = 120_000, to } = {}) {
  const api = await admin();
  if (!api) return { checked: false, sent: false, rows: [] };
  const from = new Date(since.getTime() - 2 * 60_000);   // allow two minutes of clock difference
  const deadline = Date.now() + timeout;
  let rows = [];
  while (Date.now() < deadline) {
    const r = await api.get('/api/proxy/admin/email-logs', { params: { template_key: templateKey, per_page: 20 } });
    if (r.ok()) {
      const body = await r.json();
      const list = Array.isArray(body.data) ? body.data : (body.data && body.data.data) || [];
      rows = list.filter(e => new Date(e.created_at) >= from && (!to || String(e.to_email).toLowerCase() === to.toLowerCase()));
      if (rows.length) return { checked: true, sent: rows.some(e => e.status === 'sent'), rows };
    }
    await new Promise(res => setTimeout(res, 10_000));
  }
  return { checked: true, sent: false, rows };
}

module.exports = { emailSent };
