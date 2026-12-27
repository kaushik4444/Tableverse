'use strict';
const { choose } = require('../botSkill');
/**
 * Resource Isles, for three or four players: settle an archipelago of hexes, gather resources from the numbers rolled, build roads,
 * settlements and cities, and be first to reach the target number of points.
 *
 * Pure: no sockets, no timers. All randomness comes from the rng passed in, so a game can be replayed from its seed.
 *
 * Development cards, a largest army, player-to-player trade offers, a configurable win target and card limit are all here.
 * The bank holds 19 cards of each resource (BANK_START; 30 on the larger archipelago), and payouts stop for a resource the bank has run out of.
 * Three or four players play the island (19 hexes). Five or six play the archipelago (37 hexes, more pieces and cards).
 */

// three to six players: each player places two settlements and two roads at the start
const SEATS_MIN = 3;
const SEATS_MAX = 6;
const SEATS = SEATS_MAX;
const RESOURCES = ['timber', 'clay', 'wool', 'grain', 'stone'];
const DESERT = 'desert';
const TILE_BAG = [
  'timber', 'timber', 'timber', 'timber',
  'wool', 'wool', 'wool', 'wool',
  'grain', 'grain', 'grain', 'grain',
  'clay', 'clay', 'clay',
  'stone', 'stone', 'stone',
  DESERT,
];
const NUMBER_TOKENS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
// dots under a number: how often it comes up (a 6 or 8 is the most useful)
const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
const HARBOR_TYPES = ['any', 'any', 'any', 'any', ...RESOURCES];
// the larger archipelago for five and six players: 37 hexes (36 lands and a desert), 36 number tokens, 12 harbours
const BIG_TILE_BAG = [
  ...Array(8).fill('timber'), ...Array(8).fill('wool'), ...Array(8).fill('grain'), ...Array(6).fill('clay'), ...Array(6).fill('stone'), DESERT,
];
const BIG_NUMBER_TOKENS = [...NUMBER_TOKENS, ...NUMBER_TOKENS];
const BIG_HARBOR_TYPES = [...Array(7).fill('any'), ...RESOURCES];
const BIG_PIECES = { settlement: 7, city: 5, road: 20 };
const BIG_BANK_START = 30;
// who places in which order: each seat places a settlement and a road, then the order turns round (the last seat places twice in a row)
function setupOrder(n) {
  const first = Array.from({ length: n }, (_, i) => i);
  return [...first, ...first.slice().reverse()];
}
const PIECES = { settlement: 5, city: 4, road: 15 }; // the island (three or four players)
const COST = {
  road: { timber: 1, clay: 1 },
  settlement: { timber: 1, clay: 1, wool: 1, grain: 1 },
  city: { grain: 2, stone: 3 },
};
const LONGEST_MIN = 5;
const LONGEST_BONUS = 2;
const TARGET = { classic: 10, short: 8 };
// the table can choose the win target and the card limit (holding more than the limit means discarding half on a 7)
const POINTS = [8, 10, 12, 14];
const HAND_LIMITS = [5, 6, 7, 8, 9];
const DEFAULT_HAND_LIMIT = 7;
// the development deck: 14 knights, 5 victory points (hidden), and two each of road building, year of plenty and monopoly
const DEV_DECK = [
  ...Array(14).fill('knight'), ...Array(5).fill('victory'), ...Array(2).fill('road'), ...Array(2).fill('plenty'), ...Array(2).fill('monopoly'),
];
const DEV_KINDS = ['knight', 'victory', 'road', 'plenty', 'monopoly'];
const DEV_PLAYABLE = ['knight', 'road', 'plenty', 'monopoly'];
const DEV_COST = { wool: 1, grain: 1, stone: 1 };
const ARMY_MIN = 3;
const ARMY_BONUS = 2;
const TRADE_MAX = 5;
// the bank holds 19 cards of each resource; cards paid out leave it, and cards paid back return to it
const BANK_START = 19;
const LAYOUTS = {
  island: { name: 'island', radius: 2, bag: TILE_BAG, tokens: NUMBER_TOKENS, harbors: HARBOR_TYPES, pieces: PIECES, bank: BANK_START, target: TARGET.classic },
  archipelago: { name: 'archipelago', radius: 3, bag: BIG_TILE_BAG, tokens: BIG_NUMBER_TOKENS, harbors: BIG_HARBOR_TYPES, pieces: BIG_PIECES, bank: BIG_BANK_START, target: 12 },
};
const layoutFor = (seats) => (seats >= 5 ? LAYOUTS.archipelago : LAYOUTS.island);
const SQ3 = Math.sqrt(3);

const fail = (error) => ({ ok: false, error });
const isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const emptyHand = () => Object.fromEntries(RESOURCES.map((r) => [r, 0]));
const total = (hand) => RESOURCES.reduce((n, r) => n + hand[r], 0);
const emptyDev = () => Object.fromEntries(DEV_KINDS.map((k) => [k, 0]));
const devTotal = (hand) => DEV_KINDS.reduce((n, k) => n + hand[k], 0);

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The geometry of an island: pointy-top hexes within `radius` of the centre (radius 2 is the 19-hex island: 3, 4, 5, 4, 3 across;
 * radius 3 is the 37-hex archipelago). Corners and edges are merged by position, so two hexes that share a corner share one vertex id.
 */
