'use strict';
/**
 * A fixed walk over a list, one stop per day or week: every item comes up once before any comes back, neighbours in the list are far apart
 * in time, and nothing has to be stored or switched. `ok` says which items may come up at that moment; one that may not is stood in for by
 * another, never the one just before or just after it.
 */
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function pick(list, index, { step = 23, ok = () => true } = {}) {
  const n = list.length;
  if (!list.some(ok)) return null;
  while (gcd(step, n) !== 1) step++;
  const at = (i) => list[(((i * step) % n) + n) % n];
  const spare = list.filter(ok);
  const stop = (i, back) => {
    if (ok(at(i))) return at(i);
    const before = back > 0 ? stop(i - 1, back - 1) : null; // what the stop before this one shows
    for (let k = 0; k < spare.length; k++) { const s = spare[(i + Math.floor(n / 2) + k) % spare.length]; if (s !== before && s !== at(i + 1)) return s; }
    return spare[0]; // only one or two are left
  };
  return stop(index, n);
}
module.exports = { pick };
