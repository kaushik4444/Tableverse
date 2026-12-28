#!/usr/bin/env node
'use strict';
/**
 * Writes the player notes of a release, by itself, whenever something new reaches main (docs/RELEASES.md, "Release notes").
 *
 * What a release says, in this order:
 *   1. what was added to public/whats-new-data.js since the last release (the app already shows these);
 *   2. the lines under "## For players" in the descriptions of the pull requests that came in, and in commit messages;
 *   3. if neither says anything but the app itself changed: "Small fixes and improvements".
 * Work that players cannot see is left out. The result is a GitHub Release: readable text, and the same notes as data in a comment,
 * which the running server reads to add them to Version history. Nothing is committed, so no branch rule is touched.
 *
 *   node scripts/release/notes.js                      writes the release (needs GITHUB_TOKEN and GITHUB_REPOSITORY)
 *   node scripts/release/notes.js --print [from] [to]  only shows it; from and to are any two commits
 */
const { execFileSync } = require('node:child_process');
const vm = require('node:vm');
const { notesOf } = require('../../lib/noteText');

const DATA_FILE = 'public/whats-new-data.js';
const TAG = /^notes-\d{4}-\d{2}-\d{2}-[0-9a-f]{7}$/;
const FALLBACK = { level: 'minor', ico: '🔧', title: 'Small fixes and improvements', text: 'Things that work a little better than before.' };

