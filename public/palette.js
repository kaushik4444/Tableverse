/* Colours: applies the saved Clubhouse palette before the first paint (loaded in <head>; the page's CSP does not allow inline scripts).
   The palette list and the settings control live in app.js; keep the ids here in step with PALETTES there. Box top is the default.
   The two light palettes also set the light appearance, so the existing light rules apply; the others use the dark ones. */
(function () {
  var ids = ['boxtop', 'baize', 'walnut', 'gabardine', 'oxblood', 'sage', 'slate'];
  var light = { boxtop: 1, sage: 1 };
  var root = document.documentElement;
  var p = 'boxtop';
  try { var saved = localStorage.getItem('tv_palette'); if (ids.indexOf(saved) >= 0) p = saved; } catch (e) { /* no storage: the default */ }
  root.setAttribute('data-palette', p);
  if (light[p]) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme');
})();
