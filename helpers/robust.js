// helpers/robust.js — keeps the suite from reporting things that are not product bugs.
//
//  ui(text, exact)    Matches on-screen wording loosely, so a small wording change in a staging
//                     release does not fail a test. Ignores case, extra spaces, icons and "+" in
//                     front, filler words (new, your, the, a, an, my, all), & vs "and", British vs
//                     American spelling, and known renames listed in RENAMES below.
//  needs(loc, what)   Skips the test with "Test data: ..." when the data it needs is not on staging
//                     (no invoice, no expired RFQ, no ongoing event...). Missing data is not a bug.
//  knownBug(id, why)  Expects a failure ONLY while the bug is Open or In Progress in the Bug Log
//                     (helpers/bug-status.json). Once it is Fixed or Confirmed Intended the test
//                     runs as a normal check, so it can never show as a "Known Bug" by mistake.
//  toConfirm(why)     For behaviour that looks wrong but is not yet a Bug Log bug (to confirm with
//                     iFoundries). The test states what SHOULD happen; while the portal still does
//                     otherwise it shows as "To Confirm" (not Fail). If the portal changes to the
//                     expected behaviour it shows as "Fixed? Re-test". Log it as a bug or remove the line.
//  bugLinks(ids)      Keeps only links to real Bug Log bugs (drops Confirmed Intended / unknown).
const STATUS = require('./bug-status.json');

const FILLER = new Set(['new', 'your', 'the', 'a', 'an', 'my', 'all']);

// When the portal renames a button or heading, add the old and new wording here (one place).
const RENAMES = [
  ['Invoices', 'Billing'],                                  // EO sidebar page, Dec 2026
  ['Send vendor summary email', 'Email vendor summary'],    // EO enquiries, Dec 2026
  // Vendor side: "RFQ" becomes "Lead" (decided 14 Dec 2026; emails done, portal rename pending at iFoundries).
  // Both wordings match until the portal changes, so the rename does not fail the suite.
  ['RFQs', 'Leads'],                                        // vendor sidebar link
  ['Request for quotations', 'Leads'],                      // vendor RFQs page heading
  ['Current RFQs', 'Current leads'],
  ['Past RFQs', 'Past leads'],
];

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function wordPattern(w) {
  const lw = w.toLowerCase();
  if (lw === '&' || lw === 'and') return '(?:&|and)';
  return esc(w)
    .replace(/organi[sz]/gi, 'organi[sz]')
    .replace(/favou?rite/gi, 'favou?rite')
    .replace(/cancell?ed/gi, 'cancell?ed')
    .replace(/colou?r/gi, 'colou?r')
    .replace(/enquir/gi, '(?:enquir|inquir)');
}

function phrase(text) {
  const words = text.trim().split(/\s+/);
  return words.map((w, i) => {
    const sep = i < words.length - 1 ? '\\s+' : '';
    const p = wordPattern(w) + sep;
    // A filler word is optional only between two other words ("Create new event" = "Create event"),
    // never first or last, so "View all" can not match "View vendor details".
    const middle = i > 0 && i < words.length - 1;
    return middle && FILLER.has(w.toLowerCase()) ? `(?:${p})?` : p;
  }).join('');
}

/** Loose, wording-tolerant RegExp for getByRole({ name }), getByText, getByLabel, headings. */
function ui(text, exact = false) {
  if (text instanceof RegExp) return text;
  const group = RENAMES.find(g => g.some(x => x.toLowerCase() === String(text).toLowerCase())) || [String(text)];
  const body = group.map(phrase).join('|');
  return exact
    ? new RegExp(`^[^\\p{L}\\p{N}]*(?:${body})[\\s.!:?…*]*$`, 'iu')
    : new RegExp(`(?:${body})`, 'iu');
}

/** Skip (not fail) when staging has no data for this check. */
async function needs(locator, what, timeout = 10_000) {
  const { test } = require('@playwright/test');
  // A login page is a setup problem, not missing data: fail loudly instead of skipping.
  if (/\/auth\/login/.test(locator.page().url())) throw new Error('Not logged in: the test account session failed (setup problem, not a product bug)');
  const found = await locator.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  test.skip(!found, `Test data: ${what}`);
}

const isOpen = id => ['Open', 'In Progress'].includes(STATUS[id]);
const isRealBug = id => STATUS[id] !== undefined && STATUS[id] !== 'Confirmed Intended';

function knownBug(id, why = '') {
  const { test } = require('@playwright/test');
  if (isOpen(id)) test.fail(true, `${id} (${STATUS[id]} in the Bug Log)${why ? ': ' + why : ''}`);
  else test.info().annotations.push({ type: 'note', description: `${id} is ${STATUS[id] || 'not in the Bug Log'}, so this runs as a normal check` });
}

function toConfirm(why) {
  const { test } = require('@playwright/test');
  test.info().annotations.push({ type: 'confirm', description: why });
  test.fail(true, `To confirm with iFoundries: ${why}`);
}

function bugLinks(ids) {
  if (!ids) return { keep: null, dropped: [] };
  const all = String(ids).split(/[\s,/]+/).filter(Boolean);
  const keep = all.filter(isRealBug);
  return { keep: keep.length ? keep.join(', ') : null, dropped: all.filter(x => !isRealBug(x)) };
}

module.exports = { ui, needs, knownBug, toConfirm, bugLinks, isOpen, isRealBug, STATUS, RENAMES };
