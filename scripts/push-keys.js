'use strict';
// Makes the key pair for phone and browser notifications. Run once, and put the three lines in the server's environment. Keep the private key secret;
// a new pair means every player has to turn notifications on again.
const { publicKey, privateKey } = require('../lib/webPush').makeKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\nVAPID_SUBJECT=https://playtableverse.com`);
