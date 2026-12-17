/* Tableverse avatars: original illustrated people, drawn in code. The server still stores the same emoji as the player's avatar
   id; this file turns that id (or, for a player without one, their name) into a person with a face, hair and everyday headgear.
   window.TvAvatars.svg(key, name, shopHat) returns an <svg> string (aria-hidden: the name is always written next to it). */
(function () {
  // natural skin tones, from light to deep
  var SK = ['#f5d2b4', '#e8b48a', '#c98f62', '#9c6540', '#7a4a2b', '#5b3720'];
  // natural hair colours: black, dark brown, chestnut, auburn, blonde, grey
  var HC = ['#1d1510', '#4a2c1a', '#7a4a24', '#a0522d', '#d9a441', '#b9b4ad'];
  // clothing colours
  var SH = ['#2bb5a4', '#3a86ff', '#7b5cff', '#43b97f', '#e2b04a', '#ff8a6b', '#5a6b8c', '#d8482b'];
  var INK = '#1f1b2d';
  // the avatar ids the server offers; each id is a different person: skin, hair, clothes, headgear and glasses are dealt from its position
  var IDS = ['🧙','🧝','🧛','🧞','🦊','🐺','🦉','🐉','🦄','🐙','🐸','🦁','🐼','🐯','🦅','🐲','🦸','🦹','🦇','⚡','🔨','🦾','🤖','👽','🎬','🍿','🏹','💎','🧲','🌟','👑','🥷'];
  var MAP = {};
  IDS.forEach(function (id, i) { MAP[id] = i; });
  // everyday headgear a person can wear (no horns, ears, antennae or other creature parts)
  var WEAR = [['', ''], ['beanie', '#ff6b57'], ['cap', '#3a86ff'], ['', ''], ['crown', '#ffc933'], ['chef', '#ffffff'], ['', ''], ['headband', '#ff4d9d'],
    ['beret', '#d8482b'], ['', ''], ['cap', '#2bb5a4'], ['beanie', '#7b5cff'], ['hardhat', '#ffc933'], ['turban', '#e2b04a'], ['', ''], ['top', '#1f1b2d'],
    ['wizard', '#7b5cff'], ['', ''], ['top', '#1f1b2d'], ['cap', '#43b97f'], ['hardhat', '#ff8a3d'], ['', ''], ['chef', '#ffffff'], ['beanie', '#ff6b57'],
    ['', ''], ['headband', '#2bb5a4'], ['beret', '#3a86ff'], ['cap', '#ff8a3d'], ['', ''], ['wizard', '#2bb5a4'], ['crown', '#ffc933'], ['', '']];
  function hash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  var O = 'stroke="' + INK + '" stroke-width="3.5" stroke-linejoin="round"';

  // headgear: drawn on top of the hair, sitting on the head (the head's top is near y 34)
  function hat(kind, c) {
    switch (kind) {
      case 'beanie': return '<path d="M32 46c0-18 12-26 28-26s28 8 28 26z" fill="' + c + '" ' + O + '/><rect x="30" y="40" width="60" height="11" rx="5" fill="' + c + '" ' + O + '/>';
      case 'cap': return '<path d="M32 46c0-16 12-24 28-24s28 8 28 24z" fill="' + c + '" ' + O + '/><path d="M58 44h48c4 0 4 8 0 8H58z" fill="' + c + '" ' + O + '/>';
      case 'top': return '<rect x="38" y="6" width="44" height="32" rx="3" fill="' + c + '" ' + O + '/><rect x="38" y="25" width="44" height="7" fill="#ff4d9d"/><rect x="28" y="36" width="64" height="8" rx="4" fill="' + c + '" ' + O + '/>';
      case 'crown': return '<path d="M34 42l-4-22 20 12 10-16 10 16 20-12-4 22z" fill="' + c + '" ' + O + '/>';
      case 'chef': return '<path d="M36 42V26c-10-2-12-16 2-18 4-8 16-8 20-2 6-6 18-4 20 4 12 2 12 14 0 16v16z" fill="#fff" ' + O + '/>';
      case 'wizard': return '<path d="M26 44L60-8l34 52z" fill="' + c + '" ' + O + '/><rect x="22" y="40" width="76" height="9" rx="4" fill="' + c + '" ' + O + '/><circle cx="60" cy="20" r="4" fill="#ffc933"/>';
      case 'headband': return '<rect x="30" y="38" width="60" height="8" rx="4" fill="' + c + '" ' + O + '/>';
      case 'beret': return '<ellipse cx="62" cy="34" rx="36" ry="12" fill="' + c + '" ' + O + '/><circle cx="82" cy="24" r="3.5" fill="' + c + '" ' + O + '/>';
      case 'hardhat': return '<path d="M30 44c0-18 12-26 30-26s30 8 30 26z" fill="' + c + '" ' + O + '/><rect x="24" y="41" width="72" height="8" rx="4" fill="' + c + '" ' + O + '/><rect x="54" y="20" width="12" height="8" fill="' + c + '" ' + O + '/>';
      case 'turban': return '<path d="M32 46c-4-22 12-34 28-34s32 12 28 34z" fill="' + c + '" ' + O + '/><circle cx="60" cy="30" r="5" fill="#ffc933" ' + O + '/>';
      // shop-only headgear (lib/shop.js). Id 'horns' is kept so owned hats still match; the shop shows it as a flower crown.
      case 'horns': return '<path d="M34 40c-6-4-10-10-8-16 5 2 8 6 9 10z" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/><circle cx="40" cy="30" r="6" fill="' + c + '" ' + O + '/><circle cx="52" cy="26" r="6" fill="#ffc933" ' + O + '/><circle cx="64" cy="24" r="6" fill="#ff4d9d" ' + O + '/><circle cx="76" cy="26" r="6" fill="' + c + '" ' + O + '/><circle cx="88" cy="30" r="6" fill="#ffc933" ' + O + '/><path d="M30 40q30 10 60 0" fill="none" stroke="#43b97f" stroke-width="5" stroke-linecap="round"/>';
      case 'star': return '<path d="M60 4l7 15 16 2-12 11 3 16-14-8-14 8 3-16L37 21l16-2z" fill="' + c + '" ' + O + '/>';
      case 'leaf': return '<path d="M30 44c10-24 34-30 60-24-4 20-24 34-60 24z" fill="' + c + '" ' + O + '/>';
      default: return '';
    }
  }
  // the shop hats (ids and prices live in lib/shop.js; tests/coins.test.js keeps the two lists identical): a worn one replaces the person's own headgear
  var SHOP = { beanie: '#ff6b57', cap: '#3a86ff', headband: '#ff4d9d', chef: '#ffffff', beret: '#d8482b', hardhat: '#ffc933', leaf: '#43b97f', top: '#1f1b2d', wizard: '#7b5cff', horns: '#ff4d9d', star: '#ffc933', crown: '#ffc933' };
  // hair: 0 short, 1 long bob, 2 curly, 3 bun, 4 cropped, 5 side fringe
  function hairBack(style, c) {
    if (style === 1) return '<path d="M30 64c-4-26 10-38 30-38s34 12 30 38v26c-6 6-12 6-16 2H46c-4 4-10 4-16-2z" fill="' + c + '" ' + O + '/>';
    if (style === 2) return '<g fill="' + c + '" ' + O + '><circle cx="36" cy="46" r="10"/><circle cx="50" cy="36" r="11"/><circle cx="66" cy="34" r="11"/><circle cx="80" cy="40" r="10"/><circle cx="88" cy="54" r="8"/><circle cx="32" cy="58" r="7"/></g>';
    if (style === 3) return '<circle cx="60" cy="22" r="11" fill="' + c + '" ' + O + '/>';
    return '';
  }
  function hairFront(style, c) {
    if (style === 0) return '<path d="M33 60c-3-18 9-28 27-28s30 10 27 28c-4-8-10-13-27-13S37 52 33 60z" fill="' + c + '" ' + O + '/>';
    if (style === 1) return '<path d="M33 58c6-16 40-20 54 0-10-6-42-6-54 0z" fill="' + c + '" ' + O + '/>';
    if (style === 2) return '<path d="M36 50c4-10 14-14 24-14s20 4 24 14c-8-4-40-4-48 0z" fill="' + c + '" ' + O + '/>';
    if (style === 3) return '<path d="M33 58c-2-16 10-26 27-26s29 10 27 26c-4-8-10-12-27-12S37 50 33 58z" fill="' + c + '" ' + O + '/>';
    if (style === 4) return '<path d="M35 52c4-10 13-14 25-14s21 4 25 14c-6-3-12-4-25-4s-19 1-25 4z" fill="' + c + '" ' + O + '/>';
    return '<path d="M32 60c0-18 12-28 30-28 14 0 24 8 26 22-10-6-18-8-26-6-10 2-20 4-30 12z" fill="' + c + '" ' + O + '/>';
  }
  function config(key, name) {
    var idx = MAP[key];
    if (idx === undefined) idx = hash(key || name || '?') % 32;
    var w = WEAR[(idx * 5 + 3) % WEAR.length];
    return { s: (idx * 5 + 1) % SK.length, h: (idx * 7 + 2) % HC.length, sh: SH[(idx * 3) % SH.length], hat: w[0], hc: w[1],
      glasses: idx % 3 === 1 || idx % 7 === 0, open: idx % 2 === 1, style: (idx * 3 + (idx >> 3)) % 6 };
  }
  function svg(key, name, shopHat) {
    var c = config(key, name);
    if (shopHat && Object.prototype.hasOwnProperty.call(SHOP, shopHat)) { c.hat = shopHat; c.hc = SHOP[shopHat]; }
    var s = SK[c.s], hair = HC[c.h];
    // a worn hat covers the person's own hair; without one the hair shows
    var coverHair = !!c.hat;
    var back = coverHair ? '' : hairBack(c.style, hair);
    var front = coverHair ? '' : hairFront(c.style, hair);
    var ears = '<ellipse cx="33" cy="68" rx="5" ry="7" fill="' + s + '" ' + O + '/><ellipse cx="87" cy="68" rx="5" ry="7" fill="' + s + '" ' + O + '/>';
    var brows = '<path d="M40 56q6-4 12 0M68 56q6-4 12 0" fill="none" stroke="' + INK + '" stroke-width="3" stroke-linecap="round"/>';
    var eyes = '<ellipse cx="46" cy="65" rx="3.6" ry="4.2" fill="' + INK + '"/><ellipse cx="74" cy="65" rx="3.6" ry="4.2" fill="' + INK + '"/>' +
      '<circle cx="47.3" cy="63.6" r="1.2" fill="#fff"/><circle cx="75.3" cy="63.6" r="1.2" fill="#fff"/>';
    var nose = '<path d="M60 70q-3 6 1 8" fill="none" stroke="' + INK + '" stroke-width="2.6" stroke-linecap="round"/>';
    var mouth = c.open
      ? '<path d="M50 82q10 9 20 0z" fill="#8a3a3f" ' + O + '/>'
      : '<path d="M50 82q10 7 20 0" fill="none" stroke="' + INK + '" stroke-width="3.2" stroke-linecap="round"/>';
    var cheeks = '<circle cx="40" cy="78" r="4.6" fill="#ff7b7b" opacity=".3"/><circle cx="80" cy="78" r="4.6" fill="#ff7b7b" opacity=".3"/>';
    var gl = c.glasses ? '<g fill="rgba(255,255,255,.45)" stroke="' + INK + '" stroke-width="3"><circle cx="46" cy="65" r="9.5"/><circle cx="74" cy="65" r="9.5"/><path d="M55.5 65h9"/></g>' : '';
    var headgear = hat(c.hat, c.hc);
    return '<svg class="tvav" viewBox="0 -12 120 132" aria-hidden="true" focusable="false">' + back +
      '<path d="M10 132c0-24 20-32 50-32s50 8 50 32z" fill="' + c.sh + '" ' + O + '/>' +
      '<path d="M50 92h20v14c-4 4-16 4-20 0z" fill="' + s + '" ' + O + '/>' +
      '<path d="M50 96l10 10 10-10" fill="#fff" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round" opacity=".9"/>' +
      ears + '<ellipse cx="60" cy="64" rx="28" ry="30" fill="' + s + '" ' + O + '/>' + front + brows + eyes + nose + mouth + cheeks + gl + headgear + '</svg>';
  }
  window.TvAvatars = { svg: svg, ids: IDS.slice(), shopHats: Object.keys(SHOP) };
})();
