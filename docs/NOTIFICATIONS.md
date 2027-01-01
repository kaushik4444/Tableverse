# Notifications

Tableverse can reach a player when it is closed, in a browser and in the Android app. Only signed-in players who said yes get anything. Home asks
them (at most three times, two weeks apart). The welcome for new players, the window after a release and What's new in the menu have the same button until
notifications are on. Settings has a switch for everything and one for each kind.

## Turn it on: browsers, on phones and computers
1. Run `npm run push:keys` once. It prints three lines.
2. Put them in Render: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` (an address of yours, `https://` or `mailto:`, that a push service can write to).
3. Redeploy. Keep the keys: a new pair makes every player turn notifications on again.

## Turn it on: the Android app
Firebase Cloud Messaging is free and needs no payment method.
1. console.firebase.google.com: add a project (the one for Google sign-in can be used). Leave **Google Analytics off**.
2. Add an Android app with the package name `com.playtableverse.app` and download `google-services.json`.
3. GitHub, Settings, Environments, `google-play`: secret `GOOGLE_SERVICES_JSON` with the whole content of that file.
4. Firebase, Project settings, Service accounts: **Generate new private key**. Put the whole content into Render as `FIREBASE_SERVICE_ACCOUNT` (secret).
5. Redeploy, and build the app again (Android release). The run's summary must say "Notifications: on". Then delete the downloaded key file.

Neither file belongs in the repository (`.gitignore`). Without them the app is the same, but offers no notifications.

## What is sent
| Kind | When | Limits |
| --- | --- | --- |
| Your turn | A game with other people waits for the player | Only when they are not looking, after a short wait, and not again and again in one game |
| A friend opened a table | A friend opened a public table | At most once every three hours, whoever it is |
| Invitations and plans | Friend requests, table and team invitations, game nights and cups | |
| Daily puzzle | Today's puzzle is not done | Every day for people who played it in the last two weeks, on Saturday for everybody else |
| Table challenge | Sunday, when the team is not there yet | Once a week |
| News | The newest first entry of What's new | At most once a week, never older than two weeks |

The last three go out once a day between 16:00 and 20:00 in Berlin (`lib/reminders.js`), and a player gets **one of them a day at most**. The day is
claimed in `site_settings`, so a restart does not send them again. They need a running server. Render's free plan lets it sleep without visitors; the site check
(`.github/workflows/site-check.yml`) wakes it twice in those hours, and the reminders go out a minute after a start. Nothing is sent to somebody who is looking at the page.

Messages hold names, a game and a link to the table. For browsers they are encrypted for the one browser they go to (RFC 8291). In the Android app
Google can read them; the privacy notice says so.

## Where it works
- Chrome, Edge, Firefox and Samsung Internet on Android and computers; Safari on a Mac.
- iPhone and iPad: only after **Add to Home Screen**, from iOS 16.4. Settings says so there.
- The Android app, with Google Play services. The page cannot call native code: it asks the app through `tableverse-app://push/…`, and the app answers
  with an event (`AppNotifications.java`).
- Not yet in the iPhone app. That needs the Apple Developer account and Apple's push key.

## Data
`push_subscriptions` (the push address and two public keys, or `app:` and the Firebase installation ID; at most five for each account) and
`notify_prefs` (migrations 056 and 062). An address is deleted on log-out, on Log out everywhere, on a password reset, when the push service says it is gone, and with the account. See `docs/DATA_CLEANUP.md`.
Whoever turned notifications on before migration 062 has the three new kinds switched off until they choose them.

**When turning on fails in a browser**, the console has one line, `[push] service worker failed` or `[push] subscription failed`, with the
error and the state of each worker. "no active Service Worker" meant that the page held on to a registration that was removed after the page
was opened (cleared site data): `public/plans.js` therefore waits for the worker it has just registered, not for `navigator.serviceWorker.ready`.

## Checking that they arrive
Settings > Notifications > **Send a test** sends one message to this device (`POST /api/me/notify/test`, ten an hour). In a browser it shows at once, also while the page is in front. In the Android app it is sent after 8 seconds, because Android shows nothing while the app is open.

- "Sent" but nothing to see: the computer or phone hides it. Windows: Settings > System > Notifications, the browser must be on. Mac: System Settings > Notifications, the same. Also check "Do not disturb" and "Focus".
- "Not signed up any more": turn notifications off and on.

| Where | What is needed |
| --- | --- |
| Chrome, Edge, Opera, Samsung Internet, Firefox | Allow the question. Windows, Mac, Linux and Android |
| Brave | Settings > Privacy and security > "Use Google services for push messaging", then restart |
| Safari on a Mac | macOS 13 or later |
| iPhone, iPad | iOS 16.4 or later, and Tableverse added to the Home Screen |
| Private windows | Never possible; Settings says so |
| Android app | A build made with `google-services.json`, and `FIREBASE_SERVICE_ACCOUNT` on the server |

A browser can drop its address by itself, and a new VAPID key makes the old ones useless. On the next visit the page gets a new address without asking, for whoever had turned notifications on (`plans.renew`).
