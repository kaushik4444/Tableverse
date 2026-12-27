/* Tableverse players: turned peg dolls. Each part (body, outfit, head, hair, beard, glasses, hat) is a render made with the same camera
   (docs/redesign/README.md says how), so any mix of them stacks into one doll. The server still stores an emoji as the avatar id;
   this file turns that id (or, for a player without one, their name) into a doll.
   window.TvAvatars.svg(key, name, hat, outfit) returns an <svg> string (aria-hidden: the name is always written next to it). */
(function () {
  var SK = ['#f0c9a0', '#d9a273', '#a8693f', '#7a4a2b', '#f6d9bd', '#5b3720'];
  var HC = ['#2b1b12', '#8a3f16', '#e9b646', '#1f1b2d', '#b4562c', '#dadada'];
  var SH = ['#2ba597', '#e23a1e', '#1d4ed8', '#7a4fcf', '#f6b100', '#f48fb1', '#0f8a5a', '#f08030'];
  // the avatar ids the server offers; each id is a different person: skin, hair, shirt, hat, glasses and mouth are dealt from its position
  var IDS = ['🧙','🧝','🧛','🧞','🦊','🐺','🦉','🐉','🦄','🐙','🐸','🦁','🐼','🐯','🦅','🐲','🦸','🦹','🦇','⚡','🔨','🦾','🤖','👽','🎬','🍿','🏹','💎','🧲','🌟','👑','🥷'];
  var HATS = [['', ''], ['beanie', '#ff6b57'], ['', ''], ['cap', '#3a86ff'], ['', ''], ['beret', '#d8482b'], ['', ''], ['headband', '#ff4d9d'],
    ['', ''], ['cap', '#2bb5a4'], ['', ''], ['beanie', '#7b5cff'], ['', ''], ['beanie', '#e2b04a'], ['', ''], ['headband', '#3a86ff']];
  var MAP = {};
  IDS.forEach(function (id, i) { MAP[id] = i; });
  function hash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  // the shop hats (ids and prices live in lib/shop.js; tests/coins.test.js keeps the two lists identical): a worn one replaces the doll's own hat.
  // 'over' hats cover the crown, so tall hair is swapped for short hair under them; 'band' hats sit on top of it.
  var SHOP = { beanie: 'over', cap: 'over', headband: 'band', chef: 'over', beret: 'over', hardhat: 'over', leaf: 'over', top: 'over', wizard: 'over', horns: 'band', star: 'band', crown: 'band', ears: 'band', antenna: 'over', feather: 'band', visor: 'over', horseshoe: 'band', bolt: 'band',
    party: 'band', bowler: 'over', headphones: 'band', mushroom: 'over', propeller: 'over', pirate: 'over', viking: 'over', halo: 'band' };
  // the shop outfits (lib/shop.js, ids 'wear-<name>'): one layer over the body, under the head
  var WEAR = ['stripes', 'bowtie', 'scarf', 'apron', 'dungarees', 'medal', 'raincoat', 'cape', 'tux', 'robe'];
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
  function layer(name) { return '<image href="/pegs/' + name + '.webp" width="288" height="360"/>'; }
  function svg(key, name, shopHat, outfit) {
    var wear = /^wear-/.test(outfit || '') && WEAR.indexOf(outfit.slice(5)) >= 0 ? outfit : '';
    var look = splitLook(key);
    var c = config(baseOf(key), name);
    if (look) { var p = look.parts; c.s = p[0]; c.h = p[1]; c.style = p[2]; c.sh = SH[p[3]]; c.glasses = !!p[4]; c.beard = !!p[5]; c.open = !!p[6]; }
    if (shopHat && Object.prototype.hasOwnProperty.call(SHOP, shopHat)) c.hat = shopHat;
    var fit = SHOP[c.hat], style = c.style;
    if (fit === 'over' && (style === 2 || style === 4 || style === 5)) style = 0;
    if (fit === 'band' && style === 4) style = 0;
    // the view box is the doll without a hat: hats rise above it (.tvav has overflow: visible), so every doll keeps the same head size
    return '<svg class="tvav" viewBox="56 84 176 268" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">' + layer('shadow') +
      layer('body' + SH.indexOf(c.sh)) + (wear ? layer(wear) : '') + layer('head' + c.s) + layer('face' + (c.open ? 1 : 0)) + (c.beard ? layer('beard' + c.h) : '') + layer('hair' + style + c.h) +
      (c.glasses ? layer('glasses') : '') + (c.hat ? layer('hat-' + c.hat) : '') + '</svg>';
  }
  /** The lacquer colour of a doll's body: the table takes it on that player's turn. */
  function colourOf(key, name) { var l = splitLook(key); return l ? SH[l.parts[3]] : config(baseOf(key), name).sh; }
  window.TvAvatars = { svg: svg, colourOf: colourOf, ids: IDS.slice(), shopHats: Object.keys(SHOP), outfits: WEAR.map(function (n) { return 'wear-' + n; }), baseOf: baseOf, lookOf: lookOf, encodeLook: encodeLook, lookMax: LOOK_MAX.slice(), skins: SK.slice(), hairs: HC.slice(), shirts: SH.slice() };
})();
