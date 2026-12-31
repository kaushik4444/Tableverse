'use strict';
/**
 * What is still open before the legal pages can go live. It reads the drafts and, when they are set, the environment variables; it
 * changes nothing and publishes nothing. Run: npm run legal:check   (exit code 1 while something is open)
 */
const fs = require('node:fs');
const path = require('node:path');
const legal = require('../lib/legalPages');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** Every open [OWNER ...] and [LEGAL ...] item: file, line and text. */
function openItems() {
  const out = [];
  for (const name of ['privacy', 'terms', 'deleteAccount']) {
    const file = `lib/legal/${name}.md`;
    read(file).split('\n').forEach((line, i) => { for (const m of line.matchAll(/\[(OWNER|LEGAL)\b:?\s*([^\]]*)\]/g)) out.push({ file, line: i + 1, who: m[1], text: m[2].trim() }); });
  }
  if (/class="draft"/.test(read('public/impressum.html'))) out.push({ file: 'public/impressum.html', line: 0, who: 'LEGAL', text: 'remove the draft banner after the review' });
  return out;
}
/** The settings a page needs on the server, by name only: values are never printed. */
function missingSettings(env) {
  const need = ['IMPRESSUM_NAME', 'IMPRESSUM_ADDRESS'].filter((k) => !String(env[k] || '').trim());
  if (!String(legal.publicContactEmail(env) || '').trim()) need.push('PUBLIC_CONTACT_EMAIL');
  if (!legal.impressumPhone(env)) need.push('IMPRESSUM_PHONE');
  return need;
}
module.exports = { openItems, missingSettings };

if (require.main === module) {
  const items = openItems(), need = missingSettings(process.env);
  for (const who of ['OWNER', 'LEGAL']) {
    const l = items.filter((x) => x.who === who);
    console.log(`${who === 'OWNER' ? 'For you to decide or confirm' : 'For a legal review'}: ${l.length}`);
    for (const x of l) console.log(`  ${x.file}${x.line ? ':' + x.line : ''}  ${x.text}`);
  }
  console.log(`Settings missing in this environment: ${need.length ? need.join(', ') : 'none'}`);
  console.log('When all is done: LEGAL_PRIVACY_PUBLISHED, LEGAL_TERMS_PUBLISHED and LEGAL_IMPRESSUM_PUBLISHED to "true" on the server.');
  process.exitCode = items.length || need.length ? 1 : 0;
}
