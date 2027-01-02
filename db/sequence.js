'use strict';

// Runs async tasks one after another. A request that starts several queries at once checks out several pool
// connections at once; under load that empties the pool and the rest wait for a connection until they time out.
async function inOrder(tasks) {
  const out = [];
  for (const task of tasks) out.push(await task());
  return out;
}

module.exports = { inOrder };
