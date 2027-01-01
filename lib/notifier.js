'use strict';
/**
 * Tells people who are not looking at Tableverse that something needs them. Three kinds (lib/reminders.js adds three more), each with its own switch for the player:
 * turn (it is your turn in a game with other people), friends (a friend opened a table), invites (requests, invitations, game nights, cups).
 * Nobody who has the page open in front of them is told, and "a friend opened a table" comes at most once in three hours.
 */
const TURN_WAIT_MS = 8000;               // somebody who just looked away gets a moment before the phone buzzes
const TURN_GAP_MS = 45 * 1000;           // for one table
const FRIENDS_GAP_MS = 3 * 60 * 60 * 1000;
const TABLE_WAIT_MS = 45 * 1000;         // a table must still be open after this long before friends hear of it

function createNotifier({ sender, store, isWatching, now = Date.now, log = console, turnWaitMs = TURN_WAIT_MS, tableWaitMs = TABLE_WAIT_MS }) {
  const turns = new Map();   // `${room}:${player}` -> { timer, sentAt }
  const heard = new Map();   // player -> when they last heard of a friend's table
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); if (t.unref) t.unref(); timers.add(t); return t; };

  /** message: { title, body, url, tag }. Only people who are not watching get it. */
  async function tell(playerIds, kind, message, opts = {}) {
    if (!sender) return 0;
    try {
      const ids = [...new Set([].concat(playerIds))].filter((id) => id && !isWatching(id));
      const devices = ids.length ? await store.devicesFor(ids, kind) : [];
      const results = await Promise.all(devices.map(async (d) => [d.id, await sender.send(d, message, opts)]));
      const gone = results.filter(([, r]) => r === 'gone').map(([id]) => id);
      if (gone.length) await store.forget(gone);
      return results.filter(([, r]) => r === 'sent').length;
    } catch (e) { log.error('[push] could not notify: ' + e.message); return 0; }
  }

  /** After every change at a table: `waiting` are the accounts whose turn it is, `stillWaiting` asks again when the wait is over. */
  function turn(room, waiting, { title, stillWaiting }) {
    if (!sender) return;
    for (const id of waiting) {
      const key = `${room.code}:${id}`, t = turns.get(key) || { timer: null, sentAt: 0 };
      if (t.timer || isWatching(id) || now() - t.sentAt < TURN_GAP_MS) continue;
      t.timer = later(() => {
        t.timer = null;
        if (isWatching(id) || !stillWaiting(id)) return;
        t.sentAt = now();
        void tell(id, 'turn', { title, body: 'It is your turn.', url: `/#${room.code}`, tag: `turn-${room.code}` }, { ttl: 120, urgent: true });
      }, turnWaitMs);
      turns.set(key, t);
    }
  }
  const forgetRoom = (code) => { for (const [k, t] of turns) if (k.startsWith(code + ':')) { clearTimeout(t.timer); turns.delete(k); } };

  /** A public table was opened. `open()` says what to tell when it is still there a little later: { title, body, url }, or null. */
  function tableOpened(hostId, open) {
    if (!sender) return;
    later(async () => {
      try {
        const message = open();
        if (!message) return;
        const ids = (await store.friendsToTell(hostId)).filter((id) => !isWatching(id) && now() - (heard.get(id) || -Infinity) >= FRIENDS_GAP_MS);
        for (const id of ids) heard.set(id, now());
        if (heard.size > 5000) for (const [id, at] of heard) if (now() - at > FRIENDS_GAP_MS) heard.delete(id);
        await tell(ids, 'friends', { ...message, tag: 'friends' }, { ttl: 900 });
      } catch (e) { log.error('[push] could not tell friends: ' + e.message); }
    }, tableWaitMs);
  }

  /** The test from Settings, to one device and shown even to somebody who is looking. Answers as the sender does. `wait`: the app shows nothing while it is open, so it gets a moment to be closed. */
  async function test(device, { wait = 0 } = {}) {
    if (!sender) return 'failed';
    const go = async () => {
      const r = await sender.send(device, { title: 'Tableverse', body: 'Notifications work on this device.', url: '/', tag: 'test', test: true }, { ttl: 120, urgent: true });
      if (r === 'gone') await store.forget([device.id]);
      return r;
    };
    if (!wait) return go();
    later(() => { go().catch((e) => log.error('[push] could not send a test: ' + e.message)); }, wait);
    return 'sent';
  }

  const close = () => { for (const t of timers) clearTimeout(t); timers.clear(); turns.clear(); };
  return { enabled: Boolean(sender), publicKey: sender ? sender.publicKey : null, app: Boolean(sender && sender.app), tell, test, turn, forgetRoom, tableOpened, close };
}

module.exports = { createNotifier };
