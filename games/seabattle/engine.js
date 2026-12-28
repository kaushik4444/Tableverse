'use strict';
const { choose, skillOf, slips, pickOne } = require('../botSkill');
const pacing = require('../pacing');
/**
 * Sea Battle (two players), rules only: no sockets, no timers.
 *
 * Each player has a 10 x 10 sea and a fleet of five ships: a carrier that is 6 squares long and 2 rows wide, and ships of 4, 3, 3
 * and 2 squares, one row wide. In the placing phase every player puts
 * their ships on their own sea, by hand or with Random, and marks themselves ready. When both are ready, the first player
 * fires. Players take turns firing at one square of the other sea. A hit or a sinking keeps the turn, so the shooter fires again;
 * a miss passes it. A hit or a miss is public; a ship that is hit on every
 * square is sunk, and its squares are shown to everyone. The first player to sink every enemy ship wins. Ships never touch,
 * including at corners, and nobody sees the other fleet.
 *
 * Two options change the shooting. Salvo: a turn is one shot for each ship the shooter still has afloat, chosen together and fired at
 * once, and the turn then always passes. Scout plane: once a game, on your turn and before you fire, you may fly over a 3 x 3 area and
 * learn how many of its squares hold a ship. Where it flew is public; the number is only ever sent to the player who flew it.
 *
 * Cells are numbered r * 10 + c. Shots are stored per target sea: 'miss', 'hit' or 'sunk' (a sunk ship's squares are 'sunk').
 * A setup is one entry per ship, in LENGTHS order: null (not placed yet) or { r, c, vertical }. (r, c) is the top-left square.
 * A horizontal ship is LENGTHS[i] squares across and WIDTHS[i] rows deep; a vertical one is LENGTHS[i] down and WIDTHS[i] wide.
 */

const N = 10;
const LENGTHS = [6, 4, 3, 3, 2];
const WIDTHS = [2, 1, 1, 1, 1]; // the carrier is two rows deep (2 x 6); the others are one row
const CELLS = N * N;
// the time between a bot's shots: long enough to read the last shot before the next one
const PACE_MS = { slow: 4000, normal: 3000, quick: 2000 };
// how long the clients take to show a salvo landing, shell by shell (public/games/seabattle.js), before a bot may answer
const SALVO_MS = { flight: 900, each: 260 };

const neighbours = (k) => {
  const r = Math.floor(k / N), c = k % N, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr, cc = c + dc;
    if ((dr || dc) && rr >= 0 && rr < N && cc >= 0 && cc < N) out.push(rr * N + cc);
  }
  return out;
};

/** The squares of a ship of `len` long and `wide` deep at p, row by row. */
const shipCells = (len, p, wide = 1) => {
  const rows = p.vertical ? len : wide, cols = p.vertical ? wide : len;
  const out = [];
  for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) out.push((p.r + dr) * N + p.c + dc);
  return out;
};
const inside = (len, p, wide = 1) => Number.isInteger(p.r) && Number.isInteger(p.c) && p.r >= 0 && p.c >= 0
  && p.r + (p.vertical ? len : wide) <= N && p.c + (p.vertical ? wide : len) <= N;

/** Checks a whole setup (one entry per ship; null entries are not placed yet). Returns the placed ships' cells, or null. */
function checkSetup(setup) {
  if (!Array.isArray(setup) || setup.length !== LENGTHS.length) return null;
  const taken = new Set();
  const cellsOf = [];
  for (let i = 0; i < LENGTHS.length; i++) {
    const p = setup[i];
    if (p === null || p === undefined) { cellsOf.push(null); continue; }
    if (typeof p !== 'object' || typeof p.vertical !== 'boolean' || !inside(LENGTHS[i], p, WIDTHS[i])) return null;
    const cells = shipCells(LENGTHS[i], p, WIDTHS[i]);
    if (cells.some((k) => taken.has(k) || neighbours(k).some((n) => taken.has(n)))) return null;
    cells.forEach((k) => taken.add(k));
    cellsOf.push(cells);
  }
  return cellsOf;
}

/** Candidate placements for one ship that do not touch the ships already placed. */
function candidatesFor(len, wide, taken) {
  const out = [];
  for (const vertical of [false, true]) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const p = { r, c, vertical };
      if (!inside(len, p, wide)) continue;
      const cells = shipCells(len, p, wide);
      if (cells.some((k) => taken.has(k) || neighbours(k).some((n) => taken.has(n)))) continue;
      out.push({ p, cells });
    }
  }
  return out;
}

