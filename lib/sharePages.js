'use strict';
/**
 * Link-preview pages for games: GET /play/<game> returns a small HTML page whose Open Graph and Twitter tags name the game.
 *
 * Why a server page: an invite link is /#CODE, and the part after # never reaches the server, so chat apps' preview bots would
 * only ever see the home page. These pages give each game its own title and description.
 *
 *  - Only games visible to a signed-out visitor get a page (the same rule as the home page's game list). Any other name is a 404.
 *  - Nothing here depends on a table, a player or a request: no room codes, no names, no tokens are ever put in the page.
 *  - The text comes from the game's own name and tagline, escaped. The image is the game's own card (public/share/<id>.jpg,
 *    "Tableverse" with the game name underneath), or the site-wide card (og-image.png) for a game without one.
 *  - Pure: handle() takes the visibility lookup as an argument, so tests need no server.
 */
const fs = require('fs');
const path = require('path');
const ORIGIN = 'https://playtableverse.com';
const IMAGE_URL = `${ORIGIN}/og-image.png`; // the site-wide card, used for a game that has no card of its own
const SHARE_DIR = path.join(__dirname, '..', 'public', 'share');
const IMAGE_ALT = 'Tableverse. Your friends. Your games. One table.';
const PAGE_RE = /^\/play\/([a-z0-9]{1,40})\/?$/; // registry ids are lower-case letters and digits

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The title and description for a game (the name and its one-line tagline, as the home page shows them). */
function previewText(game) {
  const name = String(game.name || '').trim();
  const tagline = String(game.tagline || '').trim();
  return {
    title: `Play ${name} on Tableverse`,
    description: tagline || `Play ${name} online with your friends at a shared table.`,
  };
}

/** The card for one game: its own image when public/share has one, else the site-wide card. */
function imageFor(id, hasImage = (x) => fs.existsSync(path.join(SHARE_DIR, x + '.jpg'))) {
  return hasImage(id) ? `${ORIGIN}/share/${id}.jpg` : IMAGE_URL;
}

/** The HTML for one game's page. */
function renderPage(game, image = imageFor(game.id)) {
  const { title, description } = previewText(game);
  const url = `${ORIGIN}/play/${game.id}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Tableverse">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(IMAGE_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; box-sizing: border-box;
    background: #071510; color: #e8f5ee; font-family: system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; }
  main { max-width: 520px; text-align: center; }
  h1 { font-size: 2rem; margin: 0 0 8px; }
  p { color: #b7d9c6; line-height: 1.5; margin: 0 0 24px; }
  a.button { display: inline-block; padding: 12px 22px; border-radius: 999px; background: #fbbf24; color: #1a1205;
    font-weight: 700; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>${esc(game.name)}</h1>
  <p>${esc(description)}</p>
  <a class="button" href="/">Open Tableverse</a>
</main>
<script src="/play-forward.js"></script>
</body>
</html>
`;
}

/**
 * Answers a request path. Returns null when the path is not a game page (the caller carries on), otherwise
 * { status, type, body, cache }.
 *   visibleGame(id) -> the game object when a signed-out visitor may see it, else null.
 *   hasImage(id)    -> whether public/share has this game's card (defaults to checking the file).
 */
function handle(rel, { visibleGame, hasImage }) {
  const m = PAGE_RE.exec(rel);
  if (!m) return null;
  const game = visibleGame(m[1]);
  if (!game) return { status: 404, type: 'text/plain; charset=utf-8', body: 'Not found', cache: 'no-cache' };
  return { status: 200, type: 'text/html; charset=utf-8', body: renderPage(game, imageFor(game.id, hasImage)), cache: 'public, max-age=300' };
}

module.exports = { handle, renderPage, previewText, imageFor, PAGE_RE, IMAGE_URL, ORIGIN };
