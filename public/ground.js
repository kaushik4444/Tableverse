/* Page colour: the ground behind the panels in the light appearance. Chosen on this device (tv_ground),
   applied before the page paints. Panels stay white with ink outlines. Dark picks are lightened so the ink text on the ground stays readable. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TvGround = api; api.apply(api.saved()); }
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'tv_ground';
  const DEFAULT = '#F6EFDF';
  const INK = '#23314D';
  const PRESETS = [
    { hex: '#F6EFDF', name: 'Cream' },
    { hex: '#7FE0D8', name: 'Aqua' },
    { hex: '#6EDDA8', name: 'Mint' },
    { hex: '#34D399', name: 'Green' },
    { hex: '#FFB86B', name: 'Amber' },
    { hex: '#8EC5FF', name: 'Sky' },
    { hex: '#C9B6FF', name: 'Lilac' },
    { hex: '#FF8FB8', name: 'Pink' },
    { hex: '#FFC9A3', name: 'Peach' },
    { hex: '#FFE58A', name: 'Butter' },
  ];
  const valid = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const luminance = (hex) => { const [r, g, b] = rgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  /** Text colour for the page ground. Grounds are always light enough for ink (see fit), the colour the whole look is drawn in. */
  const textOn = () => INK;
  /** A softer shade of the ground, for the second gradient stop. */
  const lighter = (hex) => '#' + rgb(hex).map((c) => Math.round(c + (255 - c) * 0.4).toString(16).padStart(2, '0')).join('').toUpperCase();
  /** The ground must be light enough for ink text at 5:1: a darker pick is lightened until it is. Presets are unchanged. */
  function fit(hex) {
    let h = hex.toUpperCase();
    for (let i = 1; i <= 20 && contrast(h, INK) < 5; i++) h = '#' + rgb(hex).map((c) => Math.round(c + (255 - c) * i * 0.05).toString(16).padStart(2, '0')).join('').toUpperCase();
    return h;
  }
  function saved() { try { const v = localStorage.getItem(KEY); return valid(v) ? v.toUpperCase() : DEFAULT; } catch { return DEFAULT; } }
  function apply(hex) {
    if (typeof document === 'undefined') return;
    const h = valid(hex) ? fit(hex) : DEFAULT;
    const s = document.documentElement.style;
    if (h === DEFAULT) { s.removeProperty('--cp-sky'); s.removeProperty('--cp-sky-2'); s.removeProperty('--cp-on-ground'); }
    else { s.setProperty('--cp-sky', h); s.setProperty('--cp-sky-2', lighter(h)); s.setProperty('--cp-on-ground', textOn(h)); }
    const m = document.querySelector('meta[name="theme-color"]');
    if (m && document.documentElement.getAttribute('data-theme') === 'light') m.setAttribute('content', h);
  }
  function save(hex) { const h = valid(hex) ? hex.toUpperCase() : DEFAULT; try { localStorage.setItem(KEY, h); } catch { /* applied for this visit only */ } apply(h); return h; }
  return { KEY, DEFAULT, PRESETS, valid, luminance, contrast, textOn, lighter, fit, INK, saved, apply, save };
});