/** The notes in a What's new file, newest first. A file that cannot be read counts as empty. */
function itemsIn(source) {
  const box = { window: {} };
  try { vm.runInNewContext(String(source || ''), box, { timeout: 1000 }); box.window = JSON.parse(JSON.stringify(box.window)); } catch { return []; }
  return (Array.isArray(box.window.TV_RELEASES) ? box.window.TV_RELEASES : []).flatMap((r) => (Array.isArray(r.items) ? r.items : []));
}
/** What the newer What's new file has that the older one had not. */
function added(before, after) {
  const had = new Set(itemsIn(before).map((i) => i.title));
  return notesOf(itemsIn(after).filter((i) => !had.has(i.title)));
}
/** The lines under "## For players": "- 🎳 **Title**: text", with "(big)" at the end for a major one. "None" says nothing. */
function forPlayers(body) {
  const m = /^#{2,4}[ \t]*for players[ \t]*\r?\n([\s\S]*?)(?=^#{1,4}[ \t]|(?![\s\S]))/im.exec(String(body || '').replace(/<!--[\s\S]*?-->/g, ''));
  if (!m) return [];
  return notesOf(m[1].split(/\r?\n/).map((l) => /^\s*[-*]\s+(.+)$/.exec(l)).filter(Boolean).map(([, line]) => {
    const big = /\(big\)\s*$/i.test(line), rest = line.replace(/\(big\)\s*$/i, '').trim();
    const p = /^(\p{Extended_Pictographic}[\u{fe0f}\u{200d}\p{Extended_Pictographic}]*)?\s*(?:\*\*(.+?)\*\*[:.]?\s*|([^:]{3,80}):\s+)?(.*)$/u.exec(rest);
    const title = p[2] || p[3] || p[4];
    return /^(none|nothing|n\/a|-)\.?$/i.test(title.trim()) ? null : { level: big ? 'major' : 'minor', ico: p[1], title: title.replace(/[:.]$/, ''), text: p[2] || p[3] ? p[4] : '' };
  }));
}
/** The pull requests a list of commit subjects brought in. */
const pullsIn = (messages) => [...new Set(messages.flatMap((m) => { const n = /^Merge pull request #(\d+)/.exec(m) || /\(#(\d+)\)$/.exec(m.split('\n')[0]); return n ? [Number(n[1])] : []; }))];
/** Files players can notice. */
const seen = (files) => files.some((f) => /^(public|games)\//.test(f) && !/^public\/(admin|whats-new)/.test(f) && !/README/.test(f));

/** Puts a release together: { items (everything), extra (what the app does not know yet) }. */
function build({ before, after, bodies = [], files = [] }) {
  const own = added(before, after), known = new Set(itemsIn(after).map((i) => String(i.title).toLowerCase()));
  const extra = notesOf(bodies.flatMap(forPlayers)).filter((n) => !known.has(n.title.toLowerCase()));
  const items = notesOf([...own, ...extra]).sort((a, b) => (a.level === b.level ? 0 : a.level === 'major' ? -1 : 1));
  if (!items.length && seen(files)) return { items: [FALLBACK], extra: [FALLBACK] };
  return { items, extra };
}
function markdown(date, { items, extra }) {
  const part = (title, level) => { const l = items.filter((i) => i.level === level); return l.length ? `### ${title}\n\n${l.map((i) => `- ${i.ico} **${i.title}**${i.text ? `: ${i.text}` : ''}`).join('\n')}\n` : ''; };
  const data = JSON.stringify({ date, items: extra }).replace(/--/g, '-\\u002d').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `${[part('New', 'major'), part('Also better', 'minor')].filter(Boolean).join('\n')}\n<!-- tv-notes ${data} -->\n`;
}
/** The data markdown() put into a release's text; null when there is none. */
function dataIn(body) {
  const m = /<!-- tv-notes (\{.*\}) -->/.exec(String(body || ''));
  try { const d = m && JSON.parse(m[1]); return d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? { date: d.date, items: notesOf(d.items) } : null; } catch { return null; }
}

const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };

async function main({ argv = process.argv.slice(2), env = process.env, fetchFn = fetch, now = new Date(), run = git, log = console.log } = {}) {
  const print = argv[0] === '--print', repo = env.GITHUB_REPOSITORY || '';
  const call = async (method, path, body) => {
    const r = await fetchFn(`https://api.github.com/repos/${repo}${path}`, { method, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'release-notes', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} to ${method} ${path.split('?')[0]}`);
    return r.json();
  };
  const to = run('rev-parse', (print && argv[2]) || 'HEAD').trim();
  // the last release that has notes; the first time, what main was before this merge
  let from = print && argv[1] ? run('rev-parse', argv[1]).trim() : '';
  if (!from) {
    const tags = run('tag', '--list', 'notes-*', '--merged', to, '--sort=-creatordate').split('\n').filter((t) => TAG.test(t));
    from = run('rev-parse', tags.length ? `${tags[0]}^{commit}` : `${to}^1`).trim();
  }
  if (!to || !from) throw new Error('The commits of this release could not be read. The checkout needs its full history (fetch-depth: 0).');
  if (from === to) { log('Nothing new since the last release notes.'); return { outcome: 'nothing' }; }
  const messages = run('log', '--format=%B%x00', `${from}..${to}`).split('\0').map((m) => m.trim()).filter(Boolean);
  const bodies = [...messages];
  for (const n of repo ? pullsIn(messages).slice(0, 60) : []) {
    try { bodies.push((await call('GET', `/pulls/${n}`)).body || ''); } catch (e) { log(`Pull request #${n} could not be read: ${e.message}`); }
  }
  const made = build({ before: run('show', `${from}:${DATA_FILE}`), after: run('show', `${to}:${DATA_FILE}`), bodies, files: run('diff', '--name-only', from, to).split('\n').filter(Boolean) });
  if (!made.items.length) { log('Nothing in this release that players can see, so there are no notes.'); return { outcome: 'nothing-for-players' }; }
  const date = now.toISOString().slice(0, 10), text = markdown(date, made);
  if (print) { log(text); return { outcome: 'printed', text }; }
  if (!repo || !env.GITHUB_TOKEN) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed to write a release.');
  const tag = `notes-${date}-${to.slice(0, 7)}`;
  const there = await call('GET', '/releases?per_page=30');
  if (there.some((r) => r.tag_name === tag)) { log(`${tag} is already there.`); return { outcome: 'there', tag }; }
  await call('POST', '/releases', { tag_name: tag, target_commitish: to, name: `Tableverse, ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`, body: text });
  log(`Wrote ${tag} with ${made.items.length} notes.`);
  return { outcome: 'written', tag, text };
}

module.exports = { added, forPlayers, pullsIn, build, markdown, dataIn, main, FALLBACK };
if (require.main === module) main().catch((e) => { console.error(`::error::Release notes: ${e.message}`); process.exit(1); });
