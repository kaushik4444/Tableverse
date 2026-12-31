# Store listings

Texts and answers to copy into the Play Console and App Store Connect. The answers describe what the code does today; you sign them, so read them
first. Pictures: `npm run promo:pictures -- --store` puts them into `store/` (not kept in Git).

## Texts

| Field | Text |
|---|---|
| Name (30) | Tableverse: Game Night |
| Short description, Play (80) | Card and board games with friends. Send a link and play at one table. |
| Subtitle, Apple (30) | Card and board games together |
| Keywords, Apple (100) | card,board,ludo,chess,carrom,bingo,sudoku,friends,multiplayer,party,trick,family,dice,pool,bowling |
| Category | Play: Board. Apple: Games, Board and Card |
| Website | https://playtableverse.com |
| Privacy | https://playtableverse.com/privacy |
| Account deletion | https://playtableverse.com/delete-account |


**Description**

> Your friends. Your games. One table.
>
> Open a table, send the link, and play. Tableverse has 33 card and board games: Ludo, Chess, Carrom, Bowling, Pool, Mystic Tricks, Flup,
> Bingo, Sea Battle, Sudoku and many more.
>
> Play with 2 to 8 people, or let bots fill the empty seats. Chat at the table, plan a game night, run a cup with your friends, and solve a new
> puzzle every day.
>
> Every game comes with short how-to-play cards. Earn coins by playing and dress up your character, your cards and your dice.
>
> No ads. Nothing to buy: coins are earned by playing and have no money value. Poker is played with play chips only; there is nothing to win or
> lose outside the game.
>
> Tableverse is for adults aged 18 and over.

## Pictures

| Store | What | Size | File in `store/` |
|---|---|---|---|
| Google Play | Icon | 512 x 512 | `google-play/icon-512.png` |
| Google Play | Feature graphic (required) | 1024 x 500 | `google-play/feature-graphic.png` |
| Google Play | Phone, 8 pictures | 1080 x 1920 | `google-play/phone/` |
| Google Play | Tablet, 8 pictures (7 and 10 inch: the same) | 1440 x 2560 | `google-play/tablet/` |
| Apple | iPhone 6.9 inch, 8 pictures | 1320 x 2868 | `app-store/iphone-6.9/` |
| Apple | iPad 13 inch, 8 pictures | 2064 x 2752 | `app-store/ipad-13/` |

Apple changes its sizes now and then: App Store Connect says beside the upload field which it takes. The numbers are in `STORE` in
`scripts/promo/pictures.js`.

## Permissions

| Permission | Why |
|---|---|
| Internet (Android) | the game is online |
| Notifications (Android) | asked only when the player turns them on; your turn, invitations, daily puzzle, challenges, news |
| Microphone (Android and iPhone) | voice chat, asked only when you join a call |

Voice chat is off on the server at the moment. If it stays off, reviewers may ask why the app can use the microphone: answer that voice chat is
turned on later, or take the permission out until then.

## Google Play: App content, page by page

| Page | Answer |
|---|---|
| Privacy policy | https://playtableverse.com/privacy |
| Ads | No, the app contains no ads |
| App access | Some parts need an account: enter the test account (see "Notes for the reviewers") |
| Content rating | see "Age rating" |
| Target audience | 18 and over only; turn on "Restrict minor access" |
| Data safety | below |
| Advertising ID | No, the app does not use it |
| Government app, financial features, health, news | No |

## Google Play: Data safety

Checked against the privacy notice and Google's definitions on 2026-12-31. Data that is not in the table is **not collected**.

- Does the app collect or share user data: **yes**. Encrypted in transit: **yes**.
- Account creation: **username and password**, and **OAuth** once Google sign-in is on.
- Deletion: **yes**, in the app and at https://playtableverse.com/delete-account.
- Shared: **no** for every row. The hosting, database and e-mail companies are service providers, and what players see of each other is what
  they choose to show at a table. Google does not count either as sharing.
- Processed only for a moment (ephemeral): **no** for every row.

