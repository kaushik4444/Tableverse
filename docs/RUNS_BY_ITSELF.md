# What runs by itself, and what needs you

Everything below that changes by date is worked out from the date. There is no list to refill each week and no switch to turn. `tests/runs-itself.test.js` walks through five years, day by day, and fails if anything would run out, repeat too soon or miss its picture.

## Runs by itself

| What | When | Runs out? | Where |
|---|---|---|---|
| Game of the day (20 extra coins) | every day, 00:00 UTC | never; a new game joins by itself | `lib/gameOfDay.js` |
| Puzzle of the day | every day, 00:00 UTC | never | `lib/dailyPuzzle.js` |
| Weekly offer, a quarter off one item | every Monday, 00:00 UTC | never; every item has its turn before one comes back | `lib/shop.js` |
| Weekly table challenge | every Monday, 00:00 UTC | never | `lib/tableChallenge.js` |
| Monthly season: theme, badge, card back, celebration | the 1st of every month | never; the twelve themes return each year, the badge carries its year | `lib/seasons.js` |
| New pieces in the Shop | about every two weeks to a month | **the last planned one arrives on 1 December 2027** | `from:` in `lib/shop.js` |
| Leaderboards, ratings, coins, badges | after every game | never | `db/` |
| Clean-up of old plans (7 days) and unfinished tournaments (14 days) | every 6 hours | never | `db/retention.js` |
| Release from `development` to `main` | every night, if the checks are green | never | [RELEASES.md](RELEASES.md) |
| Player notes for each release | whenever something reaches `main` | never | [RELEASES.md](RELEASES.md), "Release notes" |
| Is the site up? GitHub e-mails you when it is not | seven times a day | never | `.github/workflows/site-check.yml` |
| E-mail to you when something breaks | when it happens, at most every six hours | never | `lib/alerts.js` |
| Promo videos | the 1st of every month, or on demand | never | [PROMO.md](PROMO.md) |

## Needs you, once

1. **Leaderboards:** turn on the `leaderboards` switch in the admin console if players should see them.
2. **Notifications:** run `npm run push:keys` and put the three `VAPID_` settings into Render, and set up Firebase for the Android app ([NOTIFICATIONS.md](NOTIFICATIONS.md)). The daily puzzle, challenge and news reminders then go out by themselves. Until then, players see plans only inside the app. On an iPhone they work after Add to Home Screen. The Android app also needs Firebase.
3. **Before December 2027:** plan the next Shop pieces. Add an item with `from: 'YYYY-MM-DD'` and its picture. Without new ones, the Shop keeps working with everything it has.

GitHub pauses scheduled workflows in a public repository after 60 days without a commit. It sends an email first; **Enable workflow** on the Actions page starts them again. The game itself does not depend on them.

## Turn something off

- A game: admin console, Games & Features. It also leaves the game of the day.
- Nightly releases: the freeze in [RELEASES.md](RELEASES.md).
- Release notes in the app: `RELEASE_NOTES=0`.
- Ratings: `RATINGS_LIVE=0`.
