# Account deletion and data retention (as implemented, 2026-11-10)

Status: **describes current behaviour, verified against the code on `main`**. Not a legal document; see the legal-review list at the end.

Each statement below names the code that does it. Where a number is a default that the owner can change by environment variable, the variable is given.

## How a user deletes their account (self-service, implemented)

1. Signed in, open the profile page and choose **Delete account** (`public/app.js`).
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7c37762c3c3541a7148a5cbdffbd6378a46a074749ffe385fb31eee08773c41b -->

2. Confirm with the account password, or, for a Google-only account, a fresh Google sign-in for the same identity. The server checks the confirmation (`db/account.js` `deleteAccount` / `deleteAccountWithGoogle`). A failed confirmation changes nothing.

<!-- /coderabbit-ai-generated:v1 -->
3. `POST /api/me/delete-account` runs. It is rate limited to 5 attempts an hour per account (`RL_ME_DELETE_LIMIT`).
4. The account is removed in one transaction. The player's open game socket is closed.

Limits:
- The **owner account cannot be deleted** this way. Ownership must be handed over by the operator first (`docs/ADMIN.md`).
- A deletion is final. There is no undo and no grace period.
- A user cannot delete someone else's account. Only the owner can suspend an ordinary registered account, and no one can delete an account from the console.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:4e29bf811d4f6dc0cc75d0b2b4bae2fd1ea819e553dff6e615b38fb4a077e0c3 -->

## Google-only accounts: how they delete their account

Google-only accounts delete through **Google confirmation**, which needs only a configured `GOOGLE_CLIENT_ID`. It does not depend on the privacy notice being live. The privacy notice gates only the offer of Google **sign-in and account creation**: `googleAllowed` in `server.js` controls the sign-in routes and the `enabled` flag of `GET /api/auth/google/config`. The deletion verifier is created whenever the client ID is set, and the config reports `deleteConfirm: true` in that case. The page's Content Security Policy allows Google's script whenever the client ID is set, and the page loads it only for sign-in (when offered) or for confirming a deletion.

Consequence: an existing Google-only account can delete itself in the app while the client ID is set, but only from a signed-in session: while the privacy notice is unpublished, a signed-out Google-only account cannot reach the in-app deletion dialog. If the client ID is removed, Google confirmation is unavailable and no in-app route remains. That is a release decision for the owner, see the manual route below.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:94e350ae431ed86f87444b1926faf6929f887dc2f73acb317d2da832f5c903cc -->

**Once the privacy notice is published and Google sign-in is enabled** (`LEGAL_PRIVACY_PUBLISHED=true` and `GOOGLE_CLIENT_ID` set on Render, both owner actions, and the notice is live after passing its publication checks: complete controller details and no unresolved `[OWNER]` or `[LEGAL]` markers), the edge case goes away: a Google-only user signs in with Google (`googleAllowed` is then true), reaches the account page, and can delete the account through the same Google confirmation. The deletion safeguard does not change: deletion still needs a fresh Google sign-in for the same identity, and the server checks it. Until both settings are on and the notice passes those checks, the edge case above applies. Nothing in this document enables either setting.

**Manual deletion is available when either the live privacy notice or the published Impressum visibly exposes the contact and the owner confirms the inbox is monitored.** The privacy notice displays `{{IMPRESSUM_EMAIL}}`, resolved from `PUBLIC_CONTACT_EMAIL` (or `IMPRESSUM_EMAIL` when that is the one set), independently of the Impressum publication switch. While the Impressum is unpublished, `/impressum.html` returns 404 and its link is hidden, but a live privacy notice can still expose the contact. Do not direct users to that address until one of these pages publicly exposes it. Once the contact is publicly available and the owner has confirmed the inbox is monitored, a manual request may be handled as follows: the owner sends a confirmation message with a unique one-time code to the registered e-mail address and deletes the account only after receiving a reply from that address that quotes the code. The owner then follows the existing database-backup and recorded-approval process. A sender address alone is not proof of identity. Password reset does not provide a password for a Google-only account.


<!-- /coderabbit-ai-generated:v1 -->
## What is removed when an account is deleted

<!-- /coderabbit-ai-generated:v1 -->

Removed by the deletion itself or by foreign-key cascade (`ON DELETE CASCADE` in the migrations):