/**
 * A realistic random fleet: ships are spread over the whole sea rather than bunched up. Each ship is put where it is as far
 * from the others as a sample of the open squares allows, with a random pick among the best. A rare dead end starts again.
 */
function randomSetup(rng) {
  for (;;) {
    const taken = new Set();
    const centres = [];
    const setup = [];
    let ok = true;
    for (let i = 0; i < LENGTHS.length; i++) {
      const options = candidatesFor(LENGTHS[i], WIDTHS[i], taken);
      if (!options.length) { ok = false; break; }
      const sample = [];
      for (let i = 0; i < 40 && i < options.length * 3; i++) sample.push(options[Math.floor(rng() * options.length)]);
      const spread = (o) => {
        const cr = o.cells.reduce((s, k) => s + Math.floor(k / N), 0) / o.cells.length;
        const cc = o.cells.reduce((s, k) => s + (k % N), 0) / o.cells.length;
        return centres.length ? Math.min(...centres.map(([r, c]) => Math.abs(r - cr) + Math.abs(c - cc))) : 99;
      };
      let best = -1; let pool = [];
      for (const o of sample) {
        const s = spread(o);
        if (s > best) { best = s; pool = [o]; } else if (s === best) pool.push(o);
      }
      const pick = pool[Math.floor(rng() * pool.length)];
      pick.cells.forEach((k) => taken.add(k));
      centres.push([pick.cells.reduce((s, k) => s + Math.floor(k / N), 0) / pick.cells.length, pick.cells.reduce((s, k) => s + (k % N), 0) / pick.cells.length]);
      setup.push(pick.p);
    }
    if (ok) return setup;
  }
}

/** Places the five ships at random, spread out. Kept for tests and bots. */
function placeFleet(rng) {
  return buildFleet(randomSetup(rng));
}

function buildFleet(setup) {
  const cellsOf = checkSetup(setup);
  return cellsOf.map((cells, i) => ({ cells, hits: 0, vertical: setup[i].vertical, wide: WIDTHS[i] }));
}

const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };

function createGame(players, options = {}, rng = Math.random, now = Date.now) {
  if (players.length !== 2) throw new Error('Sea Battle is for two players');
  const pace = PACE_MS[options.pace] ? options.pace : 'slow';
  return {
    game: 'seabattle',
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: { pace, fire: options.fire === 'salvo' ? 'salvo' : 'classic', scout: options.scout === true },
    phase: 'placing', // placing | playing | gameOver
    setup: [randomSetup(rng), randomSetup(rng)], // each player's ships until both are ready: the fleets start placed at random, and can be moved or re-rolled
    ready: [false, false],
    fleets: [null, null],                         // built when a player is ready; only the owner's view shows them
    shots: [Array(CELLS).fill(null), Array(CELLS).fill(null)], // shots[i]: the sea of player i, as fired at
    sunk: [0, 0],                                 // ships each player has sunk
    scouted: [null, null],                        // the scout plane of each player once flown: { k, count }; the count is private
    turn: 0,
    winner: null,
    event: null,
    log: [], // every shot, public: { by, card, kind }
    seq: 0, version: 0,
    rng, now,
    due: [0, 0],
    startedAt: now(),
  };
}

const fail = (error) => ({ ok: false, error });

function placingAction(g, who, action) {
  if (!action || typeof action !== 'object') return fail('Unknown action');
  if (action.type === 'ready') {
    if (g.ready[who]) return fail('Your fleet is already ready');
    if (g.setup[who].some((p) => p === null)) return fail('Place all five ships first');
    g.ready[who] = true;
    g.fleets[who] = buildFleet(g.setup[who]);
    g.version++;
    if (g.ready[0] && g.ready[1]) { g.phase = 'playing'; g.turn = 0; emit(g, { type: 'start' }); }
    return { ok: true };
  }
  if (g.ready[who]) return fail('Your fleet is ready');
  if (action.type === 'random') { g.setup[who] = randomSetup(g.rng); g.version++; return { ok: true }; }
  if (action.type === 'place') {
    if (!Array.isArray(action.ships)) return fail('Unknown action');
    const candidate = action.ships.map((p) => (p === null || p === undefined ? null : p));
    if (!checkSetup(candidate)) return fail('Ships must stay on the sea and must not touch');
    g.setup[who] = candidate;
    g.version++;
    return { ok: true };
  }
  return fail('Place your fleet first');
}

