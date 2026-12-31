'use strict';
/** An error in a player's page (public/page-errors.js), written to the server's log so that the admin console and the alerts see it.
 *  It holds what broke and where in our own files: no name, no address of the player, nothing typed. */
const { createLogger } = require('./log');
const line = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The report as fields for the log, or null when there is nothing to report. */
function cleanPageError(body) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const message = line(b.message, 200);
  if (!message) return null;
  return { message, at: line(b.at, 120), stack: line(b.stack, 800), browser: line(b.browser, 40) };
}
const pageLog = createLogger({ component: 'page' });
module.exports = { cleanPageError, reportPageError: (e) => pageLog.error('page.error', e) };
