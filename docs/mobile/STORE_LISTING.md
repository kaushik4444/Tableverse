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
> Open a table, send the link, and play. Tableverse has 30 card and board games: Ludo, Chess, Carrom, Bowling, Pool, Mystic Tricks, Color Clash,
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
| Apple | iPhone 6.9 inch, 8 pictures | 1320 x 2868 | `app-store/iphone-6.9/` |
| Apple | iPad 13 inch, 8 pictures | 2064 x 2752 | `app-store/ipad-13/` |

Apple changes its sizes now and then: App Store Connect says beside the upload field which it takes. The numbers are in `STORE` in
`scripts/promo/pictures.js`.

## Permissions

| Permission | Why |
|---|---|
| Internet (Android) | the game is online |
| Microphone (Android and iPhone) | voice chat, asked only when you join a call |

Voice chat is off on the server at the moment. If it stays off, reviewers may ask why the app can use the microphone: answer that voice chat is
turned on later, or take the permission out until then.

## Google Play: Data safety

- Data is encrypted on the way: **yes**. People can ask for deletion: **yes**, in the app and at the address above.
- Shared with others: **no** (the hosting, database and e-mail providers work for you, which Google does not count as sharing).
- Tracking or ads: **none**.

| Data | Collected | Required | Purpose |
|---|---|---|---|
| E-mail address | yes | for an account | account management |
| Name (display name), user IDs | yes | yes | app functionality, account management |
| Other personal info (country) | yes | no | app functionality |
| Messages, other in-app messages (public chat, reported messages) | yes | no | app functionality, safety |
| App interactions (games, scores, days played) | yes | yes | app functionality, analytics |
| Other user content (feedback, reports) | yes | no | app functionality, safety |
| Device or other IDs (notification address, if turned on) | yes | no | app functionality |

The network address is kept for a day against abuse. Location, contacts, photos, files, health, payment data: **not collected**.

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
> Chat is filtered for strong language. Every message from somebody else has a Report button; block a player from their profile. Reports are read by the owner
> within 24 hours. Contact: [OWNER: the public contact address]
> Account deletion: Profile, Account, Delete account.
> Coins are earned by playing. They cannot be bought or cashed out. There are no purchases and no ads.

## What could be refused

- **Apple 4.2, a website in an app.** The app is an interactive multiplayer game, opens invite links and has its own offline page, but it does
  load the website. This is the largest risk. If Apple refuses it, the next step is to put the frontend inside the app
  ([android-readiness.md](android-readiness.md), "Migration to a bundled frontend").
- **Legal pages missing.** Both stores need the privacy page live, and Google the deletion page. Both are off until you publish them.
- **Names.** All games have generic or own names; keep it that way in the listing.