| Google's data type | Required or optional | Purposes |
|---|---|---|
| Personal info: Name (display name) | Required | App functionality, Account management |
| Personal info: Email address | Optional (guests give none) | Account management |
| Personal info: User IDs (username, account number) | Required | App functionality, Account management |
| Personal info: Other info (country, the 18-or-over confirmation) | Optional | App functionality, Account management |
| Messages: Other in-app messages (chat, reported messages) | Optional | App functionality, Fraud prevention, security, and compliance |
| App activity: App interactions (days played, games opened) | Required | App functionality, Analytics |
| App activity: Other user-generated content (feedback, reports, scorecards) | Optional | App functionality, Fraud prevention, security, and compliance |
| App activity: Other actions (games, scores, coins) | Required | App functionality |
| Device or other IDs (notification address or Firebase installation ID if turned on; a random number for guest limits) | Optional | App functionality, Fraud prevention, security, and compliance |

- **Network address:** Google has no type for it. It is kept for one day against abuse and never used to work out where somebody is, so
  Location stays "not collected". The privacy notice describes it.
- **Friends:** made inside Tableverse; the app never reads the phone's contacts, so Contacts stays "not collected".
- **Voice:** not recorded or stored. If voice is switched on, read Google's rules for audio again before the next release.
- Answer again whenever the privacy notice changes.

## Google Play: chat rules (user-generated content)

| Google asks for | In Tableverse |
|---|---|
| People accept the terms before they can write | A line at sign-up and on both guest screens, shown once `/terms` is live |
| Terms that forbid objectionable content | Terms, sections 3 and 4 |
| Reporting and blocking in the app | A Report button on every message from somebody else; report and block on the player's card |
| Action on reports | Terms: usually within 24 hours |

**Check before you submit:** guests can be kept from reporting and blocking. In the admin console, in the guest features, unlock "Report chat
messages" and "Block players", because guests can chat at a table.

## Apple: App privacy

"Data used to track you": **none**. "Data linked to you", all for app functionality: e-mail address, name, user ID, gameplay content, other user
content (chat, feedback), product interaction, device ID (only for notifications).

## Age rating

Tableverse asks people to confirm that they are 18 or older. So:

- **Google Play, Target audience:** 18 and over only. The content rating questionnaire: people can talk to each other **yes**; can share location
  **no**; buy digital goods **no**; gambling with real money **no**; simulated gambling **yes** (Poker with play chips); violence, sex, drugs **no**.
  Bad language: people write freely in chat; strong words are filtered.
- **Apple:** messaging and chat **yes**, user content **yes**; simulated gambling: choose **frequent** or **infrequent** honestly. Poker is one of
  33 games. Frequent gives 18+, infrequent 13+. As the terms say 18, set the higher rating by hand.
- Real-money gambling, loot boxes, contests with prizes: **no**. Turning Poker off in the admin console before the review takes the question away.

## Notes for the reviewers

> Tableverse is a multiplayer card and board game app. You can play at once against bots: open Ludo, choose "Start a table" and add bots.
> Test account: [OWNER: make one for the review, with its e-mail already verified, and enter it in the store's sign-in fields, never here]
> Chat is filtered for strong language. Every message from somebody else has a Report button; block a player from their profile. Reports are read by the owner,
> usually within 24 hours. Contact: [the public contact address, as on /privacy]
> Account deletion: Profile, Account, Delete account.
> Coins are earned by playing. They cannot be bought or cashed out. There are no purchases and no ads.

## What could be refused

- **Apple 4.2, a website in an app.** The app is an interactive multiplayer game, opens invite links and has its own offline page, but it does
  load the website. This is the largest risk. If Apple refuses it, the next step is to put the frontend inside the app
  ([android-readiness.md](android-readiness.md), "Migration to a bundled frontend").
- **Legal pages missing.** Both stores need the privacy page live, and Google the deletion page. Open both once before you submit.
- **Words Google refuses** in the name, texts and pictures: prices, ranks and awards ("best", "#1", "free", "new"), emojis, and "download now" or "play now". The texts
  above use none.
- **Names.** All games have generic or own names; keep it that way in the listing.
