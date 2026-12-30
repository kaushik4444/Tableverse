# Releases: daily promotion from development to main

Production (Render) deploys from `main` only. `development` is the integration branch. Every day at 02:00 Europe/Berlin, the
**Daily release** workflow (`.github/workflows/daily-release.yml`, logic in `scripts/release/promote.js`) promotes eligible
changes from `development` to `main`.

## How a day works

1. The workflow is scheduled for 02:00 Berlin (GitHub cron is UTC, so it is scheduled at 00:00 and 01:00 UTC). GitHub can start
   a scheduled run hours late: the first two scheduled runs started at 06:19 and 08:28 Berlin time. A scheduled run therefore
   releases when it starts between 02:00 and 08:59 Berlin time, and does nothing outside that window. Two runs can fall in the
   window (both crons, or the autumn rollback day), so the second finds today's release tag and does nothing:
   **one release per Berlin day**. A run that starts after 08:59 skips; start a manual run to release that day.
2. If there is no content difference between `main` and `development` (compared by tree, not commits), it stops. **No empty
   PR is created.**
3. If there are changes, it opens one release PR from `development` to `main`, or reuses the open one. Never two.
4. It checks every gate (below) on the PR head. If all pass, it merges the PR with a merge commit, pinned to the exact commit it checked,
   checks that the new `main` has the same content as the checked `development`, tags the release
   `release-YYYY-MM-DD-<sha>` (Berlin date), and checks production health. A content mismatch is reported as `RELEASE MISMATCH`
   and no tag is written.
5. Otherwise it leaves the PR open, writes the reasons to the run summary and as warnings, and stops. The next day tries again.

The merge is a merge commit through the GitHub API (see *Merge history* below). Squash is used only if the owner explicitly sets
`RELEASE_MERGE_METHOD=squash`. GitHub still enforces the rulesets (five required checks, conversation
resolution). The workflow never uses an admin bypass, never force-pushes, and never approves its own PR.

## Your approval

The workflow has two jobs. **check** goes through every gate and stops before the merge. **release** merges, tags and checks production, and it
runs in the environment `production`. Add yourself there as a required reviewer (Settings, Environments, `production`), and every release waits
for your click. Without a reviewer in that environment, releases go through by themselves as before. The phone apps have their own workflows and
environments: [mobile/RELEASE.md](mobile/RELEASE.md).

## The gates

A release proceeds only when all of these hold on the PR head:

| Gate | Source | Blocks when |
|---|---|---|
| Release freeze off | repository variable `RELEASE_FREEZE` | it is `true` |
| Release window | schedule | a scheduled run starts before 02:00 or from 09:00 Berlin time (a late start up to 08:59 still releases) |
| main has nothing development lacks | `git merge-tree` of main and development | main has changes that development does not (a hotfix not synced yet) |
| No conflicts | `git merge-tree` and the PR `mergeable` field | either reports a conflict |
| Five required checks green | check runs on the head commit | any missing, pending or failed |
| Copilot review of this head finished | check run `copilot-pull-request-reviewer` on the PR head commit | missing, running or not successful. A review of an older commit never counts. |
| Newest run decides | every page of check runs, newest run per name | an older green run can never stand in for a newer red or running one |
| Production target set | repository variable `PRODUCTION_URL` | it is not set (checked before the merge, so nothing is merged) |
| Conversations resolved | GraphQL `reviewThreads` | any unresolved (lists over 100 are blocked) |
| Rules as expected | `GET /rules/branches/{main,development}` | a required rule type is missing |
| One release PR | open PRs | more than one |

A successful CI run alone is not enough: the workflow checks the review and the conversations separately.

### How the Copilot review is read