const squareOf = (k) => `${String.fromCharCode(65 + (k % N))}${Math.floor(k / N) + 1}`;
const say = (g, by, card, kind) => { g.log.push({ by, card, kind }); if (g.log.length > 80) g.log.shift(); };

const afloat = (g, i) => (g.fleets[i] ? g.fleets[i].filter((s) => s.hits < s.cells.length).length : LENGTHS.length);
/** How many shots the player's turn is: one, or in a salvo game one for each ship they still have (never more than the open squares). */
function shotsFor(g, who) {
  if (g.options.fire !== 'salvo') return 1;
  return Math.min(afloat(g, who), g.shots[1 - who].filter((s) => !s).length);
}
/** The 3 x 3 area around a square, cut off at the edge of the sea. */
const areaOf = (k) => [k, ...neighbours(k)].sort((a, b) => a - b);

function salvo(g, who, cells) {
  const target = 1 - who, need = shotsFor(g, who);
  if (!Array.isArray(cells) || cells.length !== need || new Set(cells).size !== need) return fail(`Choose ${need} different ${need === 1 ? 'square' : 'squares'}`);
  if (cells.some((k) => !Number.isInteger(k) || k < 0 || k >= CELLS)) return fail('No such square');
  if (cells.some((k) => g.shots[target][k])) return fail('One of those squares has already been fired at');
  const shots = [], sunk = [];
  for (const k of cells) {
    const ship = g.fleets[target].find((s) => s.cells.includes(k));
    if (!ship) { g.shots[target][k] = 'miss'; shots.push({ k, result: 'miss' }); continue; }
    ship.hits++;
    g.shots[target][k] = 'hit';
    const done = ship.hits === ship.cells.length;
    shots.push({ k, result: done ? 'sunk' : 'hit' });
    if (done) { ship.cells.forEach((cell) => { g.shots[target][cell] = 'sunk'; }); g.sunk[who]++; sunk.push({ length: ship.cells.length, cells: ship.cells.slice() }); }
  }
  g.version++;
  const hits = shots.filter((s) => s.result !== 'miss').length;
  const text = `fired ${need} ${need === 1 ? 'shot' : 'shots'} (${cells.map(squareOf).join(', ')}): ${hits} ${hits === 1 ? 'hit' : 'hits'}`;
  const over = g.fleets[target].every((s) => s.hits === s.cells.length);
  say(g, g.players[who].name, text + (over ? ', sunk the last ship' : sunk.length ? `, ${sunk.length} sunk` : ''), sunk.length ? 'sunk' : hits ? 'hit' : 'miss');
  pacing.holdLatest(g, SALVO_MS.flight + shots.length * SALVO_MS.each);
  if (over) {
    g.phase = 'gameOver'; g.winner = who;
    emit(g, { type: 'over', by: who, k: cells[cells.length - 1], shots, length: sunk[sunk.length - 1].length, winner: who });
    return { ok: true };
  }
  emit(g, { type: 'salvo', by: who, k: cells[cells.length - 1], shots, sunk });
  g.turn = target; // a salvo always passes the turn
  return { ok: true };
}

function scout(g, who, k) {
  if (!g.options.scout) return fail('There is no scout plane in this game');
  if (g.scouted[who]) return fail('Your scout plane has already flown');
  const area = areaOf(k);
  g.scouted[who] = { k, count: g.fleets[1 - who].reduce((n, s) => n + s.cells.filter((cell) => area.includes(cell)).length, 0) };
  g.version++;
  say(g, g.players[who].name, `sent the scout plane over ${squareOf(k)}`, 'scout');
  emit(g, { type: 'scout', by: who, k }); // never the number: events go to everybody
  return { ok: true };
}