| Data | Result |
|---|---|
| Account row: username, display name, avatar, join date, last-seen time, role | removed |
| Sign-in e-mail address and password hash (`auth_identities`) | removed |
| Every login session, device login ("keep me signed in") and password-reset or verification token | removed |
| Friendships and friend requests, invitations | removed |
| Blocks made by or against the account | removed |
| Recent-table list | removed |
| Chat reports the account **filed** | removed |
| Chat reports made **against** the account | kept, with the account link cleared and the name at the time kept (migration 015) |
| Player reports the account **filed** | removed |
| Player reports made **against** the account | kept, with the account link cleared and the name at the time kept (migration 023) |
| Feedback text the account sent | kept, with the account link cleared (`ON DELETE SET NULL`). Feedback is not meant to hold personal data (the form says so) |
| Admin audit entries the account made | kept, with the actor link cleared, for the audit period |
| Finished matches the account played | **kept** for 24 months after the match, then purged (`db/retention.js`). The seat's name becomes `Deleted player` and the link to the account is cleared, so other players' results and histories stay correct until then. A purge batch re-reads the seats after taking the account lock, so an account deleted during a batch does not stop the run. After a purge, rating matches that a full replay would refuse are rated forward from the stored ratings (`db/ratings.js`) |
| Totals of the account's purged matches (`player_match_archive`, migrations 050 and 051) | removed with the account (`ON DELETE CASCADE`). Other players' rows are not touched |
| Half-hour start counts of the account's purged matches (`player_start_slot`, migration 051) | removed with the account (`ON DELETE CASCADE`). Counts per UTC day and half hour; no match identifiers |
| Win-streak state of the account's purged matches (`player_streak_archive`, migration 051) | removed with the account (`ON DELETE CASCADE`). Best run, trailing run and last-played time only |
| Public chat messages the account sent (last 100 kept in the database, migration 044) | The author is shown as `Deleted player`, in memory and in the stored copy, and the link to the account is cleared. Deletion retries the stored copy three times; if it still fails, the error is logged and the stored copy may keep the old name until it is trimmed |
| Live table chat the account sent (message text) | **not removed by deletion.** The author is shown as `Deleted player`, but the message text stays with its table in server memory while the table is open, and is shown to people who join that table later. Live chat is not written to the database and is gone when the table closes or the server restarts. A message someone reported is also kept as a report (above). Players must not put identifying information in chat, because deleting the account does not remove it |

Not yet verified: whether an e-mail-broadcast recipient row is removed with the account (it is declared `ON DELETE CASCADE` in migration 016, but this was not tested end to end).

## Retention periods (automatic, as implemented)

Housekeeping (`server.js`, `db/auth.js` `purgeExpired`, `db/admin.js` `purge`) runs once at startup and then every six hours. Its failures are logged and retried at the next run. The periods below are **purge-eligibility thresholds, not exact deletion deadlines**: a row may be kept longer if housekeeping has not run, and for sessions the rule is "expired more than 7 days ago, **or** revoked more than 30 days ago" (`db/auth.js`), so a revoked row can be removed less than 30 days after revocation. Do not rely on these as exact dates in a request or an incident.

| Data | How long it is kept | Where set |
|---|---|---|
| Login sessions | 30 days from sign-in (`AUTH_SESSION_TTL_DAYS`); removed once expired for 7 days, or revoked (the OR rule above, so possibly sooner than 30 days after revocation) | `docs/SESSION_POLICY.md` |
| Device logins ("keep me signed in") | deleted 30 days after expiry or revocation | `db/auth.js` |
| Verification tokens | valid 24 hours (`AUTH_VERIFY_TTL_MIN`); deleted 7 days after expiry or use | `db/auth.js` |
| Password-reset tokens | valid 30 minutes (`AUTH_RESET_TTL_MIN`); deleted 7 days after expiry or use | `db/auth.js` |
| Rate-limit counters (including the **raw IP address** of the request) | deleted after 1 day | `db/auth.js`, `db/migrations/004` |
| Usage counters: active players (keyed hash, never the account id) | 35 days | `db/admin.js` `RETENTION.activeDays` |
| Usage counters: daily totals | 400 days | `RETENTION.dailyDays` |
| Analytics write batches | 3 days | `db/admin.js` |
| Feedback text | 180 days | `RETENTION.feedbackDays` |
| Admin audit log | 365 days | `RETENTION.auditDays` |
| Announcements (ended) | 90 days after they end | `RETENTION.announcementDays` |
| Unverified e-mail accounts (older than 30 days) | **not removed by any automatic job.** The scheduled workflow is a dry run. Deletion runs only by hand, through the `production-cleanup` approval, with `CLEANUP_EXECUTE` set to `true` on GitHub. The live value is a manual check (M-5), not something the repository proves. | `docs/DATA_CLEANUP.md`, `docs/OPERATIONS_RUNBOOK.md`, `db/unverifiedCleanup.js` |

