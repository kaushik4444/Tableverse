# Notifications

Tableverse can reach a player when the page is closed. It uses the browsers' own push services (the Web Push standard), so there is no extra provider to sign up with and no new package.

## Turn it on
1. Run `npm run push:keys` once. It prints three lines.
2. Put them in the server's environment (Render): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` (an address of yours, `https://` or `mailto:`, that a push service can write to).
3. Restart. Settings then shows a Notifications row to signed-in players.

Without the keys nothing is offered and nothing is sent. A new key pair makes every player turn notifications on again.

## What is sent
| Kind | When | Limits |
| --- | --- | --- |
| Your turn | A game with other people waits for the player | Only when they are not looking, after a short wait, and not again and again in one game |
| A friend opened a table | A friend opened a public table | At most once every three hours, whoever it is |
| Invitations and plans | Friend requests, table invitations, game nights and cups | |

Messages hold names, a game and a link to the table. They are encrypted for the one browser they go to (RFC 8291); the push service cannot read them. The page tells the server when it goes to the background (message `away`), and nothing is sent to somebody who is looking.

## Where it works
- Chrome, Edge, Firefox and Samsung Internet on Android and computers; Safari on a Mac.
- iPhone and iPad: only after **Add to Home Screen**, from iOS 16.4. Settings says so there.
- **Not inside the Android app.** Its web view has no push. That needs a Firebase project owned by the owner, the Capacitor push plugin and a second sender next to `lib/webPush.js`.

## Data
`push_subscriptions` (the push address and two public keys, at most five for each account) and `notify_prefs` (migration 056). An address is deleted on log-out, on Log out everywhere, on a password reset, when the push service says it is gone, and with the account. See `docs/DATA_CLEANUP.md`.
