# Tableverse design and brand brief

Status: draft for owner review, 2026-12-09.
Scope: direction, principles and constraints for the next stage. This brief changes no code, CSS, assets or behaviour. It sets the rules three visual directions must meet, and it supersedes `docs/BRAND.md` where they disagree.
Basis: `docs/design/` is new. Findings come from `docs/archive/UI_AUDIT.md`, the product audit in the Tableverse project (`claude/product-ux-audit-2026-12.md`), and a read of the current code.

## 1. Product positioning

Tableverse is where a group of friends sits down to a card or board game together in a browser. One person creates a table, shares a six-letter code, and friends take seats from their phones. No install, no lobby full of strangers. Bots fill any seat nobody takes, so a game can start with two people.

- **Serves:** friend groups, often spread across places, who want a quick game with people they know.
- **Hosts** start a table and invite. **Guests** join with a code, sometimes without an account.
- **Not:** a ranked ladder, a store, or a public lobby. The product is the table you sit at with people you know.

Competitive framing (the owner's brief names Plato): compete on warmth and on being the easiest way to get a group into one game. Do not compete on breadth of catalogue or on chrome.

## 2. Brand personality

Five traits. Each one should be visible in something specific, not just in adjectives.

1. **Hospitable.** Like a host who has already put the cards out. The first thing you see is how to join.
2. **Unhurried.** No timers, badges or urgency in the chrome. Turns wait. Nothing blinks to get attention.
3. **Exact.** Seat counts, scores and rules are precise and always shown the same way.
4. **Playful, not childish.** Games have character through their tables and rules, not cartoon mascots or confetti.
5. **Plain-spoken.** Short sentences, sentence case, no hype, no exclamation marks in interface text.

## 3. Visual identity principles

### 3.1 What we keep from BRAND.md and what we change

| BRAND.md idea | Decision | Why |
|---|---|---|
| "Your Seat": one gold seat is you | **Keep**, and make it the core of the system (section 4) | It gives gold a real meaning and works across every screen. |
| Gold means "you / your turn / primary action" | **Change.** Gold means "you" and "your turn" only. Primary actions use a different treatment | Gold is currently on about 27 controls on the homepage alone, so it no longer means anything. |
| Deep felt `#071510` page ground, felt `#153228` surfaces | **Re-test in each direction.** The ground should be neutral or light, with felt only on the play surface | Dark green on every page is the look the audit flagged as generic. |
| Mint seats `#86efac` | **Re-test.** Mint on dark passes contrast, but on light grounds it needs a darker value | Seat colours must work in both themes. |
| Poppins Bold wordmark | **Decide per direction** (section 3.3) | Not yet decided. The app currently renders the wordmark in a Palatino-style serif. |
| Ovals and circles only for brand shapes | **Keep for the mark and seats. Relax for UI** | Full oval-only rules would box in buttons, lists and forms. |
| Tints per game (`tint-*`) | **Keep the idea**, limit to the play surface | Each game is recognised by its table, not by its icon. |

### 3.2 Colour

Every direction uses the same colour roles. Values are set in each direction, not here.

| Role | Count | Use |
|---|---|---|
| Ground | 1 | Page background. Neutral or light, never a hue-tinted gradient |
| Surface | 1 to 2 steps | Cards, panels, sheets. Flat, separated by a hairline |
| Text | 3 | Primary, secondary, muted. All pass 4.5:1 on the ground |
| "You" accent | 1 | Your seat, your turn, your hand. **At most one per screen** |
| Action | 1 | Primary button. Can be the text colour (inverted button), not the accent |
| Signal | 2 | Danger (errors, removal) and success (ready). Used only for state |
| Game tint | per game | The play surface only. Never on navigation, buttons or cards |

Rules:
- The "you" accent never appears on navigation, headings, list rows or decorative elements.
- A screen with no "you" in it (for example, the game list) has no accent at all.
- Game tints are not used on buttons or chrome, so the 24 games don't turn the interface into a rainbow.
- Light and dark themes both exist in the code today. Each direction must define both, or the owner must drop one. Decide this before design work.

### 3.3 Typography

The owner asked us not to default to Poppins or the existing serif. The options:

| Option | For | Against | Verdict |
|---|---|---|---|
| **A. Poppins Bold display + Inter UI** (BRAND.md) | Already designed, friendly, wide language coverage | Geometric display plus Inter is the default pairing of most SaaS and AI-generated UI. Requires a font file | Use only if a direction is built to make it distinctive. Not the default |
| **B. Palatino-style serif display** (current `--serif` stack) | Warm, bookish, reads like a rulebook. No download, but no control either | The face varies by platform (Iowan, Palatino, Georgia), so the same screen looks different on Mac, Windows and Android. Can look old-fashioned | Only if the rules-as-print direction (C) is chosen. Then bundle one face |
| **C. A characterful grotesk or sans** chosen from a short list (to test) | Can carry personality and stay legible at small sizes | Needs a licence check and a font file | Test two or three candidates in the direction work. Avoid the overused ones (Inter, Space Grotesk, Poppins) |
| **D. Rounded friendly face** | Familiar for casual games | Reads as childish next to real game rules | Avoid |

Constraints for every option:
- Two families at most. One for UI and text, optionally one display face.
- Bundled as self-hosted WOFF2 files in `public/`. **No third-party font requests** (privacy and latency). Currently no web font loads at all, so any font is an added cost to be budgeted.
- Weights 400, 600 and 700 only. Tabular numerals for scores and seat counts.
- Body text minimum 16 px on phone, rules text 15 px or larger, labels never below 12 px.
- No uppercase tracked micro-labels for section headings. Sentence case throughout.

### 3.4 Shape and surface

- Two corner radii plus pill for chips. Nested elements use the outer radius minus padding.
- Surfaces are flat. No glass, no `backdrop-filter`, no gradient on chrome, no coloured shadows.
- Hairlines for separation. Shadows only for things that float (sheets, menus), and then neutral and small.
- Felt texture, if used, is drawn in CSS or SVG within a size budget, and only on the play surface.

### 3.5 Illustration and game art

- **No generic illustration set.** No floating dice, blobs, 3D objects or mascots.
- **Use real game material.** Rules miniatures (the live table in the tutorial) are the strongest visual the product has. Use them more.
- **Game identity** comes from three things only: its table tint, its seat count (shown as seat dots), and a one-line promise written in plain words. No per-game icon tiles with glow.
- Decide later whether each game gets a small, flat mark. Until then, no icons.

### 3.6 Motion

- Purpose only: a card dealt, a seat filled when someone joins, a turn passed, a result appearing.
- Durations 150 to 250 ms. One easing curve used everywhere.
- No looping animation except a spinner and the visible turn timer. Twelve infinite animations in the current CSS are a starting point for removal.
- `prefers-reduced-motion` removes movement and keeps state changes.

## 4. The "Your Seat" concept, developed

The seat is a rule the whole product follows, not a picture. A table is a set of seats. Every screen answers two questions: **where am I sitting, and whose turn is it?**

### 4.1 The seat as the unit

A seat is one person slot. It appears in the game list (as dots), the invitation, the lobby, the table and the results. It is always drawn the same way, so people learn it once.

| Seat state | Shape and text | Colour role |
|---|---|---|
| Open, nobody yet | Dashed outline, "Open seat. A bot takes it if nobody joins" | Muted |
| Taken, not ready | Filled ring, name | Text |
| Ready | Filled ring plus a "Ready" word | Signal success |
| **You** | Filled, name followed by "(you)" | **"You" accent. Only one per screen** |
| Turn | A single ring or marker around the seat. No glow, no pulse | Text, plus the "you" accent when it is yours |
| Away or disconnected | Faded, "Away" | Muted |
| Bot | Outline with a bot mark and "Bot" | Muted |

Colour never carries a state on its own. Every state has a word or a shape as well.

### 4.2 Where the seat shows up

- **Game list:** seat dots for the player range (solid for needed, hollow for extra). Already in the product; keep it.
- **Invitation:** "Priya invited you to Go Fish. 3 of 5 seats taken." Then "Take a seat."
- **Lobby:** the seats are the main content. The table code sits beside them, copyable.
- **Table:** seats around the play surface, in the same states. Your own seat is always at the bottom on phone.
- **Results:** a ranked list of seats, not a stat dashboard.

### 4.3 How literal the table gets

- **The logo** can keep the oval-with-seats mark. Test whether a simpler mark (one ring with one gold dot) reads better at 16 px in the browser tab. Choose by test, not by preference.
- **The homepage** does not show a board-game table as a picture. It shows real seats: the table code, the seats in a live lobby, or the player-count dots in the list.
- **The play surface** is the only place a literal table appears, and it is a surface, not decoration.

## 5. UX principles by screen

### 5.1 Homepage

- **One job:** join a table or start one in under ten seconds.
- **Order:** join by code (invited friends are the most common visitor), then start (create account or play as a guest), then games.
- **One primary action** per state. The others are outlined or text.
- **No decorative hero objects.** Replace the dice with a real seat preview, or nothing.
- **Keep** the promise "Bots can fill any empty seat" and the guest note "Guests can play for 2 hours."
- **Mobile:** the first game is visible on a 390 × 844 screen without scrolling past the join box. Compress the hero, or move the games above the guest note.

### 5.2 Game discovery

- **Start with the question a group asks first:** how many of us are here. Player range is the first filter, then search.
- **Each card:** name, seat dots, a one-line promise written in plain words, one action (Create table) and one link (Rules). No repeated gold on every card.
- **Do not force identical templates.** A card can show the game's table tint as a thin edge, or its rules miniature, if that helps the game read faster. The template is shared, its content is not.
- **Ordering:** start with a fixed, honest order (for example, games with the most seats first, or alphabetical). Do not invent popularity data.
- **Grouping by feel** (card or board, quick or long) needs data the registry doesn't have. Flag it as a future data question for the owner; do not design it yet.
- **Coming soon:** keep it as quiet text at the bottom. It is not a product section.

### 5.3 Invitations and table codes

- The code is the invitation. Show who invited you, the game, the seats left, and the host's name. One action: "Take a seat."
- Private tables: say so in plain words ("Only people with the code can join"). The current copy is accurate; keep it.
- Copy the code and copy the link are separate actions. Both are text-weight buttons, not gold.

### 5.4 Guest play

- **Say what a guest gets before they choose it:** two hours, the games their host allows, table chat. Say what needs an account, in one line. The rules live in `docs/GUEST_PLAY.md`; the copy must match them.
- **Equal in weight to "Create account"** in size and position, but not gold.
- **No nagging.** The account prompt appears when a guest tries something locked ("Create a free account to play…"), not on every screen.
- Guests are never shown as second-class. A guest's seat looks like everyone else's.

### 5.5 Lobby

- **Seats first.** Ready state, one start action, and what happens to empty seats (a bot takes them) stated before the host starts.
- **The code is visible and copyable** at all times in the lobby.
- **Host controls** (game settings, remove, start) sit apart from the seats and are used by hosts only.
- **Leaving** is always one clear action, never hidden in a menu on phone.

### 5.6 Gameplay

- **The table is the screen.** Chrome is minimal: the game name, the code, one leave action.
- **Turn guidance** is one line of plain text: "Your turn: ask someone for a rank." It sits near the hand, not in a banner that moves the table.
- **One result.** A game shows its result once: in the game's own sheet or in a shared one, never both.
- **Phone:** the hand sits in the bottom third, in the thumb zone, with tap targets of 44 px or more. Chat collapses so it never covers the hand.
- **Per-game UI** keeps its own layout and its own markup, but uses shared tokens for colour, type and spacing.

### 5.7 Chat, profiles and settings

- Chat is secondary: collapsed by default on phone, one line of recent message visible.
- Profiles and settings are out of scope for this brief beyond the shared tokens. Review them in a later stage.

## 6. Mobile-first expectations

- **Design at 360, 390 and 430 px wide first**, then 768 px and 1280 px.
- The homepage's first game is visible above the fold at 390 × 844.
- No horizontal page scroll at 320 to 430 px. Scrolling chips are allowed inside their own row.
- Primary actions and the hand are in the thumb zone.
- Touch targets 44 × 44 px minimum, with at least 8 px between adjacent targets.
- Test in landscape on a phone for the play surface. Hand and seats must stay usable.
- Text reflows at 200% zoom without losing content.

## 7. Accessibility and performance requirements

### 7.1 Accessibility (WCAG 2.2 AA)

- Body text 4.5:1. Large text and UI components, including focus rings, 3:1.
- Colour never carries meaning alone. Seat states, turns and errors also have a word or a shape.
- A visible focus ring of at least 2 px in every theme.
- `prefers-reduced-motion` respected. No flashing.
- Seats announced by name and state ("Priya, ready"). Turn changes announced once, politely, not on every update.
- Keep the existing 83 `aria-label` coverage and the rule of no `outline: none`.
- Keyboard can reach every control on the homepage, lobby and sheets. Card play keyboard support is a later decision and needs its own brief.
- Contrast checked for each theme before a direction is chosen, not after.

### 7.2 Performance (targets, not yet measured)

- No third-party requests from the page: no CDN fonts, analytics or icon sets added by the design.
- Fonts: at most two WOFF2 files, subset, each under 60 KB. Decide the budget with the owner.
- Images: marks and icons as SVG. No raster image over 50 KB on the homepage.
- Homepage transfer excluding per-game code under 300 KB compressed (to measure on the live site once it is reachable).
- Mid-range Android on a 4G connection: first contentful paint under 2 seconds (to measure).
- No layout shift from fonts loading. Use `font-display: swap` only with fallback metrics that match.

## 8. What Tableverse should look like, and what it should never look like

### Should look like

- A table after dinner: calm ground, real seats, real cards at a real size, plain text.
- Every game recognisable by its table, not its badge.
- One clear next step on every screen, with one gold element that means "you".
- Warm without being decorative: warmth comes from the type, the copy and the pacing, not from tints and glows.
- Something a friend would describe as "that one with the seats".

### Should never look like

- **Dark glass panels, gradient buttons, glowing icon tiles, emerald-to-gold gradients, neon, coloured shadows.** These are the generic AI look the audit found.
- **A SaaS landing page:** centred headline, two buttons, three feature cards with icons.
- **A gaming dashboard:** stat cards, sparklines, badges, progress rings, "+12% this week". Tableverse has scores, not metrics.
- **Dribbble-style:** every element a card with a shadow, soft blobs, floating 3D objects, decorative dice.
- **Emoji as interface.** Emoji in game content (such as a chat message) is the user's, not ours.
- **Uppercase tracked labels** as section headers.
- **Exclamation marks** in interface copy ("Welcome back!", "Thank you!", "Say hello!").
- **Literal board-game imagery everywhere.** A felt table on every page is the same mistake as a gradient on every card.
- **24 identical cards** with an identical gold button each.
- **Three display faces** on one screen (the current state, which must end).
- **Gold as decoration**, on a border, a divider or a heading.

## 9. Three directions to explore next

Each direction must meet every rule in this brief. Each produces the same deliverables: the homepage, one game list card set, the invitation, the lobby and one table, at 390 px and 1280 px, in both themes.

- **A. Felt and Ink.** A light, paper-neutral ground with ink text. Felt appears only on the play surface. The "you" accent is a single warm hue, not gold, if it tests better. Type: a characterful sans (option C) for UI.
- **B. Lamp at the Table.** A warm dark ground that is not green. The "you" accent is a flat amber, never a glow. Type: serif headings (option B) bundled as one file, sans for UI.
- **C. Printed Rulebook.** A cream paper ground, serif-led typography, rules miniatures as the main visual. Game identity through the rules cards, not icons. Type: one bundled serif display, one sans UI.

These are starting points. The next stage may combine or drop them after testing.

## 10. Technical constraints

These must hold in every direction.

- **Vanilla JS, no bundler, no framework.** `app.js` renders with template strings. Keep this. A build step or a UI framework needs owner approval.
- **No front-end packages.** Runtime dependencies are `@node-rs/argon2`, `pg` and `ws`. Fonts and icons are files in `public/`, not npm packages.
- **CSS is in several stylesheets** (`style.css`, `lamplight.css`, `refresh.css`, `table.css`, `game-ux.css`, `game-feed.css`, `scorecard.css`, plus per-game CSS). Colour and type tokens are defined in more than one place with different values. **The first technical step is one token file**, loaded first, that every sheet reads from. This is a no-visual-change refactor and comes before any direction is built.
- **Per-game code** (44 files under `public/games/` and `games/`) must keep working. Games read tokens through CSS custom properties. Game tints come from one token per game.
- **Service worker** (`public/sw.js`) uses network-first with a named cache. Any new font or asset file must be added to what the worker caches, and the cache name bumped when shipped assets change.
- **Backend, game logic, APIs, data and admin console are out of scope.** Game access rules, guest rules and the account model stay as they are.
- **Copy changes** are allowed in the UI, but a copy change that alters a rule (for example, the guest hours) must match `docs/GUEST_PLAY.md` and the server.
- **Release:** every visual change goes through a PR to `development` and the daily promotion to `main`. Ship in small PRs, each one independently reviewable. No flag.
- **Testing:** UI changes are checked in a browser at 390 px and 1280 px in both themes, and the existing layout checks in CI must pass.

## 11. Decisions the owner must make before direction work

1. **Which themes?** Light and dark both, or one?
2. **Font budget and licence.** Which family (or families), and how many kilobytes?
3. **Keep the oval-with-seats logo, or test a simpler mark?**
4. **Should the registry gain a card or board tag** (a data change, later), or is grouping by feel out of scope for now?
5. **What is the "you" accent per direction?** Gold is one option; the brief does not require it.
6. **Shortlist:** pick two of the three directions in section 9 for full build-out, or all three at lower fidelity?

## 12. Out of this brief

- Any code change, CSS change, asset creation or behaviour change.
- Illustration sets, game icons or per-game artwork.
- Sound design.
- Marketing site design beyond the homepage.
- New features, games or data fields.