## Data with no automatic deletion

Items 1 and 4 are kept until the account is deleted or someone deletes them by hand. No code path removes them on a schedule. Items 2 and 3 are removed by the retention job (below).

1. **Guest accounts (`players.is_anonymous = TRUE`).** Created only by `POST /api/auth/guest`, and only while `GUEST_PLAY_ENABLED` is `true` (docs/GUEST_PLAY.md). Their rows are removed by the six-hourly housekeeping job once the session has ended, the row is more than one day old and no account link is still valid (`purgeExpired`, `guests`). A guest who upgrades keeps the same row and is not removed. Match rows for a removed guest stay, unlinked (`player_id` set to null), with the name shown as a guest.
2. **Chat reports and player reports.** Deleted 12 months after they are **resolved** (`db/retention.js`, `purgeResolvedReports`). A report stays open, and is kept, until a staff member marks it resolved in the console (`POST /api/admin/reports/resolve`; migration 049 adds `status`, `resolved_at` and `resolved_by`). Open reports are not deleted by the job. Deleting the account that made a report removes the reports it made (`ON DELETE CASCADE`). A report about an account that is later deleted stays, with the account link cleared and the name at the time kept. The reported message text (up to 200 characters, chat reports only) is kept until the report is deleted. The 12-month period is the owner's; **owner to confirm it for player reports** (docs/PRIVACY_NOTICE_OWNER_DECISIONS.md, section 4).
3. **Finished match records.** Purged 24 months after the match finished (`db/retention.js`, `purgeMatchesBatch`). Before a match is deleted, each player's totals for it are added to `player_match_archive` in the same transaction: games, rated games, wins, draws, losses, left-early and forfeit counts, wall-clock and played seconds, account XP and ranked games (per game and per keyed flag), and the first and last game date per game. The archive keeps no match identifiers, room codes, opponents or per-match scores. Totals, levels, XP and the stored ratings do not change because of a purge (`tests/retention-matches.pg.test.js`). Before a purge deletes matches it also writes three aggregates, in the same batch and transaction: the per-game best (`best_value`, in `player_match_archive`), the start counts per UTC day and half-hour slot (`player_start_slot`), and the win-streak state (`player_streak_archive`: the best run, the trailing run and the last-played time). Those keep the lifetime best, the win streak, the active days and the hour-of-day figures whole after the purge.

What a purge removes for everyone: the per-match detail. That is the match history list and its total, the recent results (the last 10 on a profile and the last 15 for staff), the per-match hour and day rows that are not covered by the aggregates, and the admin analytics windows over purged matches. Rating ledger rows (`rating_events`) of purged matches go with them. These figures are now limited to the retained 24 months, and the page says so (the account history returns `retention`, and the own profile returns `history`). A future change to a game's `bestOf` does not change an archived best.
4. **Recorded broadcasts** (subject and message history, `email_broadcasts`). No retention period found in the code. Owner-confirmed 2026-11-17: no promotional or owner broadcast e-mail is sent during the beta, so no history is expected. A period must be set before any broadcast is used.

## Retention job

Runs once when the server starts and then every 6 hours, in the same housekeeping timer as sessions and admin data (`server.js`). It logs counts only (`[retention] removed N finished matches ...`). A failed run is logged (`[retention] run failed, retried next time`), and the next run continues from the rows that are still due; each batch is one transaction, so a failure never leaves half a batch. Only one run purges matches at a time (advisory lock 727276). A purge writes the `matches_purged` mark in `retention_marks`. From then on a full ratings replay is refused (`RatingsRefused`), so the stored ratings are kept (`db/ratings.js`). Incremental rating of new matches continues.

