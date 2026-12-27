'use strict';
// The public half of a 2048-bit RSA pair as Google publishes it. Read from the key's bytes, not with export({ format: 'jwk' }): on
// Node 20 that call can freeze the whole process when memory is cleared in the middle of it, which stopped the CI job now and then.
const jwk = (pair, kid) => {
  const der = pair.publicKey.export({ format: 'der', type: 'pkcs1' }); // SEQUENCE { INTEGER n (a zero byte, then 256 bytes), INTEGER e }
  if (der.length !== 270) throw new Error('expected a 2048-bit key with exponent 65537');
  return { kty: 'RSA', n: der.subarray(9, 265).toString('base64url'), e: der.subarray(267).toString('base64url'), kid, alg: 'RS256', use: 'sig' };
};
module.exports = { jwk };