function buildTopology(radius = 2) {
  const hexes = [];
  for (let r = -radius; r <= radius; r++) {
    for (let q = -radius; q <= radius; q++) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= radius) hexes.push({ x: SQ3 * (q + r / 2), y: 1.5 * r, verts: [] });
    }
  }
  const verts = [];
  const vertByKey = new Map();
  hexes.forEach((h, hi) => {
    for (let k = 0; k < 6; k++) {
      const a = ((60 * k + 30) * Math.PI) / 180;
      const x = h.x + Math.cos(a);
      const y = h.y + Math.sin(a);
      const key = `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
      let id = vertByKey.get(key);
      if (id === undefined) {
        id = verts.length;
        vertByKey.set(key, id);
        verts.push({ x, y, hexes: [], nbrs: [], edges: [] });
      }
      verts[id].hexes.push(hi);
      h.verts.push(id);
    }
  });
  const edges = [];
  const edgeByKey = new Map();
  hexes.forEach((h, hi) => {
    for (let k = 0; k < 6; k++) {
      const a = h.verts[k];
      const b = h.verts[(k + 1) % 6];
      const lo = Math.min(a, b);
      const hi2 = Math.max(a, b);
      const key = `${lo}-${hi2}`;
      let id = edgeByKey.get(key);
      if (id === undefined) {
        id = edges.length;
        edgeByKey.set(key, id);
        edges.push({ a: lo, b: hi2, hexes: [] });
        verts[lo].nbrs.push(hi2);
        verts[hi2].nbrs.push(lo);
        verts[lo].edges.push(id);
        verts[hi2].edges.push(id);
      }
      edges[id].hexes.push(hi);
    }
  });
  const hexNbrs = hexes.map(() => []);
  for (const e of edges) {
    if (e.hexes.length === 2) {
      hexNbrs[e.hexes[0]].push(e.hexes[1]);
      hexNbrs[e.hexes[1]].push(e.hexes[0]);
    }
  }
  return { hexes, verts, edges, hexNbrs };
}

/** Resources and number tokens. A 6 and an 8 never sit on touching hexes (retried a few times, then accepted). */
function layoutTiles(rng, hexNbrs, layout) {
  let out = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const res = shuffle(layout.bag, rng);
    const tokens = shuffle(layout.tokens, rng);
    const num = res.map(() => null);
    let k = 0;
    res.forEach((r, i) => { if (r !== DESERT) num[i] = tokens[k++]; });
    out = { res, num };
    const hot = (n) => n === 6 || n === 8;
    const clash = hexNbrs.some((ns, i) => hot(num[i]) && ns.some((j) => hot(num[j])));
    if (!clash) break;
  }
  return out;
}

function buildBoard(rng, layout = LAYOUTS.island) {
  const { hexes, verts, edges, hexNbrs } = buildTopology(layout.radius);
  const tiles = layoutTiles(rng, hexNbrs, layout);
  hexes.forEach((h, i) => { h.res = tiles.res[i]; h.num = tiles.num[i]; });
  // harbours sit on the coast, spread evenly round the island, starting at a random point
  const coast = edges
    .filter((e) => e.hexes.length === 1)
    .map((e) => ({ e, ang: Math.atan2((verts[e.a].y + verts[e.b].y) / 2, (verts[e.a].x + verts[e.b].x) / 2) }))
    .sort((p, q) => p.ang - q.ang);
  const step = coast.length / layout.harbors.length;
  const offset = Math.floor(rng() * step);
  const types = shuffle(layout.harbors, rng);
  const harbors = types.map((type, i) => {
    const e = coast[(offset + Math.floor(i * step)) % coast.length].e;
    return { edge: edges.indexOf(e), type, verts: [e.a, e.b] };
  });
  return { hexes, verts, edges, harbors };
}

function createGame(players, options, rng) {
  const n = Math.min(SEATS_MAX, players.length);
  const layout = layoutFor(n);
  const board = buildBoard(rng, layout);
  const opts = options || {};
  const points = Number(opts.points);
  const limit = Number(opts.handLimit);
  const order = setupOrder(n);
  const g = {
    players: players.slice(0, n).map((p) => ({ id: p.id, name: p.name })),
    order,
    layout: layout.name,
    pieces: { ...layout.pieces },
    bankStart: layout.bank,
    target: POINTS.includes(points) ? points : opts.length === 'short' ? TARGET.short : layout.target,
    handLimit: HAND_LIMITS.includes(limit) ? limit : DEFAULT_HAND_LIMIT,
    board,
    vertOwner: board.verts.map(() => null), // { seat, city } per corner
    edgeOwner: board.edges.map(() => null), // seat per edge
    hand: Array.from({ length: n }, emptyHand),
    deck: shuffle(DEV_DECK, rng), // the face-down development cards, drawn from the end
    devHand: Array.from({ length: n }, emptyDev), // cards a seat may play
    devNew: Array.from({ length: n }, emptyDev), // cards bought this turn: playable from the next turn
    knights: Array(n).fill(0), // knights played
    army: null, // seat holding the largest army
    devPlayed: false, // one development card (not a victory card) per turn
    offer: null, // { seat, give, get, to, id }: the proposer gives `give` and gets `get`; any other player may accept it this turn
    offerNo: 0, // counts offers, so each offer (and each counter) has its own id
    freeRoads: 0,
    bank: Object.fromEntries(RESOURCES.map((r) => [r, layout.bank])),
    afterRobber: null, // where the turn resumes after the robber ('roll' after a knight played before the roll)
    robber: board.hexes.findIndex((h) => h.res === DESERT),
    phase: 'setup', // setup | roll | discard | robber | free | main | gameOver
    turn: order[0],
    step: 0,
    turnNo: 0, // counts every turn and setup placement; the server restarts the time limit when it changes
    setupVertex: null,
    dice: null,
    owed: Array(n).fill(0),
    longest: null,
    winner: null,
    log: [],
    event: { seq: 0, type: 'start', seat: null },
  };
  return g;
}

function emit(g, type, seat, extra = {}) {
  g.event = { seq: g.event.seq + 1, type, seat, ...extra };
}

/** One readable line for the Log, e.g. "Aarav built a road" or "Bo declined Aarav's offer". Names come from the seats. */
const LOG_VERB = {
  settle: 'built a settlement', road: 'built a road', city: 'built a city', robber: 'moved the robber', buydev: 'bought a development card',
  knight: 'played a knight', roadcard: 'played road building',
};
const CARD_WORD = { timber: 'wood', clay: 'brick', wool: 'sheep', grain: 'wheat', stone: 'stone' };
/** "2 wood + 1 brick", or "nothing" for an empty side. */
function sideText(side) {
  return RESOURCES.filter((r) => side && side[r] > 0).map((r) => `${side[r]} ${CARD_WORD[r]}`).join(' + ') || 'nothing';
}
function logLine(g, e) {
  const name = (s) => (g.players[s] && g.players[s].name) || 'A player';
  const who = name(e.seat);
  switch (e.kind) {
    case 'roll': return `${who} rolled ${e.n}`;
    case 'discard': return `${who} discarded ${e.n} card${e.n === 1 ? '' : 's'}`;
    case 'steal': return `${who} took a card from ${name(e.victim)}`;
    case 'trade': return `${who} traded ${sideText(e.give)} for ${sideText(e.get)} with the bank`;
    case 'offer': if (!e.give) return `${who} made ${e.counter ? 'a counter-offer' : 'an offer'} to ${name(e.to)}`; // a private offer seen by a third player
      return `${who} offered ${sideText(e.give)} for ${sideText(e.get)}${e.counter ? ' as a counter-offer' : ''}${e.to === null || e.to === undefined ? ' to everyone' : ` to ${name(e.to)}`}`;
    case 'deal': return `${who} traded with ${name(e.from)}: ${name(e.from)} gave ${sideText(e.give)} for ${sideText(e.get)}`;
    case 'decline': return `${who} declined ${name(e.from)}'s offer`;
    case 'cancel': return `${who} withdrew the offer`;
    case 'end': return e.skipped ? `${who} ran out of time, so the turn was skipped` : `${who} ended the turn`;
    case 'monopoly': return `${who} played monopoly and took ${e.n} card${e.n === 1 ? '' : 's'}`;
    case 'plenty': return `${who} played year of plenty${e.took ? ` and took ${e.took}` : ''}`;
    default: return `${who} ${LOG_VERB[e.kind] || ''}`.trim();
  }
}

/** One entry in the game's log. `extra` holds the details a line is written from (the cards, the other player). */
function note(g, seat, kind, n = 0, extra = {}) {
  g.log.push({ seat, kind, n, ...extra });
  if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

const seatOf = (g, playerId) => g.players.findIndex((p) => p.id === playerId);

function countOf(g, seat) {
  let settlements = 0; let cities = 0; let roads = 0;
  for (const o of g.vertOwner) if (o && o.seat === seat) { if (o.city) cities++; else settlements++; }
  for (const s of g.edgeOwner) if (s === seat) roads++;
  return { settlements, cities, roads };
}

/** Points everyone can see: buildings, the longest road and the largest army. */
const publicVpOf = (g, seat) => {
  const c = countOf(g, seat);
  return c.settlements + 2 * c.cities + (g.longest === seat ? LONGEST_BONUS : 0) + (g.army === seat ? ARMY_BONUS : 0);
};
/** Victory cards are hidden until the game ends, but they count toward the win. */
const hiddenVpOf = (g, seat) => g.devHand[seat].victory + g.devNew[seat].victory;
const vpOf = (g, seat) => publicVpOf(g, seat) + hiddenVpOf(g, seat);

/** Players who must discard, or whose turn it is to rob, for the current state. */
function awaitingSeats(g) {
  if (g.phase === 'gameOver') return [];
  if (g.phase === 'discard') return g.owed.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
  return [g.turn];
}

/**
 * Who the table waits for. While an offer is open to one player, that player is waited for as well: a bot answers it
 * (accept or decline), and a person answers it from their own screen.
 */
function awaiting(g) {
  const seats = awaitingSeats(g);
  if (g.phase === 'main' && g.offer && g.offer.to !== null && !seats.includes(g.offer.to)) seats.push(g.offer.to);
  return seats.map((s) => g.players[s].id);
}

/** Free corner with no neighbour taken: the distance rule. */
const canSettle = (g, v) => !g.vertOwner[v] && g.board.verts[v].nbrs.every((n) => !g.vertOwner[n]);

/** A road touches a corner the seat already holds, or one of its own roads, and the corner is not blocked by someone else. */
function roadTouches(g, seat, e, v) {
  const o = g.vertOwner[v];
  if (o && o.seat === seat) return true;
  if (o && o.seat !== seat) return false;
  return g.board.verts[v].edges.some((x) => x !== e && g.edgeOwner[x] === seat);
}

const roadLegal = (g, seat, e) => {
  if (g.edgeOwner[e] !== null) return false;
  const { a, b } = g.board.edges[e];
  return roadTouches(g, seat, e, a) || roadTouches(g, seat, e, b);
};

const settleLegal = (g, seat, v) => canSettle(g, v) && g.board.verts[v].edges.some((e) => g.edgeOwner[e] === seat);

/** Longest unbroken run of the seat's roads. Another player's settlement or city breaks a run at its corner. */
function longestRoad(g, seat) {
  const adj = new Map();
  const ends = [];
  g.edgeOwner.forEach((s, e) => {
    if (s !== seat) return;
    const { a, b } = g.board.edges[e];
    ends[e] = [a, b];
    for (const v of [a, b]) { if (!adj.has(v)) adj.set(v, []); adj.get(v).push(e); }
  });
  const used = new Set();
  let best = 0;
  const blocked = (v) => g.vertOwner[v] && g.vertOwner[v].seat !== seat;
  const walk = (v, len) => {
    best = Math.max(best, len);
    if (len > 0 && blocked(v)) return;
    for (const e of adj.get(v) || []) {
      if (used.has(e)) continue;
      used.add(e);
      const [a, b] = ends[e];
      walk(v === a ? b : a, len + 1);
      used.delete(e);
    }
  };
  for (const v of adj.keys()) walk(v, 0);
  return best;
}

/** Who holds the longest road: the holder keeps it on a tie, and a newcomer needs a strict lead of at least five. */
function refreshLongest(g) {
  const lens = Array.from({ length: g.players.length }, (_, i) => longestRoad(g, i));
  const max = Math.max(...lens);
  const top = lens.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
  const holder = g.longest;
  if (holder !== null && lens[holder] >= LONGEST_MIN && lens[holder] === max) return;
  g.longest = max >= LONGEST_MIN && top.length === 1 ? top[0] : null;
}

/** Who holds the largest army: three knights or more, the holder keeps it on a tie, and a newcomer needs a strict lead. */
function refreshArmy(g) {
  const max = Math.max(...g.knights);
  if (g.army !== null && g.knights[g.army] >= ARMY_MIN && g.knights[g.army] === max) return;
  const top = g.knights.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
  g.army = max >= ARMY_MIN && top.length === 1 ? top[0] : null;
}

/** Free corners a road of the seat may use right now (none once its roads are all placed). */
function roadSpots(g, seat) {
  if (countOf(g, seat).roads >= g.pieces.road) return [];
  return g.board.edges.map((_, e) => e).filter((e) => roadLegal(g, seat, e));
}

function bankRate(g, seat, res) {
  let rate = 4;
  for (const h of g.board.harbors) {
    const mine = h.verts.some((v) => g.vertOwner[v] && g.vertOwner[v].seat === seat);
    if (!mine) continue;
    if (h.type === 'any') rate = Math.min(rate, 3);
    else if (h.type === res) rate = Math.min(rate, 2);
  }
  return rate;
}

/** Players (other than the mover) with a building on the hex and at least one card to steal. */
function victimsOf(g, seat, hex) {
  const out = new Set();
  for (const v of g.board.hexes[hex].verts) {
    const o = g.vertOwner[v];
    if (o && o.seat !== seat && total(g.hand[o.seat]) > 0) out.add(o.seat);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Cards for a roll, from the bank. When the bank cannot cover everyone owed one kind, nobody gets that kind,
 * unless only one player is owed it: then they get what is left.
 */
function produce(g, roll) {
  const owed = Object.fromEntries(RESOURCES.map((r) => [r, Array(g.players.length).fill(0)]));
  g.board.hexes.forEach((h, i) => {
    if (h.num !== roll || i === g.robber || h.res === DESERT) return;
    for (const v of h.verts) {
      const o = g.vertOwner[v];
      if (o) owed[h.res][o.seat] += o.city ? 2 : 1;
    }
  });
  for (const r of RESOURCES) {
    const need = owed[r];
    const sum = need.reduce((a, b) => a + b, 0);
    if (!sum) continue;
    const due = need.map((n, s) => (n > 0 ? s : -1)).filter((s) => s >= 0);
    if (sum <= g.bank[r]) {
      need.forEach((n, s) => { g.hand[s][r] += n; });
      g.bank[r] -= sum;
    } else if (due.length === 1 && g.bank[r] > 0) {
      const s = due[0];
      const n = Math.min(need[s], g.bank[r]);
      g.hand[s][r] += n;
      g.bank[r] -= n;
    }
  }
}

/** Cards paid out by a seat (building, buying) go back to the bank. */
function pay(g, seat, cost) {
  for (const r of RESOURCES) {
    g.hand[seat][r] -= cost[r] || 0;
    g.bank[r] += cost[r] || 0;
  }
}

const canAfford = (g, seat, cost) => RESOURCES.every((r) => g.hand[seat][r] >= (cost[r] || 0));

function checkWin(g, seat) {
  if (vpOf(g, seat) >= g.target) {
    g.phase = 'gameOver';
    g.winner = seat;
    emit(g, 'over', seat);
  }
}

function nextSetup(g) {
  g.step++;
  g.turnNo++;
  if (g.step >= g.order.length) {
    g.phase = 'roll';
    g.turn = 0;
  } else {
    g.turn = g.order[g.step];
  }
}

function applySetup(g, seat, action) {
  if (action.type === 'setupSettlement' && g.setupVertex === null) {
    const v = action.vertex;
    if (!isInt(v, 0, g.board.verts.length - 1)) return fail('Pick a corner');
    if (!canSettle(g, v)) return fail('Too close to another settlement');
    g.vertOwner[v] = { seat, city: false };
    g.setupVertex = v;
    // the second settlement brings one card from each land it touches
    if (g.step >= g.players.length) {
      for (const h of g.board.verts[v].hexes.map((i) => g.board.hexes[i])) {
        if (h.res !== DESERT && g.bank[h.res] > 0) { g.hand[seat][h.res]++; g.bank[h.res]--; }
      }
    }
    note(g, seat, 'settle');
    emit(g, 'build', seat, { piece: 'settlement', at: v });
    return { ok: true };
  }
  if (action.type === 'setupRoad' && g.setupVertex !== null) {
    const e = action.edge;
    if (!isInt(e, 0, g.board.edges.length - 1)) return fail('Pick an edge');
    const { a, b } = g.board.edges[e];
    if (g.edgeOwner[e] !== null) return fail('That edge already has a road');
    if (a !== g.setupVertex && b !== g.setupVertex) return fail('The road must touch your new settlement');
    g.edgeOwner[e] = seat;
    g.setupVertex = null;
    note(g, seat, 'road');
    emit(g, 'build', seat, { piece: 'road', at: e });
    nextSetup(g);
    return { ok: true };
  }
  return fail(g.setupVertex === null ? 'Place a settlement first' : 'Place a road next to your settlement');
}

function applyDiscard(g, seat, action) {
  if (action.type !== 'discard' || g.owed[seat] === 0) return fail('Nothing to discard');
  const cards = action.cards || {};
  let sum = 0;
  for (const r of RESOURCES) {
    const n = cards[r] === undefined ? 0 : cards[r];
    if (!isInt(n, 0, g.hand[seat][r])) return fail('You do not have those cards');
    sum += n;
  }
  if (sum !== g.owed[seat]) return fail(`Discard exactly ${g.owed[seat]} cards`);
  for (const r of RESOURCES) { g.hand[seat][r] -= cards[r] || 0; g.bank[r] += cards[r] || 0; }
  g.owed[seat] = 0;
  note(g, seat, 'discard', sum);
  if (g.owed.every((n) => n === 0)) g.phase = 'robber';
  return { ok: true };
}

/** The robber moves first. With one player to steal from, the card is taken at once; with more, the turn player picks next (phase 'steal'). */
function applyRobber(g, seat, action, rng) {
  if (action.type !== 'robber') return fail('Move the robber');
  const hex = action.hex;
  if (!isInt(hex, 0, g.board.hexes.length - 1) || hex === g.robber) return fail('Move the robber to a different land');
  const victims = victimsOf(g, seat, hex);
  g.robber = hex;
  note(g, seat, 'robber');
  if (victims.length > 1) {
    g.phase = 'steal';
    emit(g, 'robber', seat, { victim: undefined, hex });
    return { ok: true };
  }
  if (victims.length === 1) {
    stealFrom(g, seat, victims[0], rng);
    emit(g, 'robber', seat, { victim: victims[0], hex });
  } else emit(g, 'robber', seat, { victim: null, hex });
  g.phase = g.afterRobber || 'main';
  g.afterRobber = null;
  return { ok: true };
}

/** Takes one card, at random, from a player who has a building on the robber's land. The caller announces it. */
function stealFrom(g, seat, victim, rng) {
  const pick = Math.floor(rng() * total(g.hand[victim]));
  let acc = 0;
  const res = RESOURCES.find((r) => (acc += g.hand[victim][r]) > pick);
  g.hand[victim][res]--;
  g.hand[seat][res]++;
  note(g, seat, 'steal', 0, { victim });
}

/** After the robber has moved to a land with more than one player: the turn player takes a card from one of them. */
function applySteal(g, seat, action, rng) {
  if (action.type !== 'steal') return fail('Choose who to steal from');
  const victims = victimsOf(g, seat, g.robber);
  if (!victims.includes(action.victim)) return fail('Choose a player with a building on that land');
  stealFrom(g, seat, action.victim, rng);
  emit(g, 'steal', seat, { victim: action.victim });
  g.phase = g.afterRobber || 'main';
  g.afterRobber = null;
  return { ok: true };
}

/** Road building: two roads for no cards, placed one after the other. */
function applyFree(g, seat, action) {
  if (action.type !== 'buildRoad') return fail('Place a free road');
  const e = action.edge;
  if (!isInt(e, 0, g.board.edges.length - 1)) return fail('Pick an edge');
  if (!roadSpots(g, seat).includes(e)) return fail('A road must join your own roads or settlements');
  g.edgeOwner[e] = seat;
  g.freeRoads--;
  note(g, seat, 'road');
  emit(g, 'build', seat, { piece: 'road', at: e });
  refreshLongest(g);
  if (g.freeRoads <= 0 || !roadSpots(g, seat).length) { g.freeRoads = 0; g.phase = 'main'; }
  return checkedWin(g, seat);
}

/** A tradeable side: counts of each card, up to TRADE_MAX per card; null when it is empty or malformed. */
function tradeSide(side) {
  if (!side || typeof side !== 'object') return null;
  const out = {};
  let n = 0;
  for (const r of RESOURCES) {
    const k = side[r] === undefined ? 0 : side[r];
    if (!isInt(k, 0, TRADE_MAX)) return null;
    out[r] = k;
    n += k;
  }
  return n > 0 ? out : null;
}

/** The turn player offers `give` for `get`. A new offer replaces the open one. */
function propose(g, seat, action) {
  const give = tradeSide(action.give);
  const get = tradeSide(action.get);
  if (!give || !get) return fail(`Pick cards to give and to get (up to ${TRADE_MAX} of each)`);
  if (RESOURCES.some((r) => give[r] && get[r])) return fail('Offer and ask for different cards');
  if (!canAfford(g, seat, give)) return fail('You do not have those cards to give');
  // an offer goes to anyone (to: null) or to one other player
  const to = action.to === undefined || action.to === null ? null : action.to;
  if (to !== null && (!isInt(to, 0, g.players.length - 1) || to === seat)) return fail('Send the offer to another player');
  g.offerNo += 1;
  g.offer = { seat, give, get, to, id: g.offerNo, declined: [] };
  note(g, seat, 'offer', 0, { give: { ...give }, get: { ...get }, to });
  return { ok: true };
}

/**
 * The player an offer was sent to (or any other player, for an offer to anyone) counters it: their own terms go back to the
 * proposer, who then accepts or declines. The counter replaces the open offer.
 */
function counterOffer(g, seat, action) {
  if (g.phase !== 'main' || !g.offer) return fail('No trade is open');
  const open = g.offer;
  if (seat === open.seat) return fail('Wait for a reply, or cancel your offer');
  if (open.to !== null && open.to !== seat) return fail('That offer is for another player');
  if (action.offer !== open.id) return fail('That offer has changed. Look at its new terms first');
  const give = tradeSide(action.give);
  const get = tradeSide(action.get);
  if (!give || !get) return fail(`Pick cards to give and to get (up to ${TRADE_MAX} of each)`);
  if (RESOURCES.some((r) => give[r] && get[r])) return fail('Offer and ask for different cards');
  if (!canAfford(g, seat, give)) return fail('You do not have those cards to give');
  g.offerNo += 1;
  g.offer = { seat, give, get, to: open.seat, id: g.offerNo, declined: [] };
  note(g, seat, 'offer', 0, { give: { ...give }, get: { ...get }, to: open.seat, counter: true });
  return { ok: true };
}

/**
 * A player turns the open offer down. A direct offer closes for everyone; an offer to everyone stays open for the others,
 * and this player is recorded as having declined it. Logged either way.
 */
function declineOffer(g, seat, offerId) {
  if (g.phase !== 'main' || !g.offer) return fail('No trade is open');
  if (seat === g.offer.seat) return fail('Withdraw your own offer instead');
  if (g.offer.to !== null && g.offer.to !== seat) return fail('That offer is for another player');
  if (offerId !== g.offer.id) return fail('That offer has changed. Look at its new terms first');
  // once per offer: a repeat would only fill the log (pushing the offer out of it) and add trade time to the turn
  if (g.offer.declined.includes(seat)) return fail('You have already declined this offer');
  const from = g.offer.seat;
  note(g, seat, 'decline', 0, { from });
  emit(g, 'decline', seat, { from });
  if (g.offer.to === seat) g.offer = null;
  else g.offer.declined.push(seat);
  return { ok: true };
}

/** Another player accepts the open offer: the cards swap at once. */
function acceptOffer(g, seat, offerId) {
  if (g.phase !== 'main' || !g.offer) return fail('No trade is open');
  if (seat === g.offer.seat) return fail('You cannot accept your own offer');
  if (g.offer.to !== null && g.offer.to !== seat) return fail('That offer is for another player');
  // the accept names the offer it answers, so a replaced offer is never swapped on its old terms
  if (offerId !== g.offer.id) return fail('That offer has changed. Look at its new terms first');
  if (g.offer.declined.includes(seat)) return fail('You have already declined this offer'); // as the screen shows it
  const { give, get } = g.offer;
  const proposer = g.offer.seat;
  if (!canAfford(g, proposer, give)) { g.offer = null; return fail('The offer is no longer possible'); }
  if (!canAfford(g, seat, get)) return fail('You do not have the cards asked for');
  for (const r of RESOURCES) {
    g.hand[proposer][r] += (get[r] || 0) - (give[r] || 0);
    g.hand[seat][r] += (give[r] || 0) - (get[r] || 0);
  }
  g.offer = null;
  note(g, seat, 'deal', 0, { from: proposer, give: { ...give }, get: { ...get } });
  emit(g, 'trade', seat, { give, get, from: proposer });
  return { ok: true };
}

/** Play a development card (one per turn). A card bought this turn is not in devHand yet, so it cannot be played. */
function playDev(g, seat, action) {
  const card = action.card;
  if (!DEV_PLAYABLE.includes(card)) return fail('Pick a card to play');
  if (g.devPlayed) return fail('One development card per turn');
  if (g.devHand[seat][card] < 1) return fail('You have no such card to play (cards bought this turn wait until next turn)');
  if (card === 'road' && !roadSpots(g, seat).length) return fail('No road can be placed');
  if (card === 'plenty') {
    const take = action.take;
    if (!Array.isArray(take) || take.length !== 2 || take.some((r) => !RESOURCES.includes(r))) return fail('Pick two cards from the bank');
    const asked = take.reduce((m, r) => ({ ...m, [r]: (m[r] || 0) + 1 }), {});
    if (Object.entries(asked).some(([r, n]) => g.bank[r] < n)) return fail('The bank does not have those cards');
  }
  if (card === 'monopoly' && !RESOURCES.includes(action.res)) return fail('Pick the card to take from everyone');
  g.devHand[seat][card]--;
  g.devPlayed = true;
  g.offer = null;
  emit(g, 'dev', seat, { card });
  if (card === 'knight') {
    g.knights[seat]++;
    refreshArmy(g);
    note(g, seat, 'knight');
    // a knight played before the roll is resolved first, and then the turn goes on to the roll
    g.afterRobber = g.phase === 'roll' ? 'roll' : 'main';
    g.phase = 'robber';
  } else if (card === 'road') {
    note(g, seat, 'roadcard');
    g.freeRoads = Math.min(2, g.pieces.road - countOf(g, seat).roads);
    g.phase = 'free';
  } else if (card === 'plenty') {
    for (const r of action.take) { g.hand[seat][r]++; g.bank[r]--; }
    note(g, seat, 'plenty', 0, { took: action.take.map((r) => CARD_WORD[r]).join(' and ') });
  } else {
    // monopoly: every other player hands over all of that card
    let n = 0;
    for (let o = 0; o < g.players.length; o++) {
      if (o === seat) continue;
      n += g.hand[o][action.res];
      g.hand[seat][action.res] += g.hand[o][action.res];
      g.hand[o][action.res] = 0;
    }
    note(g, seat, 'monopoly', n);
  }
  return checkedWin(g, seat);
}

function applyMain(g, seat, action) {
  switch (action.type) {
    case 'buyDev': {
      if (!g.deck.length) return fail('No development cards left');
      if (!canAfford(g, seat, DEV_COST)) return fail('Not enough cards for a development card');
      pay(g, seat, DEV_COST);
      g.devNew[seat][g.deck.pop()]++;
      note(g, seat, 'buydev');
      emit(g, 'dev', seat, {});
      return checkedWin(g, seat);
    }
    case 'playDev':
      return playDev(g, seat, action);
    case 'propose':
      return propose(g, seat, action);
    case 'buildRoad': {
      const e = action.edge;
      if (!isInt(e, 0, g.board.edges.length - 1)) return fail('Pick an edge');
      if (countOf(g, seat).roads >= g.pieces.road) return fail('No roads left');
      if (!canAfford(g, seat, COST.road)) return fail('Not enough cards for a road');
      if (!roadLegal(g, seat, e)) return fail('A road must join your own roads or settlements');
      pay(g, seat, COST.road);
      g.edgeOwner[e] = seat;
      note(g, seat, 'road');
      emit(g, 'build', seat, { piece: 'road', at: e });
      refreshLongest(g);
      return checkedWin(g, seat);
    }
    case 'buildSettlement': {
      const v = action.vertex;
      if (!isInt(v, 0, g.board.verts.length - 1)) return fail('Pick a corner');
      if (countOf(g, seat).settlements >= g.pieces.settlement) return fail('No settlements left');
      if (!canAfford(g, seat, COST.settlement)) return fail('Not enough cards for a settlement');
      if (!settleLegal(g, seat, v)) return fail('A settlement needs a road of yours and two free corners apart');
      pay(g, seat, COST.settlement);
      g.vertOwner[v] = { seat, city: false };
      note(g, seat, 'settle');
      emit(g, 'build', seat, { piece: 'settlement', at: v });
      refreshLongest(g);
      return checkedWin(g, seat);
    }
    case 'buildCity': {
      const v = action.vertex;
      if (!isInt(v, 0, g.board.verts.length - 1)) return fail('Pick a corner');
      const o = g.vertOwner[v];
      if (!o || o.seat !== seat || o.city) return fail('Upgrade one of your settlements');
      if (countOf(g, seat).cities >= g.pieces.city) return fail('No cities left');
      if (!canAfford(g, seat, COST.city)) return fail('Not enough cards for a city');
      pay(g, seat, COST.city);
      o.city = true;
      note(g, seat, 'city');
      emit(g, 'build', seat, { piece: 'city', at: v });
      return checkedWin(g, seat);
    }
    case 'trade': {
      const { give, get } = action;
      if (!RESOURCES.includes(give) || !RESOURCES.includes(get) || give === get) return fail('Pick two different cards');
      const rate = bankRate(g, seat, give);
      if (g.hand[seat][give] < rate) return fail(`The bank takes ${rate} ${give} for one`);
      if (g.bank[get] < 1) return fail(`The bank has no ${get} left`);
      g.hand[seat][give] -= rate;
      g.bank[give] += rate;
      g.hand[seat][get]++;
      g.bank[get]--;
      note(g, seat, 'trade', 0, { give: { [give]: rate }, get: { [get]: 1 } });
      emit(g, 'trade', seat, { give, get });
      return { ok: true };
    }
    case 'endTurn':
      note(g, seat, 'end', 0, { skipped: !!action.timedOut });
      // nobody can place a piece any more, so no points can change: the most points wins (a tie has no winner)
      if (noBuildLeft(g)) {
        const vp = g.players.map((_, i) => vpOf(g, i));
        const top = Math.max(...vp);
        const leaders = vp.map((n, i) => (n === top ? i : -1)).filter((i) => i >= 0);
        g.phase = 'gameOver';
        g.winner = leaders.length === 1 ? leaders[0] : null;
        emit(g, 'over', g.winner);
        return { ok: true };
      }
      // an open offer ends with the turn; cards bought this turn can be played from the next turn
      g.offer = null;
      g.devPlayed = false;
      for (const k of DEV_KINDS) { g.devHand[seat][k] += g.devNew[seat][k]; g.devNew[seat][k] = 0; }
      g.phase = 'roll';
      g.turn = (g.turn + 1) % g.players.length;
      g.turnNo++;
      // points can reach the target on someone else's turn (a rival's settlement cut a road and handed over the longest road):
      // the win counts when that player's turn comes round
      checkWin(g, g.turn);
      return { ok: true };
    default:
      return fail('Not a move you can make now');
  }
}

/** True when no seat has a legal settlement, city or road left (the piece limits are part of the check), and the development
 *  deck is empty. While cards are left, someone can still roll for wool, grain and stone and buy points or knights. */
function buildOver(g) {
  const devOpen = g.deck.length > 0;
  return !devOpen && Array.from({ length: g.players.length }, (_, s) => buildLegal(g, s)).every((l) => !l.settle.length && !l.city.length && !l.road.length);
}

/** Nothing left to build, and no knight in a hand (or bought and waiting): a knight can still change the largest army. */
function noBuildLeft(g) {
  const knightHeld = Array.from({ length: g.players.length }, (_, s) => g.devHand[s].knight + g.devNew[s].knight > 0).some(Boolean);
  return !knightHeld && buildOver(g);
}

/**
 * Once nothing else is left to build, a knight still in the turn player's hand must be played before the roll, or the game
 * would never end (a knight held blocks the end). Only the turn player's own unplayed knight is forced.
 */
function forcedPlay(g) {
  if (g.phase !== 'roll' || g.devPlayed || !g.devHand[g.turn].knight || !buildOver(g)) return null;
  return { playerId: g.players[g.turn].id, action: { type: 'playDev', card: 'knight' } };
}

function checkedWin(g, seat) {
  checkWin(g, seat);
  return { ok: true };
}

/**
 * Apply one player's action. Returns { ok: true } or { ok: false, error }. The rng is used for the dice and for a steal.
 */
function applyAction(g, playerId, action, rng) {
  if (g.phase === 'gameOver') return fail('The game is over');
  const seat = seatOf(g, playerId);
  if (seat < 0) return fail('You are not playing');
  if (!action || typeof action !== 'object') return fail('Invalid action');
  // any other player may take up the open trade offer during the turn (it is not their move to make)
  if (action.type === 'acceptOffer') return acceptOffer(g, seat, action.offer);
  if (action.type === 'counter') return counterOffer(g, seat, action);
  if (action.type === 'cancelOffer') {
    // the proposer withdraws it; the player it was sent to can decline it; the turn player can clear it
    if (!g.offer || (g.offer.seat !== seat && g.offer.to !== seat && g.turn !== seat)) return fail('No trade of yours is open');
    // the id names the offer the player saw, so a late cancel cannot clear a replacement offer
    if (action.offer !== g.offer.id) return fail('That trade has already changed');
    if (seat !== g.offer.seat) return declineOffer(g, seat, action.offer);
    note(g, seat, 'cancel');
    g.offer = null;
    return { ok: true };
  }
  if (action.type === 'declineOffer') return declineOffer(g, seat, action.offer);
  if (!awaitingSeats(g).includes(seat)) return fail('Not your move');
  switch (g.phase) {
    case 'setup':
      return applySetup(g, seat, action);
    case 'discard':
      return applyDiscard(g, seat, action);
    case 'robber':
      return applyRobber(g, seat, action, rng);
    case 'steal':
      return applySteal(g, seat, action, rng);
    case 'free':
      return applyFree(g, seat, action);
    case 'roll': {
      // a knight may be played before the roll; nothing else may
      if (action.type === 'playDev' && action.card === 'knight') return playDev(g, seat, action);
      if (action.type !== 'roll') return fail('Roll the dice first');
      // the turn player's knight must be played first once nothing else can be built (enforced here, not only by the scheduler)
      if (forcedPlay(g)) return fail('Play your knight first');
      const d = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
      const sum = d[0] + d[1];
      g.dice = d;
      note(g, seat, 'roll', sum);
      emit(g, 'roll', seat, { dice: d, sum });
      if (sum === 7) {
        g.owed = g.hand.map((h) => (total(h) > g.handLimit ? Math.floor(total(h) / 2) : 0));
        g.phase = g.owed.some((n) => n > 0) ? 'discard' : 'robber';
      } else {
        produce(g, sum);
        g.phase = 'main';
      }
      return { ok: true };
    }
    case 'main':
      if (seat !== g.turn) return fail('Not your turn');
      return applyMain(g, seat, action);
    default:
      return fail('Not a move you can make now');
  }
}

/** The moves the seat can make right now, for the table to highlight. */
function legalFor(g, seat) {
  const out = { settle: [], city: [], road: [], robber: [] };
  if (g.phase === 'setup') {
    if (g.setupVertex === null) out.settle = g.board.verts.map((_, v) => v).filter((v) => canSettle(g, v));
    else out.road = g.board.verts[g.setupVertex].edges.filter((e) => g.edgeOwner[e] === null);
  } else if (g.phase === 'robber') {
    out.robber = g.board.hexes.map((_, hex) => hex).filter((hex) => hex !== g.robber).map((hex) => ({ hex, victims: victimsOf(g, seat, hex) }));
  } else if (g.phase === 'steal') {
    out.victims = victimsOf(g, seat, g.robber);
  } else if (g.phase === 'free') {
    out.road = roadSpots(g, seat);
  } else if (g.phase === 'main') {
    Object.assign(out, buildLegal(g, seat));
  }
  return out;
}

/** The settlements, cities and roads the seat could place now, ignoring the phase (the piece limits are part of the check). */
function buildLegal(g, seat) {
  const out = { settle: [], city: [], road: [] };
  // a piece the seat has used up is not offered (the limits are part of the legal moves)
  const c = countOf(g, seat);
  if (c.settlements < g.pieces.settlement) out.settle = g.board.verts.map((_, v) => v).filter((v) => settleLegal(g, seat, v));
  if (c.cities < g.pieces.city) out.city = g.vertOwner.map((o, v) => (o && o.seat === seat && !o.city ? v : -1)).filter((v) => v >= 0);
  if (c.roads < g.pieces.road) out.road = g.board.edges.map((_, e) => e).filter((e) => roadLegal(g, seat, e));
  return out;
}

function offerView(g, me) {
  const o = g.offer;
  const party = o.to === null || me === o.seat || me === o.to;
  return { id: o.id, from: o.seat, to: o.to, declined: (o.declined || []).slice(), give: party ? { ...o.give } : {}, get: party ? { ...o.get } : {} };
}

/** The log as one seat may see it: the terms of a one-to-one offer stay with the two players, as in the offer box. A completed
 *  deal is public (the cards change hands at the table). */
function logFor(g, me) {
  return g.log.map((e) => {
    if (e.kind !== 'offer' || e.to === null || e.to === undefined || me === e.seat || me === e.to) return e;
    const { give, get, ...rest } = e;
    return rest;
  });
}

function viewFor(g, playerId) {
  const me = seatOf(g, playerId);
  const log = logFor(g, me);
  const myTurn = me >= 0 && awaitingSeats(g).includes(me);
  return {
    phase: g.phase,
    turn: g.turn,
    batch: g.turnNo,
    me,
    myTurn,
    target: g.target,
    handLimit: g.handLimit,
    bank: { ...g.bank },
    devLeft: g.deck.length,
    devPlayed: g.devPlayed,
    // the turn player must play a held knight before the roll (only the turn player is told: the knight is hidden from others)
    mustPlayKnight: me === g.turn && forcedPlay(g) !== null,
    freeRoads: g.freeRoads,
    players: g.players.map((p, i) => {
      const c = countOf(g, i);
      // victory cards stay hidden until the game is over; only the number of development cards is public
      return {
        id: p.id, name: p.name, vp: g.phase === 'gameOver' ? vpOf(g, i) : publicVpOf(g, i), settlements: c.settlements, cities: c.cities, roads: c.roads,
        road: longestRoad(g, i), cards: total(g.hand[i]), longest: g.longest === i, owed: g.owed[i],
        knights: g.knights[i], army: g.army === i, devCards: devTotal(g.devHand[i]) + devTotal(g.devNew[i]),
      };
    }),
    // an offer to one player is private: its terms go only to the proposer and that player (anyone else sees that it exists)
    offer: g.offer ? offerView(g, me) : null,
    dev: me >= 0 ? { playable: { ...g.devHand[me] }, fresh: { ...g.devNew[me] } } : null,
    board: {
      hexes: g.board.hexes.map((h) => ({ x: h.x, y: h.y, res: h.res, num: h.num, verts: h.verts })),
      verts: g.board.verts.map((v) => ({ x: v.x, y: v.y })),
      edges: g.board.edges.map((e) => [e.a, e.b]),
      harbors: g.board.harbors.map((h) => ({ type: h.type, edge: h.edge, verts: h.verts })),
    },
    buildings: g.vertOwner.map((o) => (o ? { seat: o.seat, city: o.city } : null)),
    roads: g.edgeOwner.slice(),
    robber: g.robber,
    dice: g.dice,
    hand: me >= 0 ? { ...g.hand[me] } : null,
    rates: me >= 0 ? Object.fromEntries(RESOURCES.map((r) => [r, bankRate(g, me, r)])) : null,
    owed: me >= 0 ? g.owed[me] : 0,
    legal: myTurn || (g.phase === 'setup' && me >= 0 && awaitingSeats(g).includes(me)) ? legalFor(g, me) : null,
    setupVertex: g.setupVertex,
    // the whole log (up to 60 entries), oldest first; the table shows the last two and the full list on request
    log,
    playLog: log.map((e) => logLine(g, e)),
    event: g.event,
    winner: g.winner,
  };
}

/** Points that the table computes for each seat (public, so the result is the same for everyone). */
function results(g) {
  const vp = g.players.map((_, i) => vpOf(g, i));
  // place 1 is the declared winner (a longest-road hand-over can lift a rival to the target during another seat's build);
  // the other seats rank by points below the winner, and ties share a place
  const base = g.winner === null ? 1 : 2;
  const ahead = (i) => vp.filter((v, j) => j !== i && j !== g.winner && v > vp[i]).length;
  return g.players.map((_, i) => ({ score: vp[i], winner: g.winner === i, place: g.winner === i ? 1 : base + ahead(i) }));
}

/** The move a bot would make now. Always a legal move for the phase: the turn can always end. */
/** A bot answers an offer sent to it: it accepts when it gets at least as many cards as it gives, and both sides can pay. */
function botOfferReply(g, seat) {
  const o = g.offer;
  const gets = RESOURCES.reduce((n, r) => n + (o.give[r] || 0), 0);
  const pays = RESOURCES.reduce((n, r) => n + (o.get[r] || 0), 0);
  const fair = gets >= pays && canAfford(g, seat, o.get) && canAfford(g, o.seat, o.give);
  return fair ? { type: 'acceptOffer', offer: o.id } : { type: 'declineOffer', offer: o.id };
}

/**
 * The move for a player whose time ran out while they are still at the table. Only the forced moves are made for them:
 * a turn player's main phase ends (the turn is skipped; no building or trading for them), and an offer waiting for an
 * answer is declined. Anything else the phase demands (setup, roll, discard, robber, steal, road building) is what a bot would do.
 */
function timeoutAction(g, playerId, rng) {
  const seat = seatOf(g, playerId);
  if (g.phase === 'main' && seat === g.turn) return { type: 'endTurn', timedOut: true };
  if (g.phase === 'main' && g.offer && g.offer.to === seat) return { type: 'declineOffer', offer: g.offer.id };
  return botAction(g, playerId, rng);
}

/** What a corner is worth to a seat: how often its lands pay, more for goods the seat does not get yet, and a little for a harbour. */
function spotValue(g, seat, v) {
  const got = new Set();
  g.vertOwner.forEach((o, x) => { if (o && o.seat === seat) for (const i of g.board.verts[x].hexes) got.add(g.board.hexes[i].res); });
  let s = 0;
  for (const res of new Set(g.board.verts[v].hexes.map((i) => g.board.hexes[i].res))) if (res !== DESERT) s += got.has(res) ? 0.5 : 2;
  for (const i of g.board.verts[v].hexes) s += PIPS[g.board.hexes[i].num] || 0;
  return s + (g.board.harbors.some((h) => h.verts.includes(v)) ? 0.8 : 0);
}
/** What a road is worth: the best free corner it reaches, counted less for each road still needed to get there. */
function roadValue(g, seat, edge, from = null) {
  const step = (e, v) => (g.board.edges[e].a === v ? g.board.edges[e].b : g.board.edges[e].a);
  const { a, b } = g.board.edges[edge];
  const reached = (v) => g.board.verts[v].edges.some((e) => g.edgeOwner[e] === seat) || (g.vertOwner[v] && g.vertOwner[v].seat === seat);
  let best = 0;
  for (const end of from === null ? [a, b].filter((v) => !reached(v)) : [step(edge, from)]) {
    if (g.vertOwner[end] && g.vertOwner[end].seat !== seat) continue; // somebody else's town closes the way
    if (canSettle(g, end)) best = Math.max(best, spotValue(g, seat, end));
    for (const e of g.board.verts[end].edges) if (e !== edge && g.edgeOwner[e] === null) { const w = step(e, end); if (canSettle(g, w)) best = Math.max(best, spotValue(g, seat, w) * 0.7); }
  }
  return best;
}

function botAction(g, playerId, rng) {
  const seat = seatOf(g, playerId);
  // an offer made to this bot is answered first, also a counter-offer made to the turn player (it was left open until the turn ended)
  if (g.phase === 'main' && g.offer && g.offer.to === seat) return botOfferReply(g, seat);
  const pips = (v) => g.board.verts[v].hexes.reduce((n, i) => n + (PIPS[g.board.hexes[i].num] || 0), 0);
  const best = (list, score) => list.reduce((b, x) => (b === null || score(x) > score(b) ? x : b), null);
  switch (g.phase) {
    case 'setup': {
      if (g.setupVertex === null) {
        const spots = g.board.verts.map((_, v) => v).filter((v) => canSettle(g, v));
        return { type: 'setupSettlement', vertex: choose(rng, spots, (v) => spotValue(g, seat, v)) };
      }
      const edges = g.board.verts[g.setupVertex].edges.filter((e) => g.edgeOwner[e] === null);
      return { type: 'setupRoad', edge: choose(rng, edges, (e) => roadValue(g, seat, e, g.setupVertex)) };
    }
    case 'roll':
      if (!g.devPlayed && g.devHand[seat].knight) return { type: 'playDev', card: 'knight' };
      return { type: 'roll' };
    case 'free':
      return { type: 'buildRoad', edge: choose(rng, legalFor(g, seat).road, (e) => roadValue(g, seat, e)) };
    case 'discard': {
      const cards = emptyHand();
      const h = { ...g.hand[seat] };
      for (let i = 0; i < g.owed[seat]; i++) {
        const r = RESOURCES.reduce((b, x) => (h[x] > 0 && (b === null || h[x] > h[b]) ? x : b), null);
        cards[r]++;
        h[r]--;
      }
      return { type: 'discard', cards };
    }
    case 'robber': {
      const hexes = g.board.hexes.map((_, i) => i).filter((i) => i !== g.robber);
      // where it costs the others most, the leaders above all, and never on the bot's own land if it can be helped
      const hurt = (i) => (PIPS[g.board.hexes[i].num] || 0) * g.board.hexes[i].verts.reduce((n, v) => { const o = g.vertOwner[v]; return !o ? n : o.seat === seat ? n - 20 : n + (o.city ? 2 : 1) * (1 + publicVpOf(g, o.seat) / 5); }, 0);
      const hex = choose(rng, hexes, hurt);
      return { type: 'robber', hex };
    }
    case 'steal': {
      // the player who is furthest ahead on that land, then the one with the most cards
      const victims = victimsOf(g, seat, g.robber);
      return { type: 'steal', victim: best(victims, (o) => (total(g.hand[o]) ? 10 : 0) + publicVpOf(g, o) + total(g.hand[o]) / 20) };
    }
    case 'main': {
      const legal = legalFor(g, seat);
      if (legal.city.length && canAfford(g, seat, COST.city)) return { type: 'buildCity', vertex: choose(rng, legal.city, pips) };
      if (legal.settle.length && canAfford(g, seat, COST.settlement)) return { type: 'buildSettlement', vertex: choose(rng, legal.settle, (v) => spotValue(g, seat, v)) };
      // a road is for reaching a corner: with one in reach already, timber and clay are kept for the town, unless the hand is getting full
      if (legal.road.length && canAfford(g, seat, COST.road) && countOf(g, seat).roads < g.pieces.road && (!legal.settle.length || total(g.hand[seat]) > 7)) {
        const edge = choose(rng, legal.road, (e) => roadValue(g, seat, e));
        if (roadValue(g, seat, edge) > 0 || total(g.hand[seat]) > 5) return { type: 'buildRoad', edge };
      }
      // development cards: buy one when the cards allow, then play the ones that help (one per turn)
      if (g.deck.length && canAfford(g, seat, DEV_COST)) return { type: 'buyDev' };
      const held = g.devHand[seat];
      if (!g.devPlayed) {
        if (held.knight) return { type: 'playDev', card: 'knight' };
        if (held.road && legal.road.length) return { type: 'playDev', card: 'road' };
        const others = (r) => g.hand.reduce((n, h, o) => n + (o === seat ? 0 : h[r]), 0);
        const top = RESOURCES.reduce((b, r) => (others(r) > others(b) ? r : b), RESOURCES[0]);
        if (held.monopoly && others(top) > 0) return { type: 'playDev', card: 'monopoly', res: top };
        const inBank = RESOURCES.filter((r) => g.bank[r] > 0).sort((a, b) => g.hand[seat][a] - g.hand[seat][b]);
        if (held.plenty && inBank.length >= 2) return { type: 'playDev', card: 'plenty', take: inBank.slice(0, 2) };
      }
      // short of cards for the next build: trade a card that is spare (beyond that build's cost) for one it lacks
      const want = [['city', COST.city, legal.city.length], ['settlement', COST.settlement, legal.settle.length], ['road', COST.road, legal.road.length]];
      for (const [, cost, possible] of want) {
        if (!possible) continue;
        const lacks = RESOURCES.find((r) => g.hand[seat][r] < (cost[r] || 0) && g.bank[r] > 0);
        if (!lacks) continue;
        const give = RESOURCES.filter((r) => (g.hand[seat][r] - (cost[r] || 0)) >= bankRate(g, seat, r))
          .sort((a, b) => g.hand[seat][b] - g.hand[seat][a])[0];
        if (give) return { type: 'trade', give, get: lacks };
      }
      return { type: 'endTurn' };
    }
    default:
      return { type: 'endTurn' };
  }
}

module.exports = {
  SEATS, SEATS_MIN, SEATS_MAX, setupOrder, LAYOUTS, layoutFor, RESOURCES, DESERT, TARGET, PIECES, COST, PIPS, POINTS, HAND_LIMITS, DEV_DECK, DEV_COST, ARMY_MIN, ARMY_BONUS, TRADE_MAX, BANK_START, produce,
  createGame, applyAction, awaiting, botAction, timeoutAction, forcedPlay, viewFor, results,
  buildTopology, longestRoad, bankRate, vpOf, countOf, victimsOf, canSettle, roadLegal, settleLegal, legalFor, awaitingSeats,
};
