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
  var HATS = [['', ''], ['beanie', '#ff6b57'], ['cap', '#3a86ff'], ['top', '#1f1b2d'], ['crown', '#ffc933'], ['chef', '#ffffff'], ['ears', '#ff4d9d'], ['headband', '#ff4d9d'],
    ['beret', '#d8482b'], ['', ''], ['cap', '#2bb5a4'], ['beanie', '#7b5cff'], ['hardhat', '#ffc933'], ['feather', '#2bb5a4'], ['', ''], ['beanie', '#e2b04a']];
  var MAP = {};
  IDS.forEach(function (id, i) { MAP[id] = i; });
  var PLAIN = [['cap', '#3a86ff'], ['beanie', '#ff6b57'], ['chef', '#ffffff'], ['top', '#1f1b2d'], ['headband', '#ff4d9d'], ['', ''], ['', ''], ['cap', '#2bb5a4']];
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
      case 'horns': return '<path d="M36 44c-10-4-14-18-8-28 4 10 10 14 18 14zM84 44c10-4 14-18 8-28-4 10-10 14-18 14z" fill="' + c + '" ' + o + '/>';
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
  var SHOP = { beanie: '#ff6b57', cap: '#3a86ff', headband: '#ff4d9d', chef: '#ffffff', beret: '#d8482b', hardhat: '#ffc933', leaf: '#43b97f', top: '#1f1b2d', wizard: '#7b5cff', horns: '#d8482b', star: '#ffc933', crown: '#ffc933' };
  function config(key, name) {
    var idx = MAP[key];
    if (idx === undefined) idx = hash(key || name || '?') % 32;
    var hh = HATS[(idx * 5 + 3) % HATS.length];
    return { s: (idx * 5 + 1) % 6, h: (idx * 7 + 2) % 6, sh: SH[(idx * 3) % SH.length], hat: hh[0], hc: hh[1], glasses: idx % 3 === 1 || idx % 7 === 0, open: idx % 2 === 1, style: (idx * 3 + (idx >> 3)) % 3 };
  }
  function svg(key, name, shopHat) {
    var c = config(key, name);
    if (shopHat && Object.prototype.hasOwnProperty.call(SHOP, shopHat)) { c.hat = shopHat; c.hc = SHOP[shopHat]; }
    var s = SK[c.s], hair = HC[c.h], bareHair = !c.hat || c.hat === 'ears' || c.hat === 'horns' || c.hat === 'unicorn' || c.hat === 'bulge' || c.hat === 'bolt' || c.hat === 'gem' || c.hat === 'star' || c.hat === 'antenna' || c.hat === 'tuft' || c.hat === 'popcorn' || c.hat === 'feather' || c.hat === 'horseshoe' || c.hat === 'visor' || c.hat === 'mask';
    var O = 'stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"';
    var shortH = '<path d="M30 52c-2-24 12-34 30-34s32 10 30 34c-4-12-12-16-30-16s-26 4-30 16z" fill="' + hair + '" ' + O + '/>';
    var curlyH = '<g fill="' + hair + '" ' + O + '><circle cx="36" cy="44" r="12"/><circle cx="48" cy="32" r="13"/><circle cx="64" cy="30" r="13"/><circle cx="78" cy="38" r="13"/><circle cx="85" cy="52" r="10"/></g>';
    var longBack = c.style === 1 ? '<path d="M27 66C23 34 40 20 60 20s37 14 33 46l3 30c-8 3-15-1-17-10V70H41v26c-2 9-9 13-17 10z" fill="' + hair + '" ' + O + '/>' : '';
    var hairP = bareHair && c.hat !== 'mane' ? (c.style === 2 ? curlyH : shortH) : '';
    var mouth = c.open ? '<path d="M48 80q12 14 24 0z" fill="#7a1f2b" stroke="' + INK + '" stroke-width="3.5" stroke-linejoin="round"/>' : '<path d="M50 82q10 7 20 0" fill="none" stroke="' + INK + '" stroke-width="3.5" stroke-linecap="round"/>';
    var gl = c.glasses ? '<g fill="rgba(255,255,255,.6)" stroke="' + INK + '" stroke-width="3.5"><circle cx="46" cy="66" r="10"/><circle cx="74" cy="66" r="10"/><path d="M56 66h8"/></g>' : '';
    var behind = c.hat === 'mane' ? hat('mane', c.hc) : '';
    var front = c.hat === 'mane' ? '' : hat(c.hat, c.hc);
    return '<svg class="tvav" viewBox="0 -12 120 132" aria-hidden="true" focusable="false">' + behind + longBack +
      '<path d="M8 132c0-26 22-34 52-34s52 8 52 34z" fill="' + c.sh + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<rect x="48" y="84" width="24" height="18" fill="' + s + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<ellipse cx="60" cy="66" rx="30" ry="32" fill="' + s + '" stroke="' + INK + '" stroke-width="4"/>' + hairP +
      '<circle cx="49" cy="66" r="3.4" fill="' + INK + '"/><circle cx="71" cy="66" r="3.4" fill="' + INK + '"/>' +
      '<circle cx="42" cy="76" r="5" fill="#ff7b7b" opacity=".45"/><circle cx="78" cy="76" r="5" fill="#ff7b7b" opacity=".45"/>' + mouth + gl + front + '</svg>';
  }
  window.TvAvatars = { svg: svg, ids: IDS.slice(), shopHats: Object.keys(SHOP) };
})();