function applyAction(g, playerId, action) {
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0) return fail('You are not a player in this game');
  if (g.phase === 'gameOver') return fail('The game is over');
  if (g.phase === 'placing') return placingAction(g, who, action);
  if (g.turn !== who) return fail('Not your turn');
  if (!action || typeof action !== 'object' || !['fire', 'salvo', 'scout'].includes(action.type)) return fail('Unknown action');
  if (action.type === 'salvo') return g.options.fire === 'salvo' ? salvo(g, who, action.cells) : fail('This game is played one shot at a time');
  const { r, c } = action;
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= N || c < 0 || c >= N) return fail('No such square');
  const target = 1 - who;
  const k = r * N + c;
  if (action.type === 'scout') return scout(g, who, k);
  if (g.options.fire === 'salvo') return salvo(g, who, [k]);
  if (g.shots[target][k]) return fail('That square has already been fired at');

  const ship = g.fleets[target].find((s) => s.cells.includes(k));
  if (!ship) {
    g.shots[target][k] = 'miss';
    g.turn = target;
    g.version++;
    say(g, g.players[who].name, `fired at ${squareOf(k)}: miss`, 'miss');
    emit(g, { type: 'miss', by: who, k });
    return { ok: true };
  }
  ship.hits++;
  g.version++;
  if (ship.hits === ship.cells.length) {
    ship.cells.forEach((cell) => { g.shots[target][cell] = 'sunk'; });
    g.sunk[who]++;
    if (g.fleets[target].every((s) => s.hits === s.cells.length)) {
      g.phase = 'gameOver';
      g.winner = who;
      say(g, g.players[who].name, `fired at ${squareOf(k)}: sunk the last ship`, 'sunk');
      emit(g, { type: 'over', by: who, k, length: ship.cells.length, winner: who });
      return { ok: true };
    }
    say(g, g.players[who].name, `fired at ${squareOf(k)}: sunk`, 'sunk');
    emit(g, { type: 'sunk', by: who, k, length: ship.cells.length, cells: ship.cells.slice() });
  } else {
    g.shots[target][k] = 'hit';
    say(g, g.players[who].name, `fired at ${squareOf(k)}: hit`, 'hit');
    emit(g, { type: 'hit', by: who, k });
  }
  // a hit or a sinking keeps the turn: the shooter fires again until a shot misses
  return { ok: true };
}

const awaiting = (g) => {
  if (g.phase === 'gameOver') return [];
  if (g.phase === 'placing') return g.players.filter((_, i) => !g.ready[i]).map((p) => p.id);
  return [g.players[g.turn].id];
};

// ------------------------------------------------------------------------------------------------ bots (public information only)

/**
 * For each square, in how many ways a ship still afloat could lie across it, going by what the shooter has seen: no ship lies on a miss
 * or touches a wreck. While a ship is hit but not sunk, only the ways through those hits count, and more hits count for more.
 */
function chances(g, target) {
  const sea = g.shots[target], count = Array(CELLS).fill(0), closed = new Set();
  const hits = [];
  sea.forEach((s, k) => { if (s === 'hit') hits.push(k); else if (s) { closed.add(k); if (s === 'sunk') neighbours(k).forEach((n) => closed.add(n)); } });
  g.fleets[target].forEach((ship, i) => {
    if (ship.hits === ship.cells.length) return;
    for (const vertical of [false, true]) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const p = { r, c, vertical };
      if (!inside(LENGTHS[i], p, WIDTHS[i])) continue;
      const cells = shipCells(LENGTHS[i], p, WIDTHS[i]);
      if (cells.some((k) => closed.has(k))) continue;
      const through = cells.filter((k) => sea[k] === 'hit').length;
      if (hits.length && !through) continue;
      for (const k of cells) if (!sea[k]) count[k] += through ? 10 ** through : 1;
    }
  });
  return count;
}

// every way each ship can lie on an empty sea, worked out once
const PLACEMENTS = LENGTHS.map((len, i) => candidatesFor(len, WIDTHS[i], new Set()).map((o) => o.cells));
const AROUND = Array.from({ length: CELLS }, (_, k) => neighbours(k));

/**
 * What a sharp player does in their head: lay out many whole fleets that agree with everything seen so far (misses, hits, wrecks, the
 * scout's number, ships never touch) and count how often each square is covered. Returns null when too few fleets fit to say.
 */