Periods: `REPORT_MONTHS = 12` and `MATCH_MONTHS = 24` in `db/retention.js`. The privacy notice states them and a test checks the notice against those constants (`tests/privacy-notice.test.js`).

Operations, backups and how to check the counts: docs/OPERATIONS_RUNBOOK.md, "Retention job".

## Access and export

- A user can see their own profile, match history and recent tables in the app.
- **There is no self-service data export.** A request for a copy of the data would be handled by hand by the owner. This is not implemented in the product and must not be described as available.

## Third parties that hold or process data (from current configuration)

- **Render**: hosts the application server and its logs (`render.yaml`). Owner-confirmed 2026-11-17 (Render Hobby): logs are kept up to 7 days. Not verifiable in the repository. Application region Oregon, USA, owner-stated.
- **Neon (PostgreSQL)**: holds every table above. Production region AWS Asia Pacific 1 (Singapore), owner-stated. Owner-confirmed 2026-11-17: point-in-time restore history is 6 hours. Record this in `docs/OPERATIONS_RUNBOOK.md`. Copies the owner makes by hand (`npm run db:backup`) have no retention period yet.
- **Resend**: sends verification, password-reset and (owner-approved) broadcast e-mail. Receives the address and the message.
- **Metered**: TURN relay for voice. Players' network addresses and relayed voice traffic pass through it when a relay is used. Voice media is encrypted between the peers; the relay still carries it.
- **Google and Cloudflare STUN servers (`lib/voiceRelay.js`)**: receive the player's network address during voice setup.
- **GitHub**: holds the source code and runs the scheduled cleanup workflow (`.github/workflows/cleanup-unverified.yml`). That workflow holds two database credentials as repository secrets: a read-only one for the daily dry run (counts only), and one for the deletion job, which runs only when started by hand with `CLEANUP_EXECUTE=true` and an approval in the `production-cleanup` environment. Job summaries keep counts. The workflow is not meant to print individual player records, but a player's data is reachable by anyone with those secrets, so their boundary is part of this disclosure.

## Open items for the owner

- Decide retention periods for chat reports and broadcast history, and for any legacy guest rows (check the count first, runbook M-7 in `docs/STAGE_20_6_BETA_READINESS.md`). No code changes are made by this document.
- Decide whether a self-service data export is needed for the beta, or whether a manual request process is acceptable.
- Confirm the provider list against the live configuration before publishing it.


**Scorecards (migration 060).** Offline scorecards go with the account (CASCADE); at most 30 are kept. `learned_words` holds words and counts without any player, so there is nothing to delete with an account; undecided words go after 180 days.

**What a character wears (up to migration 059).** Hat, outfit, move, dice, pawns, card back, tabletop, celebration and theme are columns of the account's own row in `players`, so they go with the account.

**Badge tallies (migration 052).** `player_tallies` holds, per account, how many games were hosted, how many were played with a friend at the table, and the run of days on which the daily goal was met (with the last such day). It names no match, friend or room, and is removed with the account (`ON DELETE CASCADE`). The worn outfit, dice, pawns and celebration are columns on the account row.

**Daily puzzle, seasons, plans and notifications (migrations 055 to 058).** All of these go with the account (`ON DELETE CASCADE`): daily results, games per month, notification addresses and switches, the game nights and cups the account started, and its answers to others. In a cup that somebody else started, the deleted player's places are cleared and the others can finish. The retention job deletes a game night a week after it took place, and a cup that was never finished two weeks after it was started. Finished cups stay, because the winner's badge counts them. A notification address is also deleted on log-out, Log out everywhere and a password reset.

**Weekly table challenge (migration 054).** A team's rows hold account ids, the week, the goal and counts. A deleted account leaves its team; a team is removed eight weeks after its week. The coins it paid stay in `coin_ledger` (reason `team`) under the rule below.

**Coins and hats (migration 047).** `coin_ledger` rows (coins earned from finished games, coins spent on hats) are removed with the account (`ON DELETE CASCADE`); the worn hat is a column on the account row. No retention period applies: the balance is derived from these rows only.
