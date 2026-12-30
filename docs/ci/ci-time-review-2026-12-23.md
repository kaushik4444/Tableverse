# CI time review, 2026-12-23

Read-only review. No workflow was changed. Data: the last 40 runs of `.github/workflows/ci.yml` (`actions/workflows/ci.yml/runs?per_page=40`) and their jobs, taken on 2026-12-23. Durations are `completed_at - started_at` from the jobs API.

## Per-job timings (40 runs)

| Job | Median | p90 | Failed | Cancelled |
|---|---|---|---|---|
| Build and test (Node 20) | 9.8 min | 10.0 min | 2 | 5 |
| Build and test (Node 22) | 8.8 min | 9.1 min | 2 | 5 |
| Browser layout and interaction checks | 6.3 min | 8.3 min | 7 | 2 |
| Production dependency audit | 0.2 min | 0.2 min | 0 | 0 |
| Build production Docker image | 0.3 min | 0.3 min | 0 | 1 |

Run outcomes: 28 success, 6 failure, 5 cancelled, 1 still running when sampled. The cancellations are mostly superseded pushes (`cancel-in-progress: true`), not infrastructure faults.

## Where the time goes (Node 22 test job, one successful run, step timings)

| Step | Minutes |
|---|---|
| Unit and server tests (in-memory) | 3.0 |
| PostgreSQL integration tests (`npm run test:pg`) | 4.8 |
| Install dependencies (`npm ci`, no cache) | about 0.1 |
| Install PostgreSQL 17 client tools (apt) | 0.2 |
| Browser job: Run browser UI checks | 6.9 |
| Browser job: Install Chromium (`playwright install --with-deps`) | 0.5 |
| Browser job: Install application dependencies (`npm ci`, cached) | under 0.1 |

Observations:
- `npm ci` is already fast (under a minute), so an npm cache on the Node matrix would save only seconds. The comment in `ci.yml` says the cache is omitted on purpose; that is fine.
- The browser job's Chromium install is about 30 seconds. Caching the Playwright browser would save that and little else, because `--with-deps` still installs system packages.
- The two Node matrix jobs run the same PostgreSQL and unit work. Node 20 is not the production runtime (Render and the Dockerfile use 22), so the second copy adds about 9 runner-minutes per PR for a lower-value check.
- The UI runner caps parallelism at 4 (`scripts/run-ui.js`, `Math.min(4, …)`). A GitHub standard runner has 4 vCPUs, so one job already uses the available cores. Speed-up therefore has to come from splitting work across jobs.

## Recommended savings (low risk, not applied)

Estimates are per code PR, from the step timings above. Wall-clock is the time to a green check; runner-minutes is the cost.

1. **Split the browser UI suite across two parallel jobs** (for example, by file list or by `tests/ui` index parity). Wall-clock: about 3 min saved (6.9 min becomes about 3.5 to 4 min plus one extra setup of about 1 min). Runner-minutes: roughly flat. Risk: low; the file list is already explicit in `package.json`.
2. **Move the PostgreSQL integration step into its own job, or run it on Node 22 only.** Parallel job: about 3 min wall-clock saved per matrix job (unit tests 3.0 min run alongside PG 4.8 min instead of after it). Node 22 only: about 4.8 runner-minutes saved per PR and no wall-clock change. Risk: Node 20 loses DB coverage, so this needs an owner decision.
3. **Skip the heavy jobs for docs-only PRs** using a `changes` job with a path filter (`docs/**`, `*.md`). Saves about 10 min wall-clock and about 21 runner-minutes for a docs-only PR. Caution: if the workflow itself is skipped by `paths:`, required checks can stay pending. Use a job that always reports success, then gate the heavy jobs on the filter output.

Smaller option: cache the Playwright browser (about 0.5 min per browser-job run). Not worth the added complexity on its own.

## Failures in the last 40 runs

Failed jobs by cause (run and branch are from the API):

- **Real break, not a flake: `Build and test` on `feat/gdpr-retention`** (runs 51270290034 and 51273110547, both Node 20 and 22). The `npm run test:pg` step fails in `tests/unverified-cleanup.pg.test.js` with `every foreign key to players either cascades or clears on delete, so none can block a cleanup`. The assertion says a new foreign key must be classified here and in `docs/DATA_CLEANUP.md`. It fails the same way on both Node versions and in two separate runs, so this looks like a new reference that is not yet classified. Owner or branch author should fix it before merge.
- **Probable timing sensitivity: `Browser layout and interaction checks`** (7 failures, on `feat/gdpr-retention` (3), `fix/ready-box-visible`, `fix/shop-rename-locked-colours`, `fix/release-copilot-findings` and `development`).
  - `tests/ui/penaltyrows-ui.js` fails with `TypeError: Cannot read properties of null (reading 'width')`, which means `boundingBox()` returned null (the element was not rendered when measured). The test uses fixed `waitForTimeout(150)` waits, which fits a flake.
  - `tests/ui/stagerummy-ui.js` fails the same way (`Stage Rummy … on short phones`), on a development push on 2026-12-19 and again on a PR.
  - `tests/ui/touch-targets-ui.js` (2 touch-target checks) failed once on 2026-12-19.
  - Not verified as flakes: no rerun or reproduction was done. A test that fails on the same screen size on several branches could also be a real layout bug. Next step: run the three test files alone with `UI_SEED=1` on a branch and check whether the null element is ever present.
- **Infrastructure, not code:** the Chromium install retried once in several runs (`Chromium install attempt … failed; retrying in 30s`). The retry loop works, but it adds 30 seconds per attempt.

## Not verified

- Anything requiring a rerun (flake classification) or changes to `.github/workflows/`.
- The per-step timings come from one successful run, not an average.
- Runner minutes are approximations from wall-clock times; GitHub billing rounds per job.