function weigh(g, who, rng, want = 160) {
  const target = 1 - who, sea = g.shots[target], closed = new Uint8Array(CELLS), hits = [];
  sea.forEach((s, k) => { if (s === 'hit') hits.push(k); else if (s) { closed[k] = 1; if (s === 'sunk') AROUND[k].forEach((n) => { closed[n] = 1; }); } });
  const left = g.fleets[target].map((s, i) => (s.hits < s.cells.length ? i : -1)).filter((i) => i >= 0);
  const fits = left.map((i) => PLACEMENTS[i].filter((cells) => !cells.some((k) => closed[k]) && cells.some((k) => !sea[k])));
  const seen = g.scouted[who], area = seen ? new Set(areaOf(seen.k)) : null;
  // squares of wrecks inside the area are known; the rest of the number belongs to ships still afloat
  const owed = seen ? seen.count - [...area].filter((k) => sea[k] === 'sunk').length : 0;
  const count = new Float64Array(CELLS);
  let made = 0;
  for (let tries = 0; tries < want * 3 && made < want; tries++) {
    const used = new Uint8Array(CELLS), fleet = [], order = left.map((_, i) => i);
    const open = new Set(hits);
    let ok = true;
    while (order.length && ok) {
      // hits first: a ship that has been hit must lie across them
      const aim = open.size ? [...open][Math.floor(rng() * open.size)] : -1;
      const at = Math.floor(rng() * order.length), ship = aim >= 0 ? order.splice(at, 1)[0] : order.shift();
      const list = fits[ship].filter((cells) => (aim < 0 ? !hits.length || !cells.some((k) => sea[k] === 'hit') : cells.includes(aim)) && !cells.some((k) => used[k]));
      if (!list.length) { ok = false; break; }
      const cells = list[Math.floor(rng() * list.length)];
      cells.forEach((k) => { used[k] = 1; AROUND[k].forEach((n) => { used[n] = 1; }); open.delete(k); });
      fleet.push(cells);
    }
    if (!ok || open.size) continue;
    // a fleet that disagrees with the scout counts for less the further it is off (throwing them all away would leave too few)
    const off = seen ? Math.abs(fleet.reduce((n, cells) => n + cells.filter((k) => area.has(k)).length, 0) - owed) : 0;
    made++;
    fleet.forEach((cells) => cells.forEach((k) => { if (!sea[k]) count[k] += 0.2 ** off; }));
  }
  return made >= 12 ? count : null;
}

/** Where to send the scout: the area that is still open and most likely to hold something, away from the edge. */
function scoutSpot(g, who, likely) {
  const sea = g.shots[1 - who];
  let best = 0, score = -1;
  for (let k = 0; k < CELLS; k++) {
    const area = areaOf(k), s = area.reduce((n, x) => n + (sea[x] ? 0 : likely[x]), 0);
    if (s > score) { score = s; best = k; }
  }
  return best;
}

/**
 * Bots place a random fleet, then ready up. In play they fire where a ship is most likely to lie: an easy bot only follows up its hits
 * and otherwise guesses, a fair one counts ship by ship, and a sharp one weighs whole fleets.
 */
function botAction(g, playerId, rng = g.rng) {
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0 || g.phase === 'gameOver') return null;
  if (g.phase === 'placing') {
    if (g.ready[who]) return null;
    return g.setup[who].some((p) => p === null) ? { type: 'random' } : { type: 'ready' };
  }
  if (g.turn !== who) return null;
  const sea = g.shots[1 - who];
  const open = [];
  for (let k = 0; k < CELLS; k++) if (!sea[k]) open.push(k);
  if (!open.length) return null;
  const skill = skillOf(rng), hunting = !sea.includes('hit');
  let likely = chances(g, 1 - who);
  if (skill.reach === 1) likely = weigh(g, who, rng) || likely;
  else if (skill.reach > 2 && hunting) likely = likely.map((n) => (n ? 1 : 0)); // an easy bot does not count: any square a ship could be on
  // the scout goes up once the first shots have gone wide and nothing is being chased
  if (g.options.scout && !g.scouted[who] && hunting && CELLS - open.length >= (g.options.fire === 'salvo' ? 5 : 6) && !slips(rng, 'blind')) {
    const at = scoutSpot(g, who, likely);
    return { type: 'scout', r: Math.floor(at / N), c: at % N };
  }
  if (g.options.fire !== 'salvo') {
    const k = choose(rng, open, (n) => likely[n]);
    return { type: 'fire', r: Math.floor(k / N), c: k % N };
  }
  const cells = [], worth = Array.from(likely);
  for (let need = shotsFor(g, who); need > 0; need--) {
    const free = open.filter((n) => !cells.includes(n));
    const k = skill.reach > 2 && slips(rng, 'forget') ? pickOne(rng, free) : choose(rng, free, (n) => worth[n]); // an easy bot lets some of a salvo go wide
    cells.push(k);
    if (hunting) AROUND[k].forEach((n) => { worth[n] *= 0.45; }); // spread the salvo: two shots side by side look for the same ship
  }
  return { type: 'salvo', cells };
}

