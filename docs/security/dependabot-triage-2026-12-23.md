# Dependabot triage, 2026-12-23

Source: `gh api repos/kaushik4444/Tableverse/dependabot/alerts?state=open` run against `origin/development` at `2ebd79c1`.

## Summary

- 17 open alerts, all for one package: `tar` (node-tar), all in `package-lock.json`, all scope `development`.
- 16 are high severity and 1 (#14) is medium.
- **None is reachable from the production server.** `tar` is pulled in only by `@capacitor/cli`, which is a `devDependencies` entry. `server.js`, `lib/` and `public/` do not reference it, and the Dockerfile installs with `npm ci --omit=dev`.
- The locked version is `tar@7.5.24`. The `@capacitor/cli` range is `^7.5.3`, so a fix needs a major bump to `tar` 8.x, which the lock file cannot satisfy on its own.

## Alerts

| # | Severity | Package | Scope | Reachable from prod? | First patched | Summary |
|---|---|---|---|---|---|---|
| 1 | high | tar | dev | No | 8.0.0 | UnpackSync never completes after a failing entry |
| 2 | high | tar | dev | No | 8.0.0 | Async extraction deadlocks when linkpath is a relative of its own path |
| 3 | high | tar | dev | No | 8.0.0 | Chained symlink containment bypass (regression since 7.5.5) |
| 4 | high | tar | dev | No | 8.0.0 | Symlink target escapes extraction directory via in-archive chain |
| 5 | high | tar | dev | No | 8.0.0 | Nested symlink target can escape extraction root |
| 6 | high | tar | dev | No | 8.0.0 | Lexical linkpath check: `..` after in-archive symlink |
| 7 | high | tar | dev | No | 8.0.0 | Backslash separator differential escapes extraction dir (non-Windows) |
| 8 | high | tar | dev | No | 8.0.0 | Symlink containment bypass via entry paths ending in `/.` |
| 9 | high | tar | dev | No | 8.0.0 | Symlink containment bypass via nested symlink and `..` |
| 11 | high | tar | dev | No | **8.0.2** | Small archive exhausts memory or CPU (path-reservation bookkeeping) |
| 12 | high | tar | dev | No | 8.0.0 | Global PAX header injects linkpath into tar.Parser entries |
| 13 | high | tar | dev | No | 8.0.0 | Newline injection in PAX records enables entry-attribute forgery |
| 14 | medium | tar | dev | No | 8.0.0 | ReadEntry pending PAX size reapplication permits metadata smuggling |
| 15 | high | tar | dev | No | 8.0.0 | Archive framing differential from PAX size on GNU/PAX meta entries |
| 16 | high | tar | dev | No | 8.0.0 | PAX headers split by newline instead of length, causing record dropping |
| 17 | high | tar | dev | No | 8.0.0 | Incomplete NUL-byte truncation in names causes differentials and crashes |
| 22 | high | tar | dev | No | 8.0.0 | Async extract: deep symlink linkpath causes quadratic getDirs DoS |

Alert numbers 10 and 18 to 21 are not in the open list (fixed or dismissed upstream); not checked further.

**Minimum version that clears every listed alert: `tar` 8.0.2** (the highest first-patched value in the set). Not verified against the current npm `latest` tag, which needs registry access.

## Why nothing was bumped

- `package-lock.json` pins `node_modules/tar` at 7.5.24 (dev-only, sole parent `@capacitor/cli`).
- A `package.json`-only change would not take effect: npm would keep 7.5.24 because it satisfies `^7.5.3`.
- Forcing 8.x requires either an npm `overrides` entry or a `@capacitor/cli` upgrade, followed by `npm install` to regenerate the lock. The sandbox cannot reach the registry, so this was not done.

## What to do next (owner)

1. Decide between two options:
   - **A.** Add `"overrides": { "tar": "^8.0.2" }` to `package.json`, then run `npm install` on a machine with registry access and commit `package.json` and `package-lock.json` together.
   - **B.** Upgrade `@capacitor/cli` to a release whose `tar` range accepts 8.x, if one exists (check upstream first).
2. After the change, run `npx cap --version` (or `npx cap doctor`) to confirm the Capacitor CLI still starts, since `tar` 8 is a major version under a dev tool.
3. Run `npm audit` and `npm ls tar` to confirm a single `tar` at 8.0.2 or later.
4. Open the change as a PR to `development` as usual. Dependabot alerts normally close once the fix reaches the default branch; confirm this after merge.
5. Priority is low for production: the affected code runs only where the Capacitor CLI is used (developer machines), not in the server. Keep the Capacitor CLI out of the production image (it is already excluded by `npm ci --omit=dev`).

## Not verified

- Current registry metadata (latest `tar` and `@capacitor/cli` versions and their dependency ranges).
- Whether the Capacitor CLI actually exercises the vulnerable tar code paths.
- Whether any open Dependabot PR exists (the GraphQL-backed `gh pr list` failed in this sandbox; the REST PR list showed none from Dependabot).
