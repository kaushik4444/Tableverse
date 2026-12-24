/* Tableverse avatars: original illustrated characters, drawn in code. The server still stores the same emoji as the player's avatar
   id; this file turns that id (or, for a player without one, their name) into a character with a face, hair and headgear that goes
   with it. window.TvAvatars.svg(key, name) returns an <svg> string (aria-hidden: the name is always written next to it). */
(function () {
  var SK = ['#f2c9a0', '#d9a273', '#a8693f', '#7a4a2b', '#f6d7b8', '#5b3720'];
  var HC = ['#2b1b12', '#7a3b12', '#e8b94a', '#1f1b2d', '#a0522d', '#d9d9d9'];
  var SH = ['#2bb5a4', '#d8482b', '#3a86ff', '#7b5cff', '#e2b04a', '#ff4d9d', '#43b97f', '#ff8a3d'];
  var INK = '#1f1b2d';
  // the avatar ids the server offers; each id is a different person: skin, hair, shirt, headgear, glasses and mouth are dealt from its position
  var IDS = ['🧙','🧝','🧛','🧞','🦊','🐺','🦉','🐉','🦄','🐙','🐸','🦁','🐼','🐯','🦅','🐲','🦸','🦹','🦇','⚡','🔨','🦾','🤖','👽','🎬','🍿','🏹','💎','🧲','🌟','👑','🥷'];
  var HATS = [['', ''], ['beanie', '#ff6b57'], ['', ''], ['cap', '#3a86ff'], ['', ''], ['beret', '#d8482b'], ['', ''], ['headband', '#ff4d9d'],
    ['', ''], ['cap', '#2bb5a4'], ['', ''], ['beanie', '#7b5cff'], ['', ''], ['beanie', '#e2b04a'], ['', ''], ['headband', '#3a86ff']];
  var MAP = {};
  IDS.forEach(function (id, i) { MAP[id] = i; });
  function hash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function hat(kind, c) {
    var o = 'stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"';
    switch (kind) {
      case 'beanie': return '<path d="M28 48c0-24 14-34 32-34s32 10 32 34z" fill="' + c + '" ' + o + '/><rect x="26" y="42" width="68" height="12" rx="5" fill="' + c + '" ' + o + '/><circle cx="60" cy="12" r="6" fill="#fff" ' + o + '/>';
      case 'cap': return '<path d="M28 48c0-24 14-30 32-30s32 6 32 30z" fill="' + c + '" ' + o + '/><path d="M58 46h50c4 0 4 8 0 8H58z" fill="' + c + '" ' + o + '/>';
      case 'top': return '<rect x="36" y="-4" width="48" height="44" rx="4" fill="' + c + '"/><rect x="36" y="22" width="48" height="8" fill="#ff4d9d"/><rect x="24" y="38" width="72" height="9" rx="4" fill="' + c + '"/>';
      case 'crown': return '<path d="M32 46l-4-28 20 14 12-18 12 18 20-14-4 28z" fill="' + c + '" ' + o + '/>';
      case 'chef': return '<path d="M34 44V26c-10-2-12-18 2-20 4-8 18-8 22-2 6-6 20-4 22 4 12 2 12 16 0 18v18z" fill="#fff" ' + o + '/>';
      case 'wizard': return '<path d="M24 48L58 -8l34 56z" fill="' + c + '" ' + o + '/><rect x="20" y="42" width="80" height="10" rx="5" fill="' + c + '" ' + o + '/><circle cx="58" cy="26" r="4" fill="#ffc933"/>';
      case 'ears': return '<path d="M30 46l-4-28 22 14zM90 46l4-28-22 14z" fill="' + c + '" ' + o + '/><rect x="30" y="42" width="60" height="8" rx="4" fill="' + c + '" ' + o + '/>';
      // shop-only headgear (lib/shop.js). Id 'horns' is kept so owned hats still match; the shop shows it as a flower crown.
      case 'horns': return '<path d="M34 40c-6-4-10-10-8-16 5 2 8 6 9 10z" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/><circle cx="40" cy="30" r="6" fill="' + c + '" ' + o + '/><circle cx="52" cy="26" r="6" fill="#ffc933" ' + o + '/><circle cx="64" cy="24" r="6" fill="#ff4d9d" ' + o + '/><circle cx="76" cy="26" r="6" fill="' + c + '" ' + o + '/><circle cx="88" cy="30" r="6" fill="#ffc933" ' + o + '/><path d="M30 40q30 10 60 0" fill="none" stroke="#43b97f" stroke-width="5" stroke-linecap="round"/>';
      case 'unicorn': return '<path d="M52 36L60 -4l8 40z" fill="' + c + '" ' + o + '/><path d="M32 46l-2-14 14 8zM88 46l2-14-14 8z" fill="#fff" ' + o + '/>';
      case 'mane': return '<path d="M26 70c-6-28 6-52 34-52s40 24 34 52c-6-10-10-24-34-24S32 60 26 70z" fill="' + c + '" ' + o + '/>';
      case 'headband': return '<rect x="30" y="38" width="60" height="9" rx="4" fill="' + c + '" ' + o + '/><path d="M90 40l12 -6-2 14z" fill="' + c + '" ' + o + '/>';
      case 'mask': return '<path d="M32 62q28-14 56 0v8q-28 -8-56 0z" fill="' + c + '" ' + o + '/>';
      case 'bolt': return '<path d="M66 8L44 38h14l-6 20 24-30H62z" fill="' + c + '" ' + o + '/>';
      case 'hardhat': return '<path d="M28 48c0-22 12-30 32-30s32 8 32 30z" fill="' + c + '" ' + o + '/><rect x="22" y="44" width="76" height="9" rx="4" fill="' + c + '" ' + o + '/><rect x="54" y="16" width="12" height="12" fill="' + c + '" ' + o + '/>';
      case 'visor': return '<rect x="30" y="56" width="60" height="14" rx="7" fill="' + c + '" ' + o + '/><rect x="38" y="60" width="44" height="6" rx="3" fill="#6fd3ff"/>';
      case 'antenna': return '<path d="M60 36V10" stroke="' + INK + '" stroke-width="4"/><circle cx="60" cy="8" r="6" fill="' + c + '" ' + o + '/>';
      case 'beret': return '<ellipse cx="62" cy="34" rx="38" ry="14" fill="' + c + '" ' + o + '/><circle cx="82" cy="20" r="4" fill="' + c + '" ' + o + '/>';
      case 'popcorn': return '<path d="M32 46h56l-6-22H38z" fill="#fff" ' + o + '/><path d="M42 46l-2-22M54 46l-1-22M66 46l1-22M78 46l2-22" stroke="' + c + '" stroke-width="5"/><circle cx="42" cy="18" r="8" fill="#fff6c9" ' + o + '/><circle cx="58" cy="14" r="8" fill="#fff6c9" ' + o + '/><circle cx="74" cy="18" r="8" fill="#fff6c9" ' + o + '/>';
      case 'feather': return '<rect x="30" y="40" width="60" height="9" rx="4" fill="' + c + '" ' + o + '/><path d="M82 40c8-14 18-18 22-26-12 2-26 12-26 26z" fill="#ff8a3d" ' + o + '/>';
      case 'gem': return '<path d="M48 40l6-14h12l6 14-12 12z" fill="' + c + '" ' + o + '/>';
      case 'horseshoe': return '<path d="M42 48V30a18 18 0 0136 0v18" fill="none" stroke="' + c + '" stroke-width="10"/><path d="M42 48V30a18 18 0 0136 0v18" fill="none" stroke="' + INK + '" stroke-width="3"/>';
      case 'star': return '<path d="M60 4l7 15 16 2-12 11 3 16-14-8-14 8 3-16L37 21l16-2z" fill="' + c + '" ' + o + '/>';
      case 'ninja': return '<path d="M28 50c0-24 12-34 32-34s32 10 32 34z" fill="' + c + '" ' + o + '/><rect x="32" y="46" width="56" height="18" rx="6" fill="' + c + '" ' + o + '/><rect x="38" y="50" width="44" height="9" rx="4" fill="' + SK[0] + '"/>';
      case 'leaf': return '<path d="M30 44c10-24 34-30 60-24-4 20-24 34-60 24z" fill="' + c + '" ' + o + '/>';
      case 'turban': return '<path d="M30 48c-4-26 14-38 30-38s34 12 30 38z" fill="' + c + '" ' + o + '/><circle cx="60" cy="32" r="6" fill="#ffc933" ' + o + '/>';
      case 'tuft': return '<path d="M34 46l-8-22 20 10zM86 46l8-22-20 10z" fill="' + c + '" ' + o + '/>';
      case 'bulge': return '<circle cx="42" cy="40" r="12" fill="' + c + '" ' + o + '/><circle cx="78" cy="40" r="12" fill="' + c + '" ' + o + '/>';
      case 'slick': return '<path d="M30 52c-2-26 12-36 30-36s32 10 30 36c-6-14-16-18-30-18S36 38 30 52z" fill="' + c + '" ' + o + '/>';
      default: return '';
    }
  }
  // the shop hats (ids and prices live in lib/shop.js; tests/coins.test.js keeps the two lists identical): a worn one replaces the character's own headgear
  var SHOP = { beanie: '#ff6b57', cap: '#3a86ff', headband: '#ff4d9d', chef: '#ffffff', beret: '#d8482b', hardhat: '#ffc933', leaf: '#43b97f', top: '#1f1b2d', wizard: '#7b5cff', horns: '#ff4d9d', star: '#ffc933', crown: '#ffc933', ears: '#ff8fb1', antenna: '#43b97f', feather: '#7b5cff', visor: '#3a86ff', horseshoe: '#c9c9c9', bolt: '#ffc933' };
  function config(key, name) {
    var idx = MAP[key];
    if (idx === undefined) idx = hash(key || name || '?') % 32;
    var hh = HATS[(idx * 5 + 3) % HATS.length];
    var style = (idx * 3 + (idx >> 3)) % 6;
    return { s: (idx * 5 + 1) % 6, h: (idx * 7 + 2) % 6, sh: SH[(idx * 3) % SH.length], hat: hh[0], hc: hh[1], glasses: idx % 3 === 1 || idx % 7 === 0,
      open: idx % 3 === 0, style: style, beard: style !== 1 && style !== 3 && (idx % 5 === 2 || idx % 8 === 5), brows: idx % 4 };
  }
  // A look is the base id, then ':' and seven digits (skin, hair, hair style, shirt, glasses, beard, open mouth). lib/look.js checks it on the server.
  var LOOK_MAX = [6, 6, 6, 8, 2, 2, 2];
  function splitLook(key) {
    var s = String(key || ''), i = s.indexOf(':');
    if (i < 0) return null;
    var d = s.slice(i + 1);
    if (!/^\d{7}$/.test(d)) return null;
    var p = d.split('').map(Number);
    for (var j = 0; j < 7; j++) if (p[j] >= LOOK_MAX[j]) return null;
    return { base: s.slice(0, i), parts: p };
  }
  function baseOf(key) { var l = splitLook(key); return l ? l.base : String(key || '').split(':')[0]; }
  function lookOf(key) {
    var l = splitLook(key);
    if (l) return l.parts.slice();
    var c = config(baseOf(key), '');
    return [c.s, c.h, c.style, SH.indexOf(c.sh), c.glasses ? 1 : 0, c.beard ? 1 : 0, c.open ? 1 : 0];
  }
  function encodeLook(base, parts) {
    if (!Array.isArray(parts) || parts.length !== 7) return null;
    for (var j = 0; j < 7; j++) if (!(parts[j] >= 0 && parts[j] < LOOK_MAX[j] && parts[j] % 1 === 0)) return null;
    return base + ':' + parts.join('');
  }
  function svg(key, name, shopHat) {
    var look = splitLook(key);
    var c = config(baseOf(key), name);
    if (look) { var p = look.parts; c.s = p[0]; c.h = p[1]; c.style = p[2]; c.sh = SH[p[3]]; c.glasses = !!p[4]; c.beard = !!p[5]; c.open = !!p[6]; }
    if (shopHat && Object.prototype.hasOwnProperty.call(SHOP, shopHat)) { c.hat = shopHat; c.hc = SHOP[shopHat]; }
    var s = SK[c.s], hair = HC[c.h], brow = c.h === 5 ? '#8a8a8a' : hair;
    var O = 'stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"';
    var fringe = '<path d="M30 56c-3-26 10-39 30-39s33 11 30 39c-3-9-6-14-12-18-10 5-26 6-38 1-6 4-8 10-10 17z" fill="' + hair + '" ' + O + '/>';
    var front = {
      0: fringe,
      1: fringe,
      2: '<g fill="' + hair + '" ' + O + '><circle cx="36" cy="46" r="12"/><circle cx="46" cy="33" r="13"/><circle cx="62" cy="29" r="14"/><circle cx="78" cy="35" r="13"/><circle cx="86" cy="50" r="11"/></g>',
      3: fringe,
      // the bun sits above the head; a worn hat that covers the top would let it poke through, so only a headband or no hat keeps it
      4: fringe + (c.hat && c.hat !== 'headband' ? '' : '<circle cx="60" cy="16" r="10" fill="' + hair + '" ' + O + '/>'),
      5: '<path d="M31 54c-1-20 11-30 29-30s30 10 29 30c-6-9-14-13-29-13S37 45 31 54z" fill="' + hair + '" ' + O + '/>'
    }[c.style];
    var back = c.style === 1 ? '<path d="M27 68C23 34 40 19 60 19s37 15 33 49l3 30c-8 3-15-1-17-10V70H41v18c-2 9-9 13-17 10z" fill="' + hair + '" ' + O + '/>'
      : c.style === 3 ? '<path d="M28 74C24 36 40 19 60 19s36 17 32 55c0 8-4 12-9 13V68H37v19c-5-1-9-5-9-13z" fill="' + hair + '" ' + O + '/>' : '';
    var teeth = c.open ? '<path d="M49 80q11 14 22 0z" fill="#7a1f2b" stroke="' + INK + '" stroke-width="3.2" stroke-linejoin="round"/><path d="M51 81.2h18q-2 3.6-9 3.8t-9-3.8z" fill="#fff"/>'
      : '<path d="M51 82q9 6 18 0" fill="none" stroke="#6b2d28" stroke-width="3.4" stroke-linecap="round"/>';
    var beard = c.beard ? '<path d="M32 72c0 22 12 31 28 31s28-9 28-31c-3 9-10 12-14 12-6-4-22-4-28 0-4 0-11-3-14-12z" fill="' + hair + '" ' + O + '/><path d="M49 79q11-5 22 0q-5 4-11 2q-6 2-11-2z" fill="' + hair + '"/>' : '';
    var gl = c.glasses ? '<g fill="rgba(255,255,255,.35)" stroke="' + INK + '" stroke-width="3.2"><circle cx="48" cy="65" r="10.5"/><circle cx="72" cy="65" r="10.5"/><path d="M58.5 64h3"/></g>' : '';
    var eye = function (x) { return '<ellipse cx="' + x + '" cy="65" rx="5.2" ry="5.8" fill="#fff" stroke="' + INK + '" stroke-width="2.4"/><circle cx="' + x + '" cy="65.5" r="3.3" fill="#3b2418"/><circle cx="' + (x + 1.3) + '" cy="64" r="1.1" fill="#fff"/>'; };
    var tilt = c.brows === 1 ? 1.5 : c.brows === 2 ? -0.5 : 0; // soft, relaxed brows; none slanted down towards the nose
    var brows = '<path d="M40 ' + (55.5 - tilt) + 'q8-4.5 15 -' + (0.5 + tilt) + '" fill="none" stroke="' + brow + '" stroke-width="3.6" stroke-linecap="round"/><path d="M65 ' + (55 - tilt) + 'q8-4.5 15 ' + (0.5 + tilt) + '" fill="none" stroke="' + brow + '" stroke-width="3.6" stroke-linecap="round"/>';
    var ears = '<ellipse cx="30" cy="68" rx="5.5" ry="7.5" fill="' + s + '" stroke="' + INK + '" stroke-width="3.5"/><ellipse cx="90" cy="68" rx="5.5" ry="7.5" fill="' + s + '" stroke="' + INK + '" stroke-width="3.5"/>';
    var head = c.hat === 'mane' ? '' : hat(c.hat, c.hc);
    return '<svg class="tvav" viewBox="0 -12 120 132" aria-hidden="true" focusable="false">' + back +
      '<path d="M8 132c0-26 22-34 52-34s52 8 52 34z" fill="' + c.sh + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<rect x="48" y="84" width="24" height="18" fill="' + s + '" stroke="' + INK + '" stroke-width="4"/>' + ears +
      '<ellipse cx="60" cy="66" rx="30" ry="32" fill="' + s + '" stroke="' + INK + '" stroke-width="4"/>' + front +
      brows + eye(48) + eye(72) +
      '<path d="M60 67q-3.5 8-.5 10.5q2.5 1.5 5.5-.5" fill="none" stroke="' + INK + '" stroke-opacity=".45" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="40" cy="77" r="5" fill="#ff8a7a" opacity=".28"/><circle cx="80" cy="77" r="5" fill="#ff8a7a" opacity=".28"/>' + beard + teeth + gl + head + '</svg>';
  }
  window.TvAvatars = { svg: svg, ids: IDS.slice(), shopHats: Object.keys(SHOP), baseOf: baseOf, lookOf: lookOf, encodeLook: encodeLook, lookMax: LOOK_MAX.slice(), skins: SK.slice(), hairs: HC.slice(), shirts: SH.slice() };
})();
