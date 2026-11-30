'use strict';
// Game link-preview pages (/play/<game>): the tags name the game, the text is escaped, only visible games get a page, and
// nothing from a table or a player is ever in the page. Pure: the visibility lookup is passed in.
const assert = require('node:assert/strict');
const sharePages = require('../lib/sharePages');
const games = require('../games');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

const WIZARD = { id: 'wizard', name: 'Wizard', tagline: 'Predict exactly how many tricks you will win.' };
const visible = (...list) => (id) => list.find((g) => g.id === id) || null;

console.log('game share pages');

test('a visible game gets a 200 HTML page whose tags name the game and use its own card', () => {
  const r = sharePages.handle('/play/wizard', { visibleGame: visible(WIZARD) });
  assert.equal(r.status, 200);
  assert.equal(r.type, 'text/html; charset=utf-8');
  assert.match(r.body, /<title>Play Wizard on Tableverse<\/title>/);
  assert.match(r.body, /<meta property="og:title" content="Play Wizard on Tableverse">/);
  assert.match(r.body, /<meta property="og:description" content="Predict exactly how many tricks you will win\.">/);
  assert.match(r.body, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(r.body, /<meta property="og:image" content="https:\/\/playtableverse\.com\/share\/wizard\.jpg">/);
  assert.match(r.body, /<meta property="og:image:width" content="1200">/);
  assert.match(r.body, /<meta property="og:image:height" content="630">/);
  assert.match(r.body, /<link rel="canonical" href="https:\/\/playtableverse\.com\/play\/wizard">/);
});

test('a trailing slash is accepted; other paths are left to the rest of the server', () => {
  assert.equal(sharePages.handle('/play/wizard/', { visibleGame: visible(WIZARD) }).status, 200);
  assert.equal(sharePages.handle('/', { visibleGame: visible(WIZARD) }), null);
  assert.equal(sharePages.handle('/play', { visibleGame: visible(WIZARD) }), null);
  assert.equal(sharePages.handle('/play/wizard/extra', { visibleGame: visible(WIZARD) }), null);
  assert.equal(sharePages.handle('/play/../admin', { visibleGame: visible(WIZARD) }), null);
  assert.equal(sharePages.handle('/play/WIZARD', { visibleGame: visible(WIZARD) }), null, 'ids are lower-case');
  assert.equal(sharePages.handle('/play/wizard.html', { visibleGame: visible(WIZARD) }), null);
});

test('a game that is not visible to a signed-out visitor is a plain 404 (same as an unknown name)', () => {
  const unknown = sharePages.handle('/play/nosuchgame', { visibleGame: visible(WIZARD) });
  const hidden = sharePages.handle('/play/wizard', { visibleGame: () => null });
  assert.equal(unknown.status, 404);
  assert.equal(hidden.status, 404);
  assert.equal(unknown.body, hidden.body, 'an unknown and a hidden game answer the same');
  assert.equal(hidden.type, 'text/plain; charset=utf-8');
});

test('the text is escaped: a name or tagline with markup cannot break out of the tags', () => {
  const evil = { id: 'wizard', name: 'A"><script>alert(1)</script>', tagline: "<b>x</b> & 'y'" };
  const r = sharePages.handle('/play/wizard', { visibleGame: visible(evil) });
  assert.ok(!r.body.includes('<script>'), 'no raw script tag');
  assert.ok(!r.body.includes('<script>alert'), 'the injected script is not in the page');
  assert.equal((r.body.match(/<script/g) || []).length, 1, 'the only script is the forwarder');
  assert.ok(r.body.includes('<script src="/play-forward.js"></script>'), 'the forwarder is loaded from the site');
  assert.ok(!r.body.includes('A"><'), 'no attribute break-out from the game name');
  assert.match(r.body, /&lt;b&gt;x&lt;\/b&gt; &amp; &#39;y&#39;/);
});

test('a game without a tagline still gets a description', () => {
  const bare = { id: 'wizard', name: 'Wizard', tagline: '' };
  assert.equal(sharePages.previewText(bare).description, 'Play Wizard online with your friends at a shared table.');
});

test('the page holds only the game: no table code, player name or token can be in it', () => {
  const body = sharePages.renderPage(WIZARD);
  assert.ok(!/[A-Z]{4}\b/.test(body.replace(/Wizard|Tableverse|DOCTYPE|HTML|UTF/g, '')), 'no four-letter upper-case table code');
  assert.ok(!/token|secret|password|session/i.test(body), 'no credential words');
  assert.ok(!body.includes('/#'), 'no invite link fragment');
});

test('every registered game that is visible gets a page with its own name', () => {
  for (const game of games.list()) {
    const r = sharePages.handle(`/play/${game.id}`, { visibleGame: (id) => (id === game.id ? game : null) });
    assert.equal(r.status, 200, game.id);
    assert.ok(r.body.includes(`Play ${game.name} on Tableverse`), game.id);
  }
});

test('each game gets its own card when one exists, and the site card when it does not', () => {
  assert.equal(sharePages.imageFor('wizard', () => true), 'https://playtableverse.com/share/wizard.jpg');
  assert.equal(sharePages.imageFor('newgame', () => false), 'https://playtableverse.com/og-image.png');
  const r = sharePages.handle('/play/newgame', { visibleGame: visible({ id: 'newgame', name: 'New Game', tagline: 'x' }), hasImage: () => false });
  assert.match(r.body, /og:image" content="https:\/\/playtableverse\.com\/og-image\.png"/);
});

test('every visible game has its card in public/share (so no game falls back by accident)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const game of games.list()) {
    const file = path.join(__dirname, '..', 'public', 'share', game.id + '.jpg');
    assert.ok(fs.existsSync(file), 'missing card for ' + game.id);
  }
});

test('the route is public and cacheable for a short time; a 404 is never cached', () => {
  assert.equal(sharePages.handle('/play/wizard', { visibleGame: visible(WIZARD) }).cache, 'public, max-age=300');
  assert.equal(sharePages.handle('/play/nope', { visibleGame: visible(WIZARD) }).cache, 'no-cache');
});

console.log(`\n${passed} share-page tests passed`);

test('the page forwards people to the app, keeping the invite code in the fragment', () => {
  const r = sharePages.handle('/play/wizard', { visibleGame: visible(WIZARD) });
  assert.match(r.body, /<script src="\/play-forward\.js"><\/script>/);
  const fwd = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'play-forward.js'), 'utf8');
  assert.match(fwd, /location\.replace\(target\)/);
  assert.match(fwd, /var target = '\/' \+ hash;/);
});
