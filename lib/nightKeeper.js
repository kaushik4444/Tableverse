'use strict';
/**
 * Keeps the time of planned game nights: a reminder a quarter of an hour before, and at the hour itself the table opens. One timer, set for
 * the next thing to do; the database is read when the server starts and when a plan changes, never on a schedule, so it can sleep.
 */
const REMIND_MS = 15 * 60 * 1000;
const LATE_MS = 30 * 60 * 1000;      // a server that was down at the hour still opens a night that began less than this long ago
const LONGEST = 6 * 60 * 60 * 1000;  // setTimeout cannot wait longer than 24 days; look again after this long

function createNightKeeper({ store, onRemind, onOpen, now = Date.now, log = console }) {
  let nights = [], timer = null, stopped = false, busy = Promise.resolve();
  const due = (n) => (n.reminded || n.startsAt - now() <= 0 ? n.startsAt : n.startsAt - REMIND_MS);

  function arm() {
    clearTimeout(timer); timer = null;
    if (stopped || !nights.length) return;
    timer = setTimeout(tick, Math.max(0, Math.min(LONGEST, Math.min(...nights.map(due)) - now())));
    if (timer.unref) timer.unref();
  }
  async function tick() {
    for (const n of nights.filter((x) => due(x) <= now())) {
      const opening = n.startsAt <= now();
      if (opening) nights = nights.filter((x) => x !== n); else n.reminded = true;
      try {
        if (opening && now() - n.startsAt > LATE_MS) continue;
        if (!(await store.mark(n.id, opening ? 'opened' : 'reminded'))) continue; // called off, or another server did it
        const night = await store.nightFor(n.id);
        if (night) await (opening ? onOpen(night) : onRemind(night));
      } catch (e) { log.error('[nights] a game night step failed: ' + e.message); }
    }
    arm();
  }
  /** Reads the plans again: at the start, and after somebody plans or calls off a night. Reads run one after another. */
  function refresh() {
    busy = busy.then(async () => { if (!stopped) { nights = await store.upcoming(now()); arm(); } }).catch((e) => log.error('[nights] could not read the game nights: ' + e.message));
    return busy;
  }
  return { refresh, stop() { stopped = true; clearTimeout(timer); nights = []; }, size: () => nights.length };
}

module.exports = { createNightKeeper, REMIND_MS };
