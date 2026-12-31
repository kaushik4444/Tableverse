# Operations runbook

One Render web service (Node 22, single instance) and one Neon PostgreSQL database. No paid add-ons.
Status labels used below: **verified in code/tests** (what this repository proves), **owner-recorded** (someone checked it in the provider dashboard and wrote it down), **manual** (still to be checked by a person).

## Health
| Endpoint | Meaning | Status codes |
|---|---|---|
| `GET /healthz` | Liveness: the process is running. Never touches the database. | 200 `ok` |
| `GET /readyz` | Readiness: the database answered `SELECT 1` within 3 s. | 200 `ready` (with `(matches: n pending, n failed)` when relevant); 200 `ready (in-memory store)` for local play; 503 `database unavailable`; 503 `shutting down` during a restart |

- **Render** must use `/healthz` as its health check (`render.yaml`: `healthCheckPath: /healthz`). A Neon outage must not restart the web service.
- **External uptime monitor** (optional, manual): point it at `/readyz`. A 503 means the database is unreachable or the service is stopping.
- Neither endpoint returns hostnames, usernames, driver errors or stack traces.

## Logs
Most events are one JSON object per line (search by `"event"` in Render's log view). Older human-readable lines still exist and are listed after the table.

| Event | Level | Written when | Useful fields |
|---|---|---|---|
| `server.started` / `server.stopping` / `server.start_failed` | info / error | process start, SIGTERM/SIGINT, refused start | `port`, `store`, `signal` |
| `process.crash` | error | unhandled rejection or uncaught exception | `reason`, `err` |
| `http.unhandled` | error | a route threw; the response was 500 | `requestId`, `method`, `path`, `err` |
| `ws.socket_error` | warn | a WebSocket failed (bad frame, reset) | `connId`, `code` |
| `game.handler_failed` | error | a game action threw; the player got "Something went wrong" | `connId`, `type`, `room` |
| `db.pool_error` | error | an idle database connection failed | `code`, `err` |
| `db.query_failed` | warn | a query failed | `op` (first SQL keyword only), `code`, `err` |
| `db.rollback_failed` | warn | a transaction could not roll back | `code`, `err` |
| `db.migration_failed` | error | a migration failed at start | `err` |
| `health.db_unreachable` / `health.db_recovered` | warn / info | the first failed readiness probe, and recovery (not every probe) | `code`, `timeoutMs` |
| `[email] delivery failed` / `sent` | error / info | a verification or reset e-mail | masked address (`a***@example.com`), provider status |
| `[broadcast] delivery failed` / `not retried after 24 hours` / `promotional mail needs PUBLIC_APP_URL` | error | an owner e-mail broadcast | broadcast id only, never an address or message text |

- **Request IDs.** Every HTTP response carries `X-Request-Id`. A plain ID sent by a proxy or client is kept; anything else is replaced. A 500 log line carries the same ID.
- **Connection IDs.** `connId` ties together the WebSocket lines for one socket.
- **Never logged:** passwords, session or verification or reset tokens, API keys, `DATABASE_URL`, chat content, full e-mail addresses. The logger also masks these if they reach it by accident (`lib/log.js`, tested in `tests/log.test.js`).
- Still human-readable: the `[stats]` line (below), `[matches] ...` spool messages, `[server] automatic play failed` and `Tableverse running ...`.

## Free log dashboard
Every 5 minutes (every minute while a match result is pending or failed) the server logs one line, searchable in Render's log view:
`[stats] rooms=12 playing=5 sockets=31 players=40 rssMB=96 matches(saved=118 pending=0 failed=0 retried=2)`.
Watch `rssMB` (Render free has 512 MB), `pending`/`failed` (a database problem) and `sockets` (load).

## Diagnose: application or database?
1. `GET /healthz` fails or times out → the **application** is down or restarting: check Render's Events and the last `process.crash` / `server.start_failed` line.
2. `/healthz` is 200 but `/readyz` is 503 → the **database** (or a shutdown in progress). Check `health.db_unreachable` in the logs and the status of Neon.
3. Both 200 but players report errors → look for `http.unhandled`, `game.handler_failed` or `db.query_failed` with the request ID or `connId` the player gives you.
4. `/readyz` shows `pending` or `failed` matches → a database problem that has not cleared; see "Database failure".

## What happens to players on a restart
Tables, games in progress, table chat and presence live in memory and are **lost** on every restart or deploy. Players get a notice and a normal reconnect; they must create a new table. The **public chat** is the exception: its last 100 messages are stored in `public_chat_messages` (migration 044) and reloaded at start, so the server waits for that load before it starts listening. If the load fails, the public chat starts empty and the server keeps running. Unfinished games are not recorded. Finished matches are written to PostgreSQL (retried, idempotent) and the server waits up to 15 s for pending writes on SIGTERM. Deploy when few tables are active.

## Guest switches and owner redeploy (admin console)

**Lock or unlock a guest area (staff: admin or owner).** Open the admin console, **Guests** tab, and tick or untick a feature. The change is stored and applied to the server at once, and written to the audit log. Guests who are already connected see it after they reconnect. Areas and defaults are listed in `docs/GUEST_PLAY.md` ("What guests may do"). Chat is never locked.

**Redeploy the app (owner only).** Open **Logs**, scroll to **Redeploy the app**, and type `REDEPLOY`. The button stays off until the word is typed and Render is set up.
- What it does: asks Render to build and start the latest commit of the service. Connected players are disconnected for a few minutes and then reconnect. Use it when the app is stuck, not for ordinary changes; a new commit reaches production by the usual release process.
- A cooldown of five minutes applies. A second request inside it gets 429 with the time to wait. A request that Render refused also starts the cooldown.
- Every request that gets past the role and the typed word is written to the audit log (`render.redeploy`) with whether Render accepted it. The audit row is best effort: if writing it fails, the error is logged and the redeploy result is still returned. Requests refused for the role, the typed word or the cooldown are not written to the audit log. Read the audit log with that in mind; it is not a complete record of every attempt.
- **Render settings needed:** `RENDER_API_KEY` (an API key with permission to deploy this service) and `RENDER_SERVICE_ID`. `RENDER_OWNER_ID` is used by the log view only. If the key lacks deploy rights, the page shows "Render answered with HTTP <status>. Check that the API key can deploy this service." and the fix is to create a key with deploy rights in Render's account settings and set it in the service's environment. Do not paste the key anywhere else.
- Whether these variables are set in production is not checked by the code or the tests. Check the Render dashboard before relying on the button.

## Neon compute and idle behaviour

Neon's free plan allows 100 compute-hours a month, and the compute autosuspends after 5 minutes without a query. A recurring query keeps it awake, so what matters is which background work asks the database while nobody is playing.

**Expected behaviour when nobody is connected:** the server runs no recurring database query. The only periodic work is in-memory (socket keep-alives, table clean-up, a stats log line), the 6-hourly clean-up of expired sessions and old rows (a few short queries; it wakes Neon briefly four times a day), the notification reminders once a day after 16:00 when notifications are set up, a file check for unsaved match results every 10 minutes (it queries only when a file is waiting), and analytics, which write only when a counter changed. Neon should suspend 5 minutes after the last real request and stay suspended until the next one. `/healthz` does not touch the database; `/readyz` does (one `SELECT 1`), so do not point an uptime monitor at `/readyz` every few minutes.

**While the site is in use** (a socket connected or sent a message in the last 30 minutes; a tab left open with nobody at it stops counting after that), the background work runs as below (all values are constants in `server.js`, overridable in tests):

| Work | Before | Now |
| --- | --- | --- |
| Game switches and guest features (2 queries) | every 15 s, always | every 15 min while the site is in use, and on a connection when the last read is older than 5 min (`lib/idlePoller.js`). A change made in the console applies in-process at once |
| Queued e-mail broadcasts (claim query) | every 60 s, always | at start, when the owner queues one, and every 15 min while the site is in use |
| Session check per open socket | every 60 s per socket | every 60 s only for a socket that was used since its last check; an unused socket every 30 min while the site is in use by others, never when nobody is; the first message after a quiet spell is checked before it is acted on |
| Browser: banners, friends, requests, invitations (5-6 requests) | every 60 s per tab, hidden or not | every 60 s only while the tab is visible and the person did something in the last 5 min; refresh on return |
| Admin console "Right now" | every 15 s, hidden tab included | every 15 s only while the tab is visible and used in the last 10 min |

What the changes do not alter: sign-out, password change, account deletion and role changes close or update sockets in-process immediately (they never waited for the check); a table in play keeps its sockets, timers and match saving exactly as before.

**Limits to know about:** these deadlines apply only while the site is in use; with nobody using it nothing is read, by design. A change made outside this process (a second instance, or a direct database edit) reaches a running server (a) on the next connection when the snapshot is older than 5 minutes (the hello waits for that read before the welcome is sent), or (b) within 15 minutes while the site is in use; with no connection and no activity it waits for the next one. By default, messages may use the cached result for up to 60 seconds after a successful session check. Revocation outside this process is detected only at a subsequent check. An unused socket is checked on the 30-minute backstop while others use the site; if nobody is using the site, the first message after the cache window triggers a check before it is acted on. This service runs a single instance. In-process changes and revocations are immediate. A broadcast that was queued or half sent resumes once at every start.

**Check it in production (not done from the repository):** in the Neon console, Monitoring, compare compute active time over a quiet night with the previous week; and the Render log's `[stats] sockets=` line against it. If Neon is still active with no sockets, look for an uptime monitor, a Render health check pointed at `/readyz`, or a script calling the API.

## Deploy
1. CI must be green on the PR (build, unit, PostgreSQL, browser, Docker, audit).
2. Merge to `main`; Render redeploys from the blueprint (`npm ci`, `npm start`).
3. Migrations run at start, transactionally, under an advisory lock. A failing migration makes the new instance refuse to start; Render keeps the previous instance serving.
4. After deploy: `GET /readyz` is 200; log shows `Tableverse running ... (postgres store)` and a `server.started` event.

## Roll back a broken release
- Render dashboard > service > Events/Deploys > pick the last good deploy > Rollback. (Or revert the merge commit on `main` and push through a PR.)
- Migrations are forward-only. Write migrations so the previous code still works with the new schema (add columns/tables, do not drop or rename in the same release).
- Rolling back does not restore lost in-memory games; it only returns the code.

## Database failure (Neon down or unreachable)
- Symptoms: `/readyz` 503, `health.db_unreachable` in the logs, `db.query_failed` lines, logins fail.
- Running games continue (they are in memory). Finished matches are retried for ~36 s, then every 10 min while the process runs.
- Do **not** restart the service while the database is down if matches are pending: the local spool survives a process restart but not a replaced instance. Wait for Neon, then check `/readyz` shows no pending matches.
- Neon free scales to zero: the first request after idle can be slow; this is not an outage. A probe that takes longer than 3 s returns 503 `database unavailable`; repeat it before escalating.

## Startup fails with "Cannot reach the database"
`FATAL: refusing to start: Cannot reach the database: ...` means the very first `SELECT 1` failed, **before any migration ran**. A failed migration reads `Database migration failed: ...` instead. The server never falls back to the in-memory store in production.
- `Connection terminated due to connection timeout` (or `timeout exceeded when trying to connect`) is the 5 s connect timeout of `db/pool.js`. It usually means Neon's compute was asleep or briefly unavailable, or the network path is blocked.
- In production the first check is retried for up to 45 s (waits of 1, 2, 4, 8, 8 ... s) for connection-level errors only. The log shows `[db] Not reachable yet (...); attempt N` and then either `Reachable after N attempts` or the FATAL line with `(after N attempts)`. A wrong password, unknown database or bad host name is not retried and fails at once. `DB_STARTUP_WAIT_MS` changes the limit (`0` = single attempt, capped at 120000); nothing needs to be set.
- If it still fails after the retries, the previous Render instance keeps serving. Check, in this order:
  1. **Neon status page**, and the project's **Operations** list at the failure time (a `start_compute` that failed or took long).
  2. **Neon usage**: compute hours used against the plan's limit. An exhausted free quota suspends the compute.
  3. **Connection string host**: the runtime `DATABASE_URL` should be the **pooled** string (the host contains `-pooler`); use the direct string only for scripts such as the cleanup tool. Compare the host with the one the Neon console shows now (a deleted or reset branch has a new endpoint). Never paste the full URL anywhere.
  4. **Neon IP Allow** (if enabled) must include Render's outbound addresses.
  5. **Render**: Events and Logs for that deploy, the Environment value of `DATABASE_URL` (no stray spaces), the service region against the Neon region, and [Render's status page](https://status.render.com). A manual redeploy that works points to a cold start rather than a configuration fault.

## Migration failure
Startup log `db.migration_failed` (or `Database migration failed: ...`) and the deploy does not become live. Fix forward with a new migration or roll the deploy back; never edit an applied migration.

## Investigate lost or inconsistent match records
1. Search the logs for `[matches] NOT SAVED` — each line names the match key, game, table code and players.
2. `[matches] NOT SAVED (permanent error)` means a bad record (kept as `.failed` in the spool directory of that instance, gone after a redeploy); `after N retries` means the database was down.
3. In SQL: `SELECT id, game_id, finished_at FROM matches WHERE finished_at > now() - interval '1 day' ORDER BY finished_at DESC;` and compare with the logged keys (`match_key`).
4. Re-enter a lost result by hand only with the player ids from the log; the match key makes a repeated insert a no-op.

## Backups (independent of Neon)
Persistent data: accounts, sessions, friendships, private-table invitations, recent tables and finished matches. Neon's own history is one recovery path; the dump below is a second one that you control.

**Create a backup** (read-only against the database; nothing is scheduled):
```sh
# Keep DATABASE_URL in your shell or secret manager, never in a file in this repository.
npm run db:backup -- --out "$HOME/tableverse-backups/tableverse-$(date +%F-%H%M).dump"
npm run db:backup -- --verify "$HOME/tableverse-backups/tableverse-2026-11-06-2100.dump"
```
- The script passes the password to `pg_dump` through environment variables, so it does not appear in the process list or in shell history. Do not replace it with `pg_dump "$DATABASE_URL" ...`, which puts the whole URL, password included, on the command line.
- Output is `<name>.dump` plus `<name>.dump.sha256`, both `0600`. The `.partial` file is created exclusively at `0600` before `pg_dump` starts, so a second run aimed at the same name is refused and never touches the first run's files. The checksum is staged first, and both files are published only after `pg_restore --list` reads the dump and the `schema_migrations` table is present. A failed run removes only the files it created.
- Refuses: output inside this repository (checked on the resolved path, so a symlinked folder that leads into the checkout is refused too; `backups/` and `*.dump` are git-ignored as well), a name without `.dump`, any existing file or symlink at the destination.
- `db:restore-check` refuses a dump with no `.sha256` file, a malformed one, or one that does not match its bytes. Read-only `--verify` may report a dump without a checksum, and says so.
- Needs `pg_dump` and `pg_restore` at least as new as the database server. Check the server's major version in Neon before relying on the tools in a new environment (manual).

**Storage recommendations (manual):** Delete each dump within **30 days**: the privacy notice promises this. keep dumps off Render and off the repository. Use an encrypted location you control (for example an encrypted disk or a password manager's file attachment for small dumps). Keep at least one copy older than a week. Treat a dump as personal data: it contains e-mail addresses and password hashes.

## Restore test (rehearsal, never production)
Run this at least once a quarter and after any change to migrations. It never touches production data.
1. In Neon, create a new **empty** database or branch for the test, or use a local PostgreSQL. Do not reuse the production branch.
2. Set `RESTORE_TEST_DATABASE_URL` to that database's URL, and keep `DATABASE_URL` pointed at production (the script uses it only to refuse a target that is production).
3. `npm run db:restore-check -- --dump "$HOME/tableverse-backups/<file>.dump"`
4. Expect `"ok": true`, all migrations applied, no orphaned rows, no unvalidated foreign keys, and counts in the report.
5. Compare the counts with production by running `SELECT count(*) FROM players;` (and `matches`, `auth_identities`) read-only on production. Small differences are expected if the dump is older than the query; a large difference means investigate before trusting the backup.
6. Delete the test database or branch afterwards.

The script refuses a target that already holds tables, and a dump whose checksum has changed. Both refusals are tested (`tests/db-restore.pg.test.js`, run by `npm run test:pg`).

## Validate a populated point-in-time branch (read-only)
Use this for a Neon branch created from history, which already holds data. It never writes to the branch or to production. Run the queries in the Neon SQL editor with the branch selected, or in `psql` against the branch's connection string.
1. Confirm you are on the branch, not production (the branch selector shows its name). In `psql`, start with `SET default_transaction_read_only = on;` so any write is rejected. In the Neon editor the setting may not persist between statements, so run only the SELECT queries below and never type INSERT, UPDATE, DELETE or DDL there.
2. Schema: `SELECT version FROM schema_migrations ORDER BY version;` must list every file in `db/migrations/` (the set this code release expects). A branch missing a later migration predates it, so expect the code to need the migration run before the lobby opens.
3. Counts, to record: `SELECT count(*) FROM players;`, and the same for `auth_identities`, `matches`, `match_participants` and `friendships`.
4. Last recorded match: `SELECT max(finished_at) FROM matches;`. It must be at or before the point you chose; anything after is a sign the branch is not the point you think it is.
5. Orphans, both must be 0: `SELECT count(*) FROM match_participants mp WHERE NOT EXISTS (SELECT 1 FROM matches m WHERE m.id = mp.match_id);` and `SELECT count(*) FROM auth_identities a WHERE NOT EXISTS (SELECT 1 FROM players p WHERE p.id = a.player_id);`.
6. Foreign keys, must be 0: `SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND NOT convalidated;`.
7. Write the results and the chosen timestamp in the incident record. Counts will be below production's today by everything written after that timestamp; that gap is the expected data loss the owner must approve, not a fault. Delete the branch only after the owner decides.

## Recovery procedure (for real)
Only with owner approval. Recovery replaces what players see; decide first, then act.
1. **Stop the bleeding:** if the damage is a bad deploy, roll back first (above). If it is data loss, take a fresh backup of whatever is left (`db:backup`) before changing anything.
2. **Choose the source:** Neon point-in-time branch (fastest, limited by the retention window), or the most recent verified dump (independent, limited by how old the dump is).
3. **Restore into a new target, not over production.** Two different paths:
   - **A dump:** an empty database, then `db:restore-check` against it. The script refuses any target that already has tables.
   - **A Neon point-in-time branch:** the branch is already populated, so `db:restore-check` does not apply and would refuse it. Validate it with the read-only procedure below instead.
4. **Point the application at it:** change `DATABASE_URL` on Render to the restored database (or restore the branch over the main one in Neon, which the owner must approve), redeploy, confirm `/readyz` is 200 and `server.started` shows `store: postgres`.
5. **Verify:** counts as in the restore test; sign in as a known test account; check a recent match appears in the match history.
6. **Record:** what was restored, from when, what data after that point is lost, and who approved it.

**Limits to tell the owner:** everything written after the chosen point is lost (accounts created, matches finished, friendships made). Tables and games in progress are in memory and are never recovered. Neon point-in-time history is limited by the plan's retention window, which must be checked in the Neon dashboard (manual; see below). Restoring a dump older than the last deploy may bring back schema that the current code does not expect; run migrations and `/readyz` checks before opening the lobby.

## Neon backups — what is verified and what is not
- **Verified in code and tests:** the dump, verification and restore-rehearsal scripts above, including refusals.
- **Owner-recorded (2026-11-06):** a branch created "from point-in-time history" matched production's `matches` row count, and the test branch was deleted. This was checked in the Neon dashboard by the owner; it was not re-run as part of this change.
- **Owner-recorded (2026-11-17):** production point-in-time restore history is **6 hours**. This is the owner's statement from the Neon console and is not re-run here.
- **Manual, not yet recorded:** the plan name and whether automatic backups are included on the current plan. Record them here after checking: Neon > project > Settings. Plan: `____`. Checked on: `____`.
- Do not assume a window: free-tier history is typically short. Re-check periodically.

## Monitoring and alerts
| What | How | Status |
|---|---|---|
| Failed deploys and health checks | Render service Events/Deploys; Render's health check on `/healthz` | Built in; **manual**: confirm Render's notification e-mail settings in the account |
| Restarts and crashes | `process.crash` and `server.started` events in Render logs; repeated `server.started` close together = restart loop | Logged; **manual**: search the log view or set a log alert if the plan offers one |
| Database unreachable | `health.db_unreachable` warn event; `/readyz` 503 | Logged; alert requires an external monitor (below) |
| Critical application exceptions, and errors in players' pages (`page.error`) | Every error line | **E-mail to the owner** (`lib/alerts.js`): a minute after the first, then at most every six hours; at once after a crash. Goes to `ALERT_EMAIL`, else `ADMIN_OWNER_EMAIL` |
| Resource use | `[stats] rssMB=…` line every 5 minutes | Logged; watch against Render free's 512 MB |
| Downtime | `.github/workflows/site-check.yml` asks `/healthz`, `/readyz` and the page seven times a day | **E-mail from GitHub** when a run fails (GitHub, Settings, Notifications, Actions). Not more often, to save Neon's free hours: an outage can go unnoticed for some hours |
| Neon compute and connection problems | Neon dashboard monitoring | **Manual**: not verified for this plan |

**Known limitations:** which Render events send notifications on the current plan is not verified in this repository (manual). GitHub's schedule can be late, and GitHub pauses it after 60 days without a commit. Log lines are only as long-lived as Render's retention for the plan.

## Incident handling
1. Confirm scope with `/healthz`, `/readyz` and a test sign-in (see "Diagnose").
2. Note the start time and the most recent `request ID` or `connId` reported by a player.
3. If the cause is the latest deploy, roll back (above) and record it.
4. If the database is at fault, wait and re-check `/readyz`; do not restart while matches are pending.
5. Escalate to the owner immediately for: any data-loss suspicion, any need to restore, any change to Neon or Render settings, or any request to disable email verification (never done in an incident).
6. Afterwards, write a short note: timeline, cause, what was lost, and which check would have caught it earlier.

## Audio / Voice switch and table voice (rollout)
Voice is off until both of these allow it. Nothing here changes production by itself: the owner makes each step.
1. **Deployment switch**: `VOICE_ENABLED` must be exactly `true` on Render. It stays the kill switch for the deployment; leaving it unset turns voice off whatever the console says.
2. **Site switch**: admin console > **Games & Features** > *Site features* > **Audio / Voice enabled**. Owner and admins can change it. It is OFF by default, including when no row exists. While it is off, nobody can join voice at any table, and turning it off takes everybody out of voice at once and stops TURN logins being handed out. Re-enabling it keeps every table's setting.
3. **Default for new tables**: the same section, **New tables start with voice on** (OFF by default). It is read when a table is created and stored with that table, so a new table starts with voice on and eligible players can join without the owner changing the table switch. Changing it never changes a table that already exists. It has no effect while Audio / Voice enabled is off.
4. **Table switch**: while the site switch is on, the table owner sees **Voice: on/off at this table** in the lobby. Players cannot join voice until the owner turns it on for that table. The owner cannot turn it on while the site switch is off. The owner needs to turn it on only when the table starts with voice off. The in-game toolbar does not show the owner's switch (no room on small phones): a switch made in the lobby stays for the rest of the game.
5. **Who may use voice**: only a signed-in, seated player who has joined voice may receive TURN logins. Guests (including a guest who owns the table), spectators and bots are refused on the server for joining voice, for the owner's switch and for relayed signals, and they never receive TURN logins. Hiding the buttons is not the control; the server checks each action.
6. **Migration 042** (`db/migrations/042_site_switches.sql`): creates the `site_switches` table, one row per switch (`enabled` defaults to false). The default for new tables reuses this table as a second row (`voice_default`), so no further migration is needed. The migration is additive, runs in the normal `db/migrate.js` transaction under its advisory lock, has no foreign key and needs no backfill. Old code never reads the table, and a missing row reads as OFF. Backup: restoring a database from before the migration also loses everything written after that backup (accounts, match results and more), not only the switch rows, which then read OFF. Follow the recovery procedure in this runbook before any restore.
7. **Production steps, in order (owner only)**: deploy the merged `main` (the migration runs with it); confirm in the admin console that Audio / Voice enabled and New tables start with voice on are both OFF; then, only when you choose, switch Audio / Voice on and test at one table with two signed-in accounts.

## Migrations 043 and 044 (community links and public chat)
- **043** (`db/migrations/043_site_settings.sql`): creates `site_settings`, a key and value table. It holds the WhatsApp Community link (`whatsapp_community_url`). The link is checked against an allowlist of `chat.whatsapp.com` and `wa.me` addresses in `lib/communityLinks.js`. Changes are written to the audit trail. Clean-up keeps this table (`db/cleanup.js`).
- **044** (`db/migrations/044_public_chat.sql`): creates `public_chat_messages` (one row per public chat message, with a unique `mid`). It is additive. Rollback is the code revert only: keep the table, because the older code never reads it. Do not drop it in production, since that deletes the stored public chat.
- Both migrations are additive, so the previous code keeps working on the new schema. Check that `schema_migrations` lists both after the deploy.
- The Instagram link is stored in `site_settings` under `instagram_url` (no migration of its own; set from the admin console).
- Account deletion scrubs the deleted player's name from stored public chat. If the scrub fails three times, the error is logged and the stored copy may keep the old name; the in-memory copy is always scrubbed.

### Admin reference: Games & Features (site features)
- Who: the owner and admins. Other players get HTTP 403 on `GET` and `POST /api/admin/site-switches`, and the request is refused before any change is stored.
- What each switch does:
  - **Audio / Voice enabled** (`audio_voice`): the site-wide on/off for table voice. Default OFF.
  - **New tables start with voice on** (`voice_default`): the starting value for tables created afterwards. Default OFF.
- Each change takes effect at once on the server that handles it. Other server instances pick it up at their next read (the same as the guest switches), so a change may take a short while to reach every instance.
- Unknown switch names and non-boolean values are refused with HTTP 400 and change nothing. There is no per-game audio setting.
- Changes are recorded in the audit log (`site.switch`) with the changer and the switch.

## Release 2027-01-01: what the owner sets (beta launch, 1.0.0)

Migrations 062 and 063 run at startup; they add columns and one more status for broadcasts. Nothing else is needed to start. Optional:

- **Notifications in the Android app:** `FIREBASE_SERVICE_ACCOUNT` (secret) in Render, `GOOGLE_SERVICES_JSON` in the GitHub environment `google-play`, then a new Android build. Browsers need the `VAPID_` keys below. Steps: `docs/NOTIFICATIONS.md`.
- **To stop all notifications at once:** remove these settings in Render and redeploy. Players keep their choices.
- **If a key leaks:** make a new one at Firebase and delete the old one there, or run `npm run push:keys` again (browsers then have to turn notifications on again).

## Release 2026-12-28: what the owner sets (PR #693)

Migrations 055 to 058 run at startup and only add tables. Nothing else is needed to start. Optional:

- **Notifications** are off until the keys are set. Run `npm run push:keys` once, put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` in Render, and redeploy. Keep the keys: new ones end every existing subscription. See `docs/NOTIFICATIONS.md`.
- **Ratings** are kept up to date by default. `RATINGS_LIVE=0` stops that. Players see them when `leaderboards` is On in the admin console.
- **Carrom and Bowling** open and close with their switches in the admin console.

## Voice relay test (staging) — before voice is ever enabled on the live site
Before any microphone test: in the admin console open **Games & Features** and switch **Audio / Voice enabled** on (a fresh database starts OFF). Then, as the table owner, in the lobby switch **Voice: off at this table** to on. Nobody can join voice until both are on.
Set `TURN_TTL_SECONDS` before the test call starts: it is read at start-up, and changing it needs a restart, which ends the table and the call.
Replacement logins: after 30 minutes, check that a replacement was applied and not only that audio continues. The `ice` message carries a new `iceExpiresAt`, and Metered's status stays `ready`. A failed refresh keeps the old logins until they run out.
The owner turned `VOICE_ENABLED` on for the live site (told on 2026-12-31). The relay test between two networks below has not been recorded yet: do it, or play one call between a phone on mobile data and a computer on Wi-Fi. To end voice at once, switch **Audio / Voice enabled** off in the admin console.
- **Settings** (Render environment of the test deployment; secrets only there, never in the repo, logs or chat):

| Variable | Value |
|---|---|
| `VOICE_ENABLED` | `true` |
| `APP_ENV` | `staging` (needed because Render runs with `NODE_ENV=production`; a local run needs neither) |
| `VOICE_RELAY_ONLY` | `true`: audio must go through the relay or not at all |
| `METERED_APP_NAME` | the app name only (the `<app>` in `<app>.metered.live`) |
| `METERED_API_KEY` | **the per-credential API key from the Metered dashboard. This is the key for the Free 20 GB plan.** The app reads logins from `GET /api/v1/turn/credentials?apiKey=`. Those logins are long-lived (they stay valid until deleted in the Metered dashboard), so rotate them there too. Keep it server-side only |
| `METERED_SECRET_KEY` | paid plans only (short-lived logins from `POST /api/v1/turn/credential`). The Free 20 GB plan does not support it. Ignored when `METERED_API_KEY` is set, so it can stay in place without a request being sent to that endpoint, but on the Free plan it is safest to remove it |
| `TURN_URLS` | JSON array from the Metered dashboard, e.g. `["turn:HOST:80","turn:HOST:80?transport=tcp","turn:HOST:443","turns:HOST:443?transport=tcp"]` |
| `ICE_SERVERS`, `TURN_SHARED_SECRET` | unset |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | unset (ignored: a static login is never sent; remove them and rotate the old pair at Metered) |

- **Check the start-up log**: no `[voice]` warning other than `relay-only test mode is ON`. A warning names the problem (`TURN_URLS ... is not valid`, `Metered is only partly set up`); it never prints a value. `[turn] Metered credential request failed (HTTP 401 ...)`: with `METERED_API_KEY` set, check that this is the per-credential API key from the Metered dashboard (not the account or secret key), and that `METERED_APP_NAME` is the app name only. The log names the kind of failure (`HTTP 401`, `HTTP 403 (quota or access; waiting an hour)`, `timeout`, `bad answer`, `network error`) and never the key. Compare with the app's Metered dashboard before changing anything.
- **Two phones**, each on mobile data (not the same Wi-Fi), signed in as two different test accounts:
  1. Phone A creates a table; phone B joins it.
  2. Both tap the microphone and allow it. A toast says "Voice test mode: audio is forced through the relay."
  3. Each must hear the other for a minute. Then both leave voice and join again.
  4. Metered dashboard > usage: the relay traffic counter must have gone up. That proves the audio went through TURN (relay-only allows no other path).
  5. Optional, on a computer with Chrome: open `chrome://webrtc-internals` during the call; the selected candidate pair must be of type `relay`.
  6. **Refresh check (API key):** leave a table open for over an hour with both still in voice, and keep the call going for 30 minutes with `TURN_TTL_SECONDS=900` set BEFORE the test deployment starts (read at start-up; a restart ends every table). The app re-reads the logins from `GET /api/v1/turn/credentials?apiKey=` in place: the `ice` message carries a new `iceExpiresAt`, and audio must continue. The username and credential may stay the same, because the endpoint only returns the logins that already exist in the Metered dashboard.
  7. **Credential rotation (owner step, not a scheduled reread):** to change the logins, create or delete them in the Metered dashboard, then restart the test deployment and confirm the new logins appear in the `ice` message. Record who approved the rotation.
- **Failure checks**: with a wrong `METERED_API_KEY`, voice buttons still work but the app says the relay is unavailable, and no static login is offered (look at the `ice` message in the browser's network tab: no TURN entry). The key must never appear in the start-up or request logs.
- **Afterwards**: remove `VOICE_RELAY_ONLY` and `APP_ENV` from the test deployment. Voice on the live site needs the owner's approval, the 20 GB plan confirmed on the Metered dashboard, and this test passed.

## Failed deployment (added 2026-11-10)
- A new instance that fails its migrations or cannot reach the database refuses to start. Render keeps the previous instance serving, so players are usually not affected. Confirm with `/readyz` and the Render events page.
- Do not start a second deploy to "fix" a failed one. Find the cause in the start-up log (`Cannot reach the database`, a migration error), then roll back (above) if the cause is the new code.
- Owner decides any change to Render settings or environment variables.

## Authentication and session problems (added 2026-11-10)
- **Symptoms:** players cannot sign in, sign-in loops, a session ends early, verification or reset e-mail does not arrive.
- **Check first:** `/readyz`; a test sign-in; the logs for `[auth]` and `[email]` lines. E-mail failures are logged by kind, never with the address (`lib/email.js`).
- **Known behaviour, not a fault:** signing in on a second device signs out the first (`docs/SESSION_POLICY.md`). Two tabs share one session. Verification links last 24 hours and reset links 30 minutes. Rate limits can answer "slow down" for a few minutes after many attempts from one address.
- **E-mail not delivered:** check the Resend dashboard for the send; check the sender domain and `EMAIL_FROM` on Render. Do not turn off `REQUIRE_EMAIL_VERIFICATION` as a workaround; that needs owner approval (see "Incident handling").
- **Resend a verification for one account:** staff use the Users tab, "Resend verification", on an unverified account (3 sends an hour per account).
- **Never:** change sessions or passwords for many accounts at once, or edit the sessions table by hand, without owner approval.

## Multiplayer or WebSocket outage (added 2026-11-10)
- **Check:** `/healthz` (process up) and `/readyz` (database reachable). A `503 shutting down` answer during a deploy is expected for a short time.
- **Player-side codes:** `4001` means the session ended (signed out or revoked); `4002` means the account signed in elsewhere; `slow down` or `too many connections` closes are the per-socket and per-address limits (`docs/SESSION_POLICY.md`, "Abuse / rate limits").
- **Expected loss on any restart:** tables, games in progress and table chat are lost (see "What happens to players on a restart"). Tell players before a planned deploy, and deploy when few tables are active.
- **Action:** if `/healthz` fails, roll back to the last good deploy. If only sockets fail, check the logs for a repeating error at connection time before restarting.
- **Do not** raise the connection or message limits in an outage without owner approval.

## Suspected account compromise (added 2026-11-10)
1. Confirm the signs: sign-ins or changes the player did not make. The audit log shows admin actions only. The sessions table keeps each sign-in (its creation time and, for "keep me signed in", the device it came from) until it is purged, 7 to 30 days after it ends (`docs/ACCOUNT_DELETION_AND_RETENTION.md`), so look there quickly before it is removed.
2. The owner suspends the account in the admin console (reason required). Suspension revokes all of the account's sessions and trusted devices and blocks sign-in (`POST /api/admin/users/suspend`, owner only). This is the step that signs the account out everywhere; no separate sign-out is needed. **The owner account itself cannot be suspended**: use "Compromised owner account" below.
3. The owner may also sign the account out of every device with `POST /api/admin/users/sign-out`. This is owner-only (`checkSignOut` in `lib/adminPolicy.js`); admins cannot do it, even for ordinary players.
4. The person behind the account resets the password through the e-mail reset (`POST /api/auth/forgot-password`, then `reset-password`). Checked in code: the reset is not blocked by a suspension, and a suspended account still cannot sign in (`loginEmail` rechecks the suspension under the account lock). A reset works only for a verified address. Not yet tested on the live site: run it on a throwaway account before relying on this step. Check that the reset went to the right address.
5. Record the time, the account id (not the e-mail address), what was seen and what was done, in the owner's private notes. Do not paste it into the repository, a chat or an issue.
6. Do not delete the account as a response, because deletion removes the evidence.
7. Owner decides whether to unsuspend, and whether to tell the player more.

## Compromised owner account (added 2026-11-10)
The owner account is the highest-impact target: it can send e-mail to every registered account, change admin roles and sign accounts out. It **cannot be suspended** (`checkSuspend` in `lib/adminPolicy.js`), **cannot be deleted** (409), and **no other admin exists** for this beta, so the admin console cannot contain it. Containment goes through the owner's e-mail account and the provider dashboards. The owner runs every step; nothing here is automated.

1. **Secure the owner's e-mail account first.** The app has no signed-in change-password route: the only password change is the e-mail reset link (`POST /api/auth/forgot-password`, then `POST /api/auth/reset-password`). If the mailbox is also compromised, a reset gives the attacker the password. Change the mailbox password, turn on its two-factor sign-in, and check its sign-in history, forwarding rules and filters. Do this before step 2.
2. **End every session.** While signed in, use **Log out everywhere** in the account menu, or **Log out everywhere** in the account menu (`POST /api/auth/logout-all`). This ends the owner's sessions and trusted devices, and closes open sockets. It does not change the password, so it does not by itself stop someone who already knows it.
3. **Reset the password from the secured mailbox, straight after step 1 (no waiting before it).** The reset sets a new password, so the old one stops working, and it ends every session and closes open sockets (tested: `tests/session.pg.test.js`, `tests/devices.pg.test.js`). A reset works only for an account whose e-mail address is verified.
   - Reset links already issued before containment are a separate risk. The server does not cancel other unused reset links when one is used (`db/auth.js` `resetPassword` consumes only the link submitted), so an older link that someone holds can still set a new password until it expires. Its lifetime is `AUTH_RESET_TTL_MIN` (default 30 minutes; check the live value).
   - An attacker who holds an older link can still redeem it during the wait, and that sets a password and does not end their sessions. So after the owner's reset:
     (a) keep the account out of use (sign in only to check the mailbox) for at least the live `AUTH_RESET_TTL_MIN` (default 30 minutes) counted from the last reset e-mail sent before containment; check the mailbox for any reset e-mail the owner did not request;
     (b) once that time has passed, do a fresh password reset, which sets a password that no older link can change, and sign in again only after it;
     (c) if the owner sees a reset e-mail or a sign-in they did not start during the wait, the owner stops and treats it as a new compromise (step 2 again).
   - Proposed change C-F (cancel other unused reset links) removes the wait; until it is approved and built, this procedure applies.
4. **Check what the compromised session did.** Run these read-only in the database after step 3 (never through the console, which the attacker may have used):
   - `SELECT id, role FROM players WHERE role <> 'user';` must show only the owner. Any other admin is a grant the owner did not make: the owner demotes it through the console only after step 3 (`POST /api/admin/roles`).
   - `SELECT at, action, actor_id, target_type, target_id FROM admin_audit_log ORDER BY at DESC LIMIT 200;` lists every admin action with its time. Look for sign-outs, suspensions, role changes, announcements and broadcasts that the owner did not make.
   - `SELECT id, created_at, audience, category, status, recipient_count FROM email_broadcasts ORDER BY created_at DESC LIMIT 20;` A sent broadcast cannot be unsent. Record it and the recipient count.
   - **Stop a queued or sending broadcast** in the admin console, E-mail, **Stop** (migration 063). Whoever has not got it yet will not get it. A restart does not stop one: the worker resumes it.
   - Announcements: check the admin console's Announcements list for banners the owner did not write.
5. **Check the providers the owner account could reach**, and rotate what might have been seen (owner-run; see "Accidental exposure of credentials" for the list of secrets and where each is stored):
   - **GitHub:** account password and two-factor sign-in, personal access tokens, repository and environment secrets, the Actions run history, and the Protect-Main ruleset.
   - **Render:** account access, deploy history (any deploy not from `main`), and the environment values of the web service (`DATABASE_URL`, `RESEND_API_KEY`, `METERED_API_KEY`, TURN values, `ADMIN_OWNER_*`). Compare with `render.yaml`.
   - **Neon:** account access and database roles. Rotate the database password only after the Render value is ready to change, and redeploy.
   - **Resend** and **Metered**: account access and API or secret keys.
   Each rotation is recorded in the owner's private notes with the time. Do not paste any value into the repository, a chat or an issue.
6. **Take a backup before any data change**: `npm run db:backup` (see "Backups"). Only then consider deleting anything, and do not delete the owner account as a response: it is blocked anyway and deleting evidence is never the fix.
7. **Recover the owner role only if the owner account must be replaced.** Ownership cannot be granted through the API. It is a database operator action (demote the old owner and promote the new account in one transaction, as described in `docs/ADMIN.md`). Ask before doing it, and record the approval.
8. **Record** the time the compromise was noticed, what was seen (account id, not e-mail), what was done, which providers were rotated and when, and what was left unresolved. Keep the note private.

## Accidental exposure of credentials (added 2026-11-10)
Secrets in use: `DATABASE_URL` (Neon), `RESEND_API_KEY`, `METERED_API_KEY` (and `METERED_SECRET_KEY` if it is still set), `TURN_CREDENTIAL` and `TURN_SHARED_SECRET` (if set), `ADMIN_OWNER_*` configuration. Values never belong in the repository, in docs, in logs or in chat.
1. Stop the spread: if a value was pasted into a chat, an issue, a commit or a log, treat it as exposed.
2. **Tell the owner immediately.** Rotation of any production credential needs explicit owner approval; this repository does not rotate or revoke them.
3. Where the value is in git history, the owner decides how to remove it. Do not force-push `main` without approval.
4. After rotation (owner-run), update every store that holds the value and verify each consumer. Do not assume Render is the only place:
   - Render's secret environment for the web service (`DATABASE_URL`, `RESEND_API_KEY`, `METERED_API_KEY`, TURN values). Redeploy, then confirm `/readyz` and a voice test.
   - Any local or shell copy the owner keeps.
   Each of these updates is an owner action.
5. Check the logs for the value and note the result. The Metered key is never logged by design (`lib/meteredTurn.js`).

## Decisions that always need explicit owner approval (added 2026-11-10)
Nobody else, and no automated job, may do these without the owner's explicit approval recorded in writing:
- change any Render setting or environment variable, or any Neon configuration;
- run a destructive migration, or a data cleanup;
- delete accounts or data in bulk, or restore a database;
- rotate or revoke any production credential, or change the Metered TURN configuration, including the static-to-dynamic cutover;
- disable email verification, or change the session lifetime;
- hand over the owner role, or change `ADMIN_OWNER_*`;
- deploy by hand, merge a pull request, or buy or upgrade any paid service;
- send an e-mail broadcast.

The project owner is the decision-maker for every item in this section and for every incident that needs a decision. Owner contact: [OWNER: private contact address].

## Cleanup safeguards (checked against code, 2026-11-10)
Production cleanup stays disabled. There are two scripts with **different** guards. Check which one a command uses.

**`scripts/cleanup-unverified.js`** removes unverified accounts older than 30 days. It is run by hand only.
1. Nothing in the server runs it. Without `--execute` it is a dry run.
2. The dry run runs in a READ ONLY transaction and refuses a database role that is a superuser or has any write privilege (`db/unverifiedCleanup.js`, error `READONLY_ROLE_REQUIRED`).
3. `--execute` refuses, and deletes nothing, when more accounts qualify than `--max` (default 1000, exit code 3). It has **no** `--confirm` or `--expect-host` guard: its only target is the URL in `DATABASE_URL`.
4. The owner runs it by hand on their own computer. The GitHub workflow and its database secrets were removed on 2026-12-31.

**`scripts/cleanup-user-data.js`** is manual and is not used by any workflow.
1. It ignores `DATABASE_URL` and `.env` files; the target is `CLEANUP_DATABASE_URL` only.
2. The dry run is the default. `--execute` also needs `--confirm=<exact database name>`, and `--expect-host` for a remote host (`db/cleanup.js`).
3. Failures roll back the transaction.

Owner-recorded: the production dry run reported zero eligible accounts. The live values (the variable, the reviewer, the role of each secret) are not verifiable from the repository and stay manual checks.

## Retention job (reports and finished matches)

What it does, and the rules it follows: docs/ACCOUNT_DELETION_AND_RETENTION.md, "Retention job".

- **Schedule:** once at server start, then every 6 hours with the other housekeeping. No environment switch exists. To run it sooner, restart the service (it runs at start); a restart is a deployment action, so follow the deploy steps above.
- **Logs:** `[retention] removed N finished matches (M archived player totals), X chat reports and Y player reports` when something was removed. Nothing is logged when nothing was due. A failure is logged as `[retention] run failed, retried next time`, with the error message. Look for it in the log dashboard (see "Logs" above).
- **Check what is due (read-only, production database, read-only role or console):**
  ```sql
  SELECT COUNT(*) FROM matches WHERE finished_at < NOW() - INTERVAL '24 months';
  SELECT COUNT(*) FROM chat_reports WHERE status = 'resolved' AND resolved_at < NOW() - INTERVAL '12 months';
  SELECT COUNT(*) FROM player_reports WHERE status = 'resolved' AND resolved_at < NOW() - INTERVAL '12 months';
  SELECT COUNT(*) FROM chat_reports WHERE status = 'open';   -- kept until resolved
  SELECT name, at FROM retention_marks;                       -- 'matches_purged' once a purge has run
  SELECT COUNT(*) FROM player_match_archive;                  -- players with archived totals (migration 050)
  SELECT COUNT(*) FROM player_start_slot;                     -- archived day and half-hour start counts (migration 051)
  SELECT COUNT(*) FROM player_streak_archive;                 -- archived win-streak states (migration 051)
  ```
  After a run, the first query should return a number close to zero (a run does up to 50 batches of 200 matches, so a large backlog takes more than one run).
- **Ratings after a purge:** a full ratings rebuild is refused once `matches_purged` exists (`RatingsRefused` in the log). This is intended: a replay would start from a shorter history and change the leaderboard. The stored ratings stay. New matches are still rated one by one. If a rating rebuild is needed after a purge, do not run `scripts/ratings-replay.js` in production; raise it with the owner first.
- **Backups:** the purge is permanent in the live database. Neon point-in-time restore keeps 6 hours of history (owner-recorded). A restore to a time before a purge brings the purged matches back, together with their archive rows and the `retention_marks` row, so the data is consistent. The job then purges them again on its next run, when they are due. A restore to a time before the first purge clears the mark, and a full rating rebuild is allowed again. Copies the owner keeps by hand are kept as stated in the privacy notice.
- **Stopping a bad run:** there is no switch. If a run is harmful, stop the service, and fix or revert the code in a reviewed change (do not change the migration history in production). Anything already purged can only come back from a backup.

## Repository safety
`main` is protected by a ruleset ("Protect-Main", GitHub > Settings > Rules > Rulesets) that requires a pull request and passing status checks before merge. **Status: enabled**, all five CI jobs required: `Build and test (Node 20)`, `Build and test (Node 22)`, `Browser layout and interaction checks`, `Production dependency audit`, `Build production Docker image`.

## Abuse / rate limits
Auth endpoints are rate limited per address and account in `auth_rate_limits`; WebSockets are limited per IP, per socket message rate, payload (8 KiB) and buffered bytes. Check logs for `slow down` closes and `too many connections` spikes.

## Neon connection: TLS setting (`sslmode`)

- Keep `?sslmode=require` (or `verify-full`) in the Neon URL. `db/poolConfig.js` rewrites `require`, `prefer` and `verify-ca` to `verify-full` at start-up, which is what they already mean: TLS with the certificate and host name checked. The connection is the same; only the library's deprecation warning goes away.
- Do not change it to `disable`. In production a remote host whose URL has no `sslmode` at all is still forced to verified TLS.
- A URL that also sets `ssl`, `sslrootcert` or similar, or `uselibpqcompat`, is passed on unchanged, so the warning can still appear for those. That is expected.

---

## Guest play: turn on, turn off, check

Guest play is off unless `GUEST_PLAY_ENABLED` is exactly `true` in Render (lowercase, no spaces; `TRUE` or ` true ` do not count and leave it off). Do not turn it on until the owner decisions in `docs/GUEST_PLAY.md` (guest match names, the privacy notice, the beta decision D-1) are recorded and the privacy notice is approved.

- **Turn on:** Render dashboard, environment, set `GUEST_PLAY_ENABLED` to `true`, save, let it redeploy. Check `/api/games` returns `"guestPlay": true`, then play one guest game and one registered game.
- **Turn off (stop new guests):** set `GUEST_PLAY_ENABLED` to `false`, or unset it (any value other than exactly `true` turns it off). Existing guest sessions keep working until they expire.
- **Stop one game for guests only:** Games tab in the admin console, "Disabled for guests only". Takes effect within about 15 seconds. No redeploy.
- **Check the number of guest records (read-only):** `SELECT count(*) FROM players WHERE is_anonymous;`. The housekeeping job removes guest rows more than one day old after their session ends, so the number should stay small.
- **Rate limits:** `RL_GUEST_IP_LIMIT` and `RL_GUEST_ALL_LIMIT` in Render. Raise them only if real players hit them.
- **Rollback:** turning the variable off is the rollback. Do not run any SQL to remove guest rows or match names without an owner decision.
