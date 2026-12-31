'use strict';
/** Words of Name Place Animal Thing that tables voted on and are not on the game's list (migration 060). No player is stored with them. */
const db = require('./pool');
const words = require('../games/placeanimal/words');
const { mask } = require('../lib/wordFilter');
const MOST_NEW = 5000, KEEP_DAYS = 180;

/** Counts the words of a round: [{ box, word, approved }]. A word with a masked insult in it, or anything that is not a word, is left out. */
async function note(list) {
  if (!db.hasDatabase()) return;
  for (const { box, word, approved } of list) {
    if (!words.suggestable(box, word) || words.knows(box, word) || mask(word) !== word) continue;
    await db.query(
      `INSERT INTO learned_words (box, word, shown, approved, refused)
         SELECT $1::varchar, $2::varchar, $3::varchar, $4::int, $5::int WHERE EXISTS (SELECT 1 FROM learned_words WHERE box = $1::varchar AND word = $2::varchar) OR (SELECT COUNT(*) FROM learned_words WHERE status = 'new') < ${MOST_NEW}
       ON CONFLICT (box, word) DO UPDATE SET approved = learned_words.approved + $4::int, refused = learned_words.refused + $5::int, last_at = NOW()`,
      [box, words.plain(word), word, approved ? 1 : 0, approved ? 0 : 1]);
  }
}

/** Puts the words an admin accepted on the game's list, and takes off any that were turned down since. */
async function load() {
  if (!db.hasDatabase()) return;
  for (const r of (await db.query("SELECT box, word, status FROM learned_words WHERE status <> 'new'")).rows) words.learn(r.box, r.word, r.status === 'in');
}

/** For the admin console: words tables approved and nobody has decided on, the most approved first, and the words already added. */
async function review() {
  const [open, added] = await Promise.all([
    db.query("SELECT box, word, shown, approved, refused FROM learned_words WHERE status = 'new' AND approved > 0 ORDER BY approved DESC, refused, last_at DESC, word LIMIT 100"),
    db.query("SELECT box, word, shown FROM learned_words WHERE status = 'in' ORDER BY last_at DESC, word LIMIT 100"),
  ]);
  const named = (r) => ({ ...r, boxName: words.BOX[r.box] || r.box });
  return { open: open.rows.map(named), added: added.rows.map(named) };
}

/** An admin's decision: on the list ('in') or not ('out'). Returns false when the word is not in the table. */
async function decide({ actorId, box, word, status }) {
  if (!['in', 'out'].includes(status) || !words.BOX[box]) return false;
  const done = await db.withTransaction(async (c) => {
    const r = await c.query('UPDATE learned_words SET status = $3, last_at = NOW() WHERE box = $1 AND word = $2 RETURNING shown', [box, String(word || ''), status]);
    if (!r.rows.length) return false;
    await c.query('INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)', [actorId, 'word.decide', 'word', `${box}:${word}`.slice(0, 64), JSON.stringify({ status })]);
    return true;
  });
  if (done) words.learn(box, word, status === 'in');
  return done;
}

const purgeStale = async () => (await db.query(`DELETE FROM learned_words WHERE status = 'new' AND last_at < NOW() - INTERVAL '${KEEP_DAYS} days'`)).rowCount;

module.exports = { note, load, review, decide, purgeStale };