The release run reads the `copilot-pull-request-reviewer` check run on the PR head commit. The run never requests a review and never waits for one. A review that is missing, still running, failed, or belongs to an older
commit blocks the release, and the next scheduled run reads it again. The check alone is not enough: the gate also needs Copilot's review
submitted for that same head (`commit_id` matches), so a check that finished a few seconds before its review is still waiting.
The review must also be submitted after the selected check run started, so a review left on an earlier run of the same head does not
satisfy a later run. The review list is read to its end (100 per page), so an old long-lived PR never hides a current review.
`REVIEW_NEEDS_SUBMISSION` is derived from `REVIEW_REVIEWER`: it is true for Copilot and false for CodeRabbit, whose completed check alone is the gate, because CodeRabbit can
finish a clean re-review without submitting a review on every head.
Copilot posts these reviews only when automatic review is on. Automatic requests are set up with a ruleset, not in Copilot settings:
create or check an active ruleset that targets `main` (Settings → Rules → Rulesets), with automatic Copilot code review and
**Review new pushes** enabled (see GitHub's guide to configuring automatic code review). Without it, a release PR or a later push can
get no review, and the release script never requests one. A release PR that already exists without a review needs one requested by hand.
This is separate from a merge-blocking review requirement: the automatic request makes Copilot review; it does not block a merge by itself.

There is no fallback reviewer. When Copilot's monthly quota is used up, its review check does not complete, so scheduled releases wait until the quota resets. A blocked release fails the run (red) with `Release blocked: …`, so a blocked release is never shown as a completed one.

## Release notes

Every time something new reaches `main`, `scripts/release/notes.js` writes what players will notice. Nobody has to start it: `release-notes.yml` runs it after a normal merge, and the daily release runs it after its own merge (GitHub does not start workflows for merges made with the workflow's own token).

Where the words come from, in this order:

1. What was added to `public/whats-new-data.js` since the last notes.
2. The lines under **For players** in the pull requests that came in (the pull request template has the section), or in a commit message:

   ```
   ## For players
   - 🎱 **Pool is here**: Two players, eight balls. (big)
   - Faster loading: Tables open sooner.
   ```

   `(big)` makes it a headline. `None` says there is nothing.
3. If neither says anything but `public/` or `games/` changed: "Small fixes and improvements".

Lines about work that players cannot see (the admin console, tests, dependencies) are left out.

The result is a GitHub Release named `notes-<date>-<commit>`: text to read or to copy into a post, and the same notes as data. The running server reads the releases once an hour (`lib/releaseNotes.js`, `GET /api/release-notes`) and **What's new, All versions** shows them, each title once. Nothing is committed, so the branch rules stay as they are, and if GitHub does not answer the app shows the notes it was built with. `RELEASE_NOTES=0` turns the reading off; `releaseNotes` in `package.json` names the repository.

See what a release would say before merging: `npm run release:notes -- origin/main HEAD`. Write the notes again by hand: Actions, **Release notes**, **Run workflow**; a second run for the same commit writes nothing.

## Merge history

Releases use a **merge commit**, so `main` keeps `development`'s history. Each release's merge commit has `development` as a
parent, and the next release's three-way merge sees the shared history, so releases merge cleanly.

- The merge method is set by the repository variable `RELEASE_MERGE_METHOD`. **Unset or empty means `merge`.** It is the
  intended production setting, and the variable does not need to be set for it.
- `RELEASE_MERGE_METHOD=squash` is an explicit owner override. A squash release puts one new commit on `main` that is not an
  ancestor of `development`, so a later edit to the same lines can conflict. The gate then **blocks** the release (it never
  forces one) until a person resolves it.
- Any other value stops the run before it calls GitHub, so a typo cannot change the method silently.
- Merge commits must be allowed in the repository settings (Settings → General → Pull Requests). If they are not, the merge is
  refused and the release is blocked: nothing reaches `main`.

### Reconciliation: done (PR #139)

Earlier releases were squash commits, so `main` did not share their history with `development`. The one-time reconciliation
(PR #139, merge commit `0a55a63`) recorded `main` as a parent of the `development` history with `git merge -s ours`, so the
trees of the two branches are identical and `development` is an ancestor of `main`. Every later release is a merge commit and
merges cleanly.

Checked on 2026-11-14 (after release PR #165, `70ccd35`): GitHub shows `development` ahead of and a few commits behind `main`. The
"behind" commits are the release merge and older squash or merge commits, so they carry no content that `development` lacks (a merge
of `main` into `development` gives the `development` tree). This is normal after every merge-commit release. It is not a conflict and
needs no action unless the release gate reports that `main` has changes `development` lacks.

The release gate still blocks, and does not force, if a three-way merge of `main` and `development` ever conflicts or `main` gets a
change `development` lacks. That check is the safety net for hotfixes that were not brought back to `development`; it is not a
pending step.

## Owner checklist

The two lists below are kept apart on purpose. The first is **code in this repository**: it is reviewed through pull requests and
needs no action. The second is **GitHub or Render settings**: no code can set or verify them, so the owner ticks each one after
checking it in the UI.

### Already in the repository (code, nothing to do)

- The **Daily release** workflow on `main` (`.github/workflows/daily-release.yml`): cron at 00:00 and 01:00 UTC with a
  Berlin window (02:00 to 08:59, to allow for late starts), a `workflow_dispatch` dry run that is ticked by default, and `concurrency: daily-release`.
- Least-privilege workflow permissions: `contents: write` and `pull-requests: write` for the release, `checks: read` and
  `statuses: read` for the gates. No personal access token and no new secret. CI (`ci.yml`) has `contents: read` and uses no
  secrets; the cleanup job runs only on a schedule or a manual dispatch, and its deletion step needs the `production-cleanup`
  environment.
- The release merges with a **merge commit** (`RELEASE_MERGE_METHOD` unset means merge; see *Merge history*).
- `npm test` runs `tests/daily-release.test.js` (35 cases, no network, no database).

### Owner settings (manual: the code cannot set or verify these)

Tick each item only after checking it in the GitHub or Render UI. Re-check after any change to repository settings.

- [ ] **Settings → Actions → General → Workflow permissions:** allow *"Allow GitHub Actions to create and approve pull requests"*.
      Without it, the release PR cannot be opened.
- [ ] **Settings → General → Pull Requests:** *"Allow merge commits"* is on. Without it, the release merge is refused and the
      release is blocked.
- [ ] **Settings → Secrets and variables → Actions → Variables:** `PRODUCTION_URL` is the Render service URL with no trailing
      slash (for example `https://tableverse.example.com`). Without it, every release is blocked before anything merges.
- [ ] **Variables:** `RELEASE_MERGE_METHOD` is unset or `merge` (the normal setting). Set `squash` only if you accept that later
      releases can be blocked by conflicts that a person must resolve.
- [ ] **Review gate is Copilot:** Copilot code review is enabled for the repository and posts its `copilot-pull-request-reviewer`
      check on each PR head. The release run reads that check. CodeRabbit is not the gate now. Confirm an active ruleset on `main`
      requests automatic Copilot review with **Review new pushes** on (Settings → Rules → Rulesets; see "How the Copilot review is
      read"). Without it, bot-created release PRs and later pushes may get no review. See "Switching the review gate" for when
      Copilot's quota runs out.
- [ ] **Security features (public repository, GitHub Free):** Settings → Code security: private vulnerability reporting, Dependabot
      alerts, secret scanning and push protection are enabled. The code cannot check these.
- [ ] **Environments:** the `production-cleanup` environment has the required reviewers you intend.
- [ ] **Visibility:** the repository stays **public** (decided). Do not change it without a new decision.

## Public repository and GitHub Free

The repository is public and stays public. The audit of this change checked the following by reading the workflows:

- **CI** (`ci.yml`) and the **cleanup dry run** use no secrets on pull requests. A pull request from a fork runs without
  repository secrets, and the workflow permissions are `contents: read`.
- **Cleanup deletion** (`cleanup-unverified.yml`) runs only from the `production-cleanup` environment, which has the required
  reviewers the owner sets.
- **Release** (`daily-release.yml`) has write permission only for contents and pull requests, plus read access to checks and
  statuses. It uses the built-in `GITHUB_TOKEN` and no other secret.

Features used and their plan position, to confirm on GitHub's current plan documentation before relying on them (the agent could
not read the plan matrix from here): rulesets with required checks and the automatic Copilot review ruleset (see above), environment protection rules,
secret scanning and push protection. The owner checks each one in Settings.

## Dry run (manual, safe)

Actions → **Daily release** → **Run workflow** → keep `dry_run` ticked (the default). The run evaluates every gate and writes the
result to its summary. It opens and merges nothing. Use it after any change to the rules or the workflow.

A manual run with `dry_run` unticked is a real release when the gates pass. Do not use it just to test.

## Release freeze

To stop releases (for example during an incident or a launch):

```sh
gh variable set RELEASE_FREEZE --body true --repo kaushik4444/Tableverse
```

To end the freeze: `gh variable delete RELEASE_FREEZE --repo kaushik4444/Tableverse`. While frozen, every run (scheduled or manual)
stops with the freeze reason. A frozen run does not close or change the open release PR.

## What happens when a gate fails

- **Blocked (CI red, review not finished, conversation open, conflict):** the release PR stays open, the reason appears in the
  run summary and as an error, and the run fails (red) so it is never mistaken for a release. Fix the cause on `development` (or resolve the conversation); the next run, or a manual run,
  proceeds. Nothing is merged, so nothing reaches production.
- **Blocked because main has changes development lacks:** see *Hotfixes* below. The release waits until development has them.
- **Failed run (health check failed after a merge):** the run fails and GitHub emails the repository's notification recipients.

## Recover from a failed release

If the post-release health check fails (`PRODUCTION HEALTH FAILED` in the run summary), production has a new commit that is not
serving correctly:

1. **Do not roll back the database.** Never reverse a migration automatically or by hand during an incident. Migrations are
   forward-only; a rollback of code that has already run a migration must keep working with the new schema.
2. **Restore the previous app version on Render** (dashboard → the service → Deploys → redeploy the last successful deploy). This
   is the only rollback the workflow relies on, and it is manual.
3. **Fix forward.** Put the fix on `development` (or, if it must go out now, use the hotfix procedure). Check `/healthz` and
   `/readyz` after each deploy.
4. Set `RELEASE_FREEZE=true` while you investigate so the next scheduled release does not run.

The release tag (`release-YYYY-MM-DD-<sha>`) marks the bad commit; use it to find what to revert or redeploy.

## Hotfixes and the release window

Do not merge anything to `main` while the **Daily release** workflow is queued or running (Actions tab). A scheduled run can start
late (up to 08:59 Berlin time still releases), a manual run can start at any hour, and one run can take up to 30 minutes. The workflow pins the merge to the
checked `development` commit and then checks that `main` has that content. If another change reached `main` in the meantime, the
run reports `RELEASE MISMATCH` and writes no tag: investigate `main` and the release before the next run. Preventing the window
completely needs serialized writes to `main` (for example a merge queue), which is an owner decision.

## Hotfixes

1. Branch from `main`, make the smallest fix, and open a PR **to `main`** (the only exception to "features target development").
   CI and the Copilot review must pass as usual.
2. Merge it, then **immediately open the same change as a PR to `development`** (a cherry-pick or a branch from `main`). Merge it.
3. The release gate blocks any release until development contains everything on main. Once step 2 is done, the next release
   proceeds normally.

Never leave a hotfix only on `main` for longer than it takes to merge it to `development`: the next release would otherwise be
blocked, and a manual merge that ignores the gate would undo the hotfix.

## Post-release health

After the merge, the workflow polls `PRODUCTION_URL/healthz` and `/readyz` every 30 seconds for up to 10 attempts. Each request
has a 10-second deadline, body included, so a stalled probe counts as a failed attempt. It passes after
three readings in a row where `/healthz` returns 200 and `/readyz` returns 200 with a body starting `ready` (`/readyz` checks the
database with `SELECT 1`). This confirms the site answers and the database is reachable. It does **not** prove the new commit is the
one serving: `/healthz` has no version field. Adding the build commit to `/healthz` is the next improvement.

## Testing

`npm test` runs `tests/daily-release.test.js` (44 cases): no changes, eligible, failed CI, missing or running Copilot review (blocked, never requested, stale-head reviews ignored), unresolved
conversations, conflict, freeze, duplicate PRs, missing rules, the Berlin release window across summer and winter time, health streaks, the
full flow with the merge pinned to the verified head, a head or branch that moves before the merge (checked against the start-of-run snapshot), the head-filtered PR lookup, the merge
method (merge by default, squash only when set, case and spacing ignored, unknown values refused), every runbook section the script names exists, a duplicate run after a release, the second scheduled run on the same Berlin day, a fork PR named `development` (ignored), an endless closed-PR list (the run stops rather than releasing), a missing `PRODUCTION_URL`
(blocked before the merge), a content mismatch after the merge (no tag), and check runs beyond the first page, a Copilot review submitted before the selected check started (ignored), reviews beyond the first page (read to the end), and CodeRabbit's check-only gate.
