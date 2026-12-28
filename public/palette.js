/* Colours: applies the saved ground colour before the first paint (loaded in <head>; the page's CSP does not allow inline scripts).
   The list and the settings control live in app.js; keep the ids here in step with PALETTES there. 'baize' is the default:
   the ids are older than the colours, and they stay because accounts own them. The light grounds carry data-theme="light". */
(function () {
  var ids = ['baize', 'sky', 'boxtop', 'walnut', 'gabardine', 'oxblood', 'sage', 'slate', 'plum', 'lagoon', 'rose'];
  var light = { boxtop: 1, sky: 1, sage: 1, rose: 1 };
  var root = document.documentElement;
  var p = 'baize';
  try { var saved = localStorage.getItem('tv_palette'); if (ids.indexOf(saved) >= 0) p = saved; } catch (e) { /* no storage: the default */ }
  root.setAttribute('data-palette', p);
  if (light[p]) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme');
})();
