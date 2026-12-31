'use strict';
/**
 * The notifications that nobody else sets off: a team's last day in the weekly table challenge, news about Tableverse, and the daily puzzle.
 * Once a day in the late afternoon, and never more than one for each player and day. Each kind has its own switch (db/notify.js).
 *  - challenge: on Sunday, to teams that are not there yet.
 *  - news: the newest entry of What's new, at most once a week.
 *  - daily: every day to people who played it in the last two weeks, on Saturday to everybody else, and never when today's is done.
 */
const { dayOf, shiftDay, streaksOf, DAY } = require('./dailyPuzzle');
const { weekOf } = require('./tableChallenge');
const ZONE = 'Europe/Berlin', HOUR = 16, LATEST = 20; // 16:00 in Berlin is the evening in India and the morning in New York
const CHUNK = 200, NEWS_GAP_DAYS = 7, NEWS_FRESH_DAYS = 14;

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' });
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

function createReminders({ store, notifier, releases = () => [], dailyOn = () => true, now = Date.now, log = console, everyMs = 10 * 60 * 1000 }) {
  let doneDay = '', timer = null, first = null;

  async function tellAll(ids, kind, message, told) {
    const fresh = [...new Set(ids)].filter((id) => !told.has(id));
    for (const id of fresh) told.add(id);
    for (let i = 0; i < fresh.length; i += CHUNK) await notifier.tell(fresh.slice(i, i + CHUNK), kind, message, { ttl: 6 * 3600, quiet: true });
    return fresh.length;
  }

  async function run(day) {
    const told = new Set(), weekday = new Date(day + 'T12:00:00Z').getUTCDay(), out = { challenge: 0, news: 0, daily: 0 };
    if (weekday === 0) out.challenge = await tellAll(await store.challengeAudience(weekOf(Date.parse(day + 'T12:00:00Z'))), 'challenge', { title: 'Table challenge', body: 'Last day this week. Play a game with your team to reach the goal.', url: '/#challenge', tag: 'challenge' }, told);
    const newest = releases()[0], last = await store.lastNews(); // { release, sentOn } or null
    if (newest && newest.title && daysBetween(newest.date, day) >= 0 && daysBetween(newest.date, day) <= NEWS_FRESH_DAYS
      && (!last || (newest.date > last.release && daysBetween(last.sentOn, day) >= NEWS_GAP_DAYS))) {
      await store.saveNews(newest.date, day); // first, so a restart in the middle never sends it twice
      out.news = await tellAll(await store.wanting('news'), 'news', { title: 'New in Tableverse', body: newest.title, url: '/#news', tag: 'news' }, told);
    }
    if (dailyOn()) {
      const regularSince = shiftDay(day, -14), byStreak = new Map();
      for (const p of await store.dailyAudience(day)) {
        if (!(p.last && p.last >= regularSince) && weekday !== 6) continue;
        const streak = streaksOf(p.solved, day).current;
        byStreak.set(streak, [...(byStreak.get(streak) || []), p.id]);
      }
      for (const [streak, ids] of byStreak) out.daily += await tellAll(ids, 'daily', { title: 'Daily puzzle', body: streak >= 2 ? `You solved ${streak} days in a row. Today’s puzzle keeps it going.` : 'Today’s puzzle is waiting. It is the same one for everybody.', url: '/#daily', tag: 'daily' }, told);
    }
    return out;
  }

  /** Runs once a day inside the window. The day is claimed in the database, so a restart does not send everything again. */
  async function tick() {
    if (!notifier.enabled) return null;
    const at = now(), hour = Number(clock.format(at)), day = dayOf(at);
    if (hour < HOUR || hour >= LATEST || doneDay === day) return null;
    try {
      if (!await store.claimDay(day)) { doneDay = day; return null; }
      doneDay = day;
      return await run(day);
    } catch (e) { log.error('[push] the daily reminders failed: ' + e.message); return null; }
  }
  return { tick, start() { if (!timer && notifier.enabled) { timer = setInterval(tick, everyMs); timer.unref(); first = setTimeout(tick, 60 * 1000); first.unref(); } }, stop() { clearInterval(timer); clearTimeout(first); timer = null; } }; // soon after a start too: a server that sleeps when nobody visits is not awake for long
}

/** The dates of What's new with their first entry, newest first, read from the file the page uses. */
function releasesIn(source) {
  const window = {};
  require('vm').runInNewContext(source, { window }, { timeout: 1000 });
  return (window.TV_RELEASES || []).map((r) => ({ date: r.date, title: (r.items.find((i) => i.level === 'major' && !i.voice) || {}).title || '' }));
}

module.exports = { createReminders, releasesIn };