/** The delay before a bot acts (bots are timed by Bot speed). */
function botDelayMs(g) {
  return Math.round(PACE_MS[g.options.pace] * (0.75 + g.rng() * 0.5));
}

/** What a player sees: both seas' shots (public), and only their own ships. */
function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const fleet = me >= 0 ? Array(CELLS).fill(null) : null;
  let ships = null;
  let placed = null;
  if (me >= 0) {
    if (g.fleets[me]) {
      // each square shows its own state: a ship's intact squares stay 'ship' until they are fired at
      g.fleets[me].forEach((s) => {
        const sunk = s.hits === s.cells.length;
        s.cells.forEach((k) => { fleet[k] = sunk ? 'sunk' : g.shots[me][k] === 'hit' ? 'hit' : 'ship'; });
      });
      ships = g.fleets[me].map((s) => ({ cells: s.cells.slice(), vertical: s.vertical, wide: s.wide, sunk: s.hits === s.cells.length, hit: s.cells.filter((k) => g.shots[me][k] === 'hit') }));
    } else {
      // still placing: your own setup, drawn the same way, with nothing fired yet
      ships = g.setup[me].map((p, i) => (p ? { cells: shipCells(LENGTHS[i], p, WIDTHS[i]), vertical: p.vertical, wide: WIDTHS[i], sunk: false, hit: [] } : null)).filter(Boolean);
      placed = g.setup[me].map((p) => p !== null);
    }
    // the shots the enemy has fired at my sea: a miss on water shows as a miss
    g.shots[me].forEach((state, k) => { if (state === 'miss' && !fleet[k]) fleet[k] = 'miss'; });
  }
  const over = g.phase === 'gameOver';
  return {
    me, phase: g.phase, options: { ...g.options }, N, lengths: LENGTHS.slice(), widths: WIDTHS.slice(),
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name, sunk: g.sunk[i], left: g.fleets[i] ? g.fleets[i].filter((s) => s.hits < s.cells.length).length : LENGTHS.length,
      ready: g.ready[i],
      scout: g.options.scout && !g.scouted[i],    // the plane has not flown yet
    })),
    shotsNow: g.phase === 'playing' ? shotsFor(g, g.turn) : 0, // how many squares this turn fires at
    // where each plane flew is public; the number is only in the view of the player who flew it (and in everybody's once the game is over)
    scouted: g.scouted.map((s, i) => (s ? { k: s.k, cells: areaOf(s.k), count: i === me || over ? s.count : null } : null)),
    // the game is over: the ships that were never sunk are shown to everybody
    survivors: over ? g.fleets.map((f) => (f || []).map((s, slot) => ({ slot, cells: s.cells.slice(), vertical: !!s.vertical, sunk: s.hits === s.cells.length })).filter((s) => !s.sunk)) : null,
    shots: g.shots.map((sea) => sea.slice()),   // shots[i]: fired at player i's sea
    // wrecks[i]: player i's sunk ships, shown whole to everybody (every square of them has been shot at, so nothing new is given away)
    wrecks: g.fleets.map((f) => (f ? f.map((s, slot) => ({ slot, cells: s.cells.slice(), vertical: !!s.vertical, wide: s.wide, sunk: s.hits === s.cells.length })).filter((s) => s.sunk).map(({ slot, cells, vertical, wide }) => ({ slot, cells, vertical, wide })) : [])),
    fleet,                                       // my sea, with my ships and the shots I have taken
    ships,                                       // my ships as cell lists (null while placing: see placed)
    placed,                                      // while placing: which of my five ships are on the sea
    setup: me >= 0 && g.phase === 'placing' ? g.setup[me].map((p) => (p ? { r: p.r, c: p.c, vertical: p.vertical } : null)) : null,
    turn: g.turn,
    myTurn: me >= 0 && me === g.turn && g.phase === 'playing',
    winner: g.winner,
    event: g.event ? { ...g.event } : null,
    log: g.log.slice(-40),
  };
}

/** Score is the number of ships sunk; the winner sank the whole fleet. */
function results(g) {
  return g.players.map((_, i) => ({ score: g.sunk[i], winner: g.winner === i, draw: false }));
}

module.exports = { N, LENGTHS, WIDTHS, PACE_MS, shotsFor, areaOf, weigh, createGame, applyAction, awaiting, botAction, botDelayMs, viewFor, results, placeFleet, randomSetup, checkSetup, neighbours };
