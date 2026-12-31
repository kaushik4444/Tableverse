/* Tableverse players: turned peg dolls. Each part (body, outfit, head, hair, beard, glasses, hat) is a render made with the same camera
   (docs/redesign/README.md says how), so any mix of them stacks into one doll. The server still stores an emoji as the avatar id;
   this file turns that id (or, for a player without one, their name) into a doll.
   window.TvAvatars.svg(key, name, hat, outfit, move) returns an <svg> string (aria-hidden: the name is always written next to it). */
(function () {
  var SK = ['#f2cba4', '#dba577', '#ad6e44', '#7e4e30', '#f8ddc4', '#5e3a25'];
  var HC = ['#3a2418', '#8c4a22', '#f0be52', '#22202f', '#d0602a', '#e4e1dc', '#f07fa8', '#3c7be0'];
  var SH = ['#2ba597', '#e23a1e', '#1d4ed8', '#7a4fcf', '#f6b100', '#f48fb1', '#0f8a5a', '#f08030'];
  // the avatar ids the server offers; each id is a different person, picked by hand in PEOPLE
  var IDS = ['🧙','🧝','🧛','🧞','🦊','🐺','🦉','🐉','🦄','🐙','🐸','🦁','🐼','🐯','🦅','🐲','🦸','🦹','🦇','⚡','🔨','🦾','🤖','👽','🎬','🍿','🏹','💎','🧲','🌟','👑','🥷'];
  // One look per id, in the same order: skin, hair colour, hair style, shirt, glasses, beard, face. Then a hat, for the few who start with one.
  var PEOPLE = ['0000000', '1311001', '3324100', '4235001', '2343002', '1456021', '5361201', '0670003', '2387000', '3392010', '4506113', '1094330',
    '0487100', '5312002', '2323000 beret', '4151020', '3366001', '0245003', '1300010', '5374001', '0137000 beanie', '3352302', '4713100', '2301030',
    '1026000 cap', '5385000', '0520113', '4434001', '2397010', '3342100 headband', '1543001', '0251001'];
  // the little ones (lib/look.js, PETS): one picture for the body and one for the head, on the same doll, so hats and outfits fit. Name, then the colour of the body.
  var PETS = {
    'pet-penguin': ['Baby penguin', '#2C3350'],
    'pet-panda': ['Baby panda', '#24263A'],
    'pet-koala': ['Baby koala', '#7F8899'],
    'pet-bunny': ['Bunny', '#F2A9B4'],
    'pet-kitten': ['Kitten', '#F0A24A'],
    'pet-puppy': ['Puppy', '#8A5A34'],
    'pet-bear': ['Bear cub', '#8D5B36'],
    'pet-tiger': ['Tiger cub', '#F08A2C'],
    'pet-fox': ['Fox cub', '#E2622B'],
    'pet-owl': ['Owlet', '#8A6BB8'],
    'pet-frog': ['Little frog', '#5DB04B'],
    'pet-monkey': ['Baby monkey', '#7A4A2E'],
    'pet-drizzle': ['Drizzle, the little storm cloud', '#3E6FC4'],
    'pet-comet': ['Comet, the baby hero', '#5B2E83']
  };
  // bought in the Shop or won (lib/look.js, SPECIAL): drawn the same way
  var SPECIAL = {
    'pet-tinker': ['Tinker, the wind-up robot', '#5FA8A0'],
    'pet-stardust': ['Stardust, the night unicorn', '#3D4A8F'],
    'pet-aurora': ['Aurora, the snow fox', '#8FB7E8'],
    'pet-ember': ['Ember, the little dragon', '#C8402F'],
    'pet-maple': ['Maple, the red panda', '#B5482A'],
    'pet-goldmane': ['Goldmane, the lion king', '#D99A22']
  };
  function petOf(key) { return Object.prototype.hasOwnProperty.call(PETS, key) ? PETS[key] : Object.prototype.hasOwnProperty.call(SPECIAL, key) ? SPECIAL[key] : null; }
  var MAP = {};
  IDS.forEach(function (id, i) { MAP[id] = i; });
  function hash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  // the shop hats (ids and prices live in lib/shop.js; tests/coins.test.js keeps the two lists identical): a worn one replaces the doll's own hat.
  // Under any hat the doll wears the 'capd' version of its hair: only what shows below the brim (CAPD names the style to draw).
  var SHOP = ['beanie', 'cap', 'headband', 'chef', 'beret', 'hardhat', 'leaf', 'top', 'wizard', 'horns', 'star', 'crown', 'ears', 'antenna', 'feather', 'visor', 'horseshoe', 'bolt',
    'party', 'bowler', 'headphones', 'mushroom', 'propeller', 'pirate', 'viking', 'halo', 'catears', 'cowboy', 'cake', 'sunhat', 'graduate', 'antlers', 'jester', 'luckydie', 'unicorn', 'tiara'];
  var CAPD = [0, 1, 2, 3, 4, 0, 2, 4, 8, 0];
  // the shop outfits (lib/shop.js, ids 'wear-<name>'): one layer over the body, under the head
  var WEAR = ['stripes', 'bowtie', 'scarf', 'apron', 'dungarees', 'medal', 'raincoat', 'cape', 'tux', 'robe', 'sweater', 'sash', 'garland', 'shirt', 'dealer', 'space'];
  // the shop moves (ids 'move-<name>'): public/onebox.css plays the one named in data-move where the character is on show
  var MOVES = ['nod', 'hop', 'sway', 'jelly', 'twirl', 'float', 'flip', 'shuffle', 'peek'];
  function config(key, name) {
    var idx = MAP[key];
    if (idx === undefined) idx = hash(key || name || '?') % 32;
    var p = PEOPLE[idx].split(' ');
    return { parts: p[0].split('').map(Number), hat: p[1] || '' };
  }
  // A look is the base id, then ':' and seven digits (skin, hair colour, hair style, shirt, glasses, beard, face). lib/look.js checks it on the server.
  var LOOK_MAX = [6, 8, 10, 8, 4, 4, 4];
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
    return config(baseOf(key), '').parts;
  }
  function encodeLook(base, parts) {
    if (!Array.isArray(parts) || parts.length !== 7) return null;
    for (var j = 0; j < 7; j++) if (!(parts[j] >= 0 && parts[j] < LOOK_MAX[j] && parts[j] % 1 === 0)) return null;
    return base + ':' + parts.join('');
  }
  function layer(name) { return '<image href="/pegs/' + name + '.webp" width="288" height="360"/>'; }
  function svg(key, name, shopHat, outfit, move) {
    var m = /^move-/.test(move || '') && MOVES.indexOf(move.slice(5)) >= 0 ? move.slice(5) : '';
    var wear = /^wear-/.test(outfit || '') && WEAR.indexOf(outfit.slice(5)) >= 0 ? outfit : '';
    var look = splitLook(key), c = config(baseOf(key), name), p = look ? look.parts : c.parts;
    var pet = petOf(baseOf(key)), hat = SHOP.indexOf(shopHat) >= 0 ? shopHat : pet ? '' : c.hat;
    var head = '<svg class="tvav"' + (m ? ' data-move="' + m + '"' : '') + ' viewBox="56 78 176 250" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">' + layer('shadow');
    if (pet) return head + layer(baseOf(key) + '-body') + (wear ? layer(wear) : '') + layer('neck') + layer(baseOf(key)) + (hat ? layer('hat-' + hat) : '') + '</svg>';
    // the view box is the doll without a hat: hats rise above it (.tvav has overflow: visible), so every doll keeps the same head size
    return head + layer('body' + p[3]) + (wear ? layer(wear) : '') + layer('neck') + layer('head' + p[0]) + layer('face' + p[6]) + (p[5] ? layer('beard' + p[5] + p[1]) : '') +
      layer(hat ? 'capd' + CAPD[p[2]] + p[1] : 'hair' + p[2] + p[1]) + (p[4] ? layer('glasses' + p[4]) : '') + (hat ? layer('hat-' + hat) : '') + '</svg>';
  }
  /** The lacquer colour of a doll's body: the table takes it on that player's turn. */
  function colourOf(key, name) { var pet = petOf(baseOf(key)); if (pet) return pet[1]; var l = splitLook(key); return SH[(l ? l.parts : config(baseOf(key), name).parts)[3]]; }
  window.TvAvatars = { moves: MOVES.map(function (n) { return 'move-' + n; }), svg: svg, colourOf: colourOf, ids: IDS.concat(Object.keys(PETS), Object.keys(SPECIAL)), pets: Object.keys(PETS), special: Object.keys(SPECIAL), nameOf: function (key) { var pet = petOf(baseOf(key)); return pet ? pet[0] : 'Character ' + baseOf(key); }, shopHats: SHOP.slice(), outfits: WEAR.map(function (n) { return 'wear-' + n; }), baseOf: baseOf, lookOf: lookOf, encodeLook: encodeLook, lookMax: LOOK_MAX.slice(), skins: SK.slice(), hairs: HC.slice(), shirts: SH.slice() };
})();
