'use strict';
const fs = require('fs');
const path = require('path');
const { createLogger } = require('../lib/log');

const dbLog = createLogger({ component: 'db' });

// Automatically read .env into process.env if present. .env.local is deliberately NOT read here: the local development
// tools (scripts/dev.js, dev-seed.js, dev-migrate.js) read it themselves and refuse managed or non-local databases, and a
// developer's .env.local must not be able to point an ops script at a managed database without those checks.
function loadEnv() {
  const root = path.resolve(__dirname, '..');
  const candidates = ['.env'];
  for (const name of candidates) {
    const full = path.join(root, name);
    if (fs.existsSync(full)) {
      try {
        const text = fs.readFileSync(full, 'utf8');
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eq = trimmed.indexOf('=');
          if (eq > 0) {
            const key = trimmed.slice(0, eq).trim();
            let val = trimmed.slice(eq + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
              val = val.slice(1, -1);
            }
            if (!process.env[key]) {
              process.env[key] = val;
            }
          }
        }
      } catch {
        /* ignore */
      }
    }
  }
}

// Tests must never pick up a developer's real DATABASE_URL from a .env file (that is how test rows end up in production).
// Production never reads a file: its configuration comes only from the platform. server.js, scripts/dev.js and
// scripts/dev-seed.js set TABLEVERSE_SKIP_DOTENV=1, so the server and the checked dev tools use only the environment they
// validated. Other ops scripts keep reading .env outside production.
if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'production' && !process.env.TABLEVERSE_SKIP_DOTENV) loadEnv();

let pg;
try {
  pg = require('pg');
} catch {
  // pg is optional; in-memory fallback will be used if pg is not installed
  pg = null;
}

const { poolConnectionOptions } = require('./poolConfig');

const connectionString = process.env.DATABASE_URL || '';
let pool = null;

if (connectionString && pg) {
  // The TLS choice is made in db/poolConfig.js: sslmode is read from the URL and handed to pg as an explicit `ssl`
  // option, which avoids pg-connection-string's deprecation warning on every start. Neon URLs keep ?sslmode=require.
  const opts = poolConnectionOptions(connectionString, process.env);
  pool = new pg.Pool({
    connectionString: opts.connectionString,
    ...(opts.ssl !== undefined ? { ssl: opts.ssl } : {}),
    max: 20, // the profile and shop requests used to hold several connections at once: 10 ran out under load
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000, // a stuck query must not hang a player's connection forever
  });

  pool.on('error', (err) => {
    dbLog.error('db.pool_error', { code: err.code, err });
  });
}

/**
 * Returns true if a live PostgreSQL connection pool is configured.
 */
function hasDatabase() {
  return pool !== null;
}

/** True if DATABASE_URL is set but the `pg` driver could not be loaded (a broken install, not a choice). */
function driverMissing() {
  return Boolean(connectionString) && !pg;
}

/** Round-trip to the database; rejects if it cannot be reached. */
async function ping() {
  if (!pool) throw new Error('Database is not configured. Set DATABASE_URL.');
  await pool.query('SELECT 1');
}

/**
 * Execute a query with parameters against the pool.
 */
async function query(text, params) {
  if (!pool) throw new Error('Database is not configured. Set DATABASE_URL.');
  const start = Date.now();
  let res;
  try {
    res = await pool.query(text, params);
  } catch (err) {
    // Only the statement's first keyword and the error code are logged, never the parameters (they can hold tokens or e-mails).
    dbLog.warn('db.query_failed', { op: String(text).trim().split(/\s+/)[0].toUpperCase().slice(0, 20), code: err && err.code, err });
    throw err;
  }
  const duration = Date.now() - start;
  if (process.env.DEBUG_SQL) {
    console.log('[db]', { text, duration, rows: res.rowCount });
  }
  return res;
}

function isTransientConnectionError(err) {
  const code = err && err.code;
  return typeof code === 'string' && (
    code.startsWith('08') ||
    ['57P01', '57P02', '57P03', '53300', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'EAI_AGAIN'].includes(code)
  );
}

/**
 * Execute a function within a database transaction.
 */
async function withTransaction(fn) {
  if (!pool) throw new Error('Database is not configured. Set DATABASE_URL.');
  const client = await pool.connect();
  // pg-pool removes its idle-client error listener while a client is checked
  // out. A backend can disappear in the middle of a transaction (including
  // our deliberate pg_terminate_backend resilience tests), so own that error
  // until the client is released back to the pool.
  let connectionError = null;
  const onClientError = (err) => { connectionError ||= err; };
  client.on('error', onClientError);
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    if (connectionError) throw connectionError;
    await client.query('COMMIT');
    if (connectionError) throw connectionError;
    return result;
  } catch (err) {
    try {
      if (!connectionError) await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // A broken connection cannot roll back; keep the original operation error.
      if (!connectionError) dbLog.warn('db.rollback_failed', { code: rollbackErr && rollbackErr.code, err: rollbackErr });
    }
    throw connectionError || err;
  } finally {
    client.removeListener('error', onClientError);
    // Tell pg-pool that a socket error made this checked-out client unusable.
    client.release(connectionError || undefined);
  }
}

async function close() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  hasDatabase,
  driverMissing,
  ping,
  query,
  isTransientConnectionError,
  withTransaction,
  close,
};
