#!/usr/bin/env node
// scripts/lint_tests.js — runs before every UAT run (npm run lint). Stops the suite from reporting
// things that are not product bugs. Fails (exit 1) on any ERROR; WARNINGs are printed only.
//
//  ERROR  A test expects a failure with test.fail(...) instead of knownBug('BUG-xx').
//  ERROR  A test links to something that is not a real Bug Log bug: NEW-xx, Q-xx, an unknown BUG id,
//         or a bug closed as "Confirmed Intended" (helpers/bug-status.json).
//  ERROR  knownBug() names a bug that is not in the Bug Log.
//  ERROR  A selector matches exact wording with a plain string. Use ui('...') so small wording
//         changes in a staging release do not fail the test.
//  ERROR  Two tests share the same TC ID.
//  WARN   knownBug() names a bug that is Fixed or Confirmed Intended: remove the knownBug line.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STATUS = require(path.join(ROOT, 'helpers', 'bug-status.json'));
const files = fs.readdirSync(path.join(ROOT, 'tests')).filter(f => f.endsWith('.js') && f !== 'auth.setup.js');

const errors = [];
const warnings = [];
const seen = new Map();

const RAW_SELECTOR = /(name:\s*'|getByText\(\s*'|getByLabel\(\s*'|getByPlaceholder\(\s*'|hasText:\s*')/;

for (const f of files) {
  const lines = fs.readFileSync(path.join(ROOT, 'tests', f), 'utf8').split('\n');
  lines.forEach((line, i) => {
    const at = `${f}:${i + 1}`;
    if (/^\s*\/\//.test(line)) return;

    if (/\btest\.fail\(/.test(line)) errors.push(`${at}  test.fail() used. Use knownBug('BUG-xx') so it only expects a failure while the bug is open.`);

    if (RAW_SELECTOR.test(line)) errors.push(`${at}  Exact wording in a selector. Wrap the text in ui('...'): ${line.trim().slice(0, 110)}`);

    for (const m of line.matchAll(/test\(\s*['`]((?:[A-Z]+-TC|WR-TC)-\d+[a-z]?)\b/g)) {
      if (seen.has(m[1])) errors.push(`${at}  Duplicate test ID ${m[1]} (also at ${seen.get(m[1])})`);
      else seen.set(m[1], at);
    }

    const metaM = line.match(/meta\(\s*'[A-Za-z]+'\s*,\s*'([^']*)'/);
    const titleIds = (line.match(/test\(\s*'[^']*'/) || [''])[0].match(/\b(?:BUG|NEW|Q)-\d+[a-z]?\b/g) || [];
    const ids = [...(metaM ? metaM[1].split(/[\s,/]+/).filter(Boolean) : []), ...titleIds];
    for (const id of new Set(ids)) {
      if (!/^BUG-\d+$/.test(id)) errors.push(`${at}  ${id} is not a Bug Log bug. Only link BUG-xx IDs from the Bug Log.`);
      else if (!(id in STATUS)) errors.push(`${at}  ${id} is not in helpers/bug-status.json. Add it from the Bug Log or remove the link.`);
      else if (STATUS[id] === 'Confirmed Intended') errors.push(`${at}  ${id} is Confirmed Intended (not a bug). Remove the link.`);
    }

    for (const m of line.matchAll(/knownBug\(\s*'([^']+)'/g)) {
      const st = STATUS[m[1]];
      if (!st) errors.push(`${at}  knownBug('${m[1]}'): not in the Bug Log.`);
      else if (!['Open', 'In Progress'].includes(st)) warnings.push(`${at}  knownBug('${m[1]}'): the bug is ${st}. Remove this line; the test already runs as a normal check.`);
    }
  });
}

for (const w of warnings) console.log('WARN   ' + w);
for (const e of errors) console.log('ERROR  ' + e);
console.log(`\nUAT lint: ${files.length} files, ${seen.size} tests, ${errors.length} errors, ${warnings.length} warnings.`);
process.exit(errors.length ? 1 : 0);
